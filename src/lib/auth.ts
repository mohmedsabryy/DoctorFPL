import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { hashPassword, verifyPassword } from "./password";
import { prisma } from "./prisma";
import { allowRecipientEmail, consumeRateLimit } from "./rate-limit";
import { sendEmailDeferred } from "./email";
import {
  passwordResetEmail,
  resolveLocale,
  verifyEmailAddress,
  type EmailLocale,
} from "./email-templates";

/**
 * The auth callbacks are typed with Better Auth's base user, which omits our
 * `additionalFields`. The database row does carry `locale` at runtime, so narrow
 * it explicitly rather than dropping every user to English.
 */
function localeOf(user: unknown): EmailLocale {
  if (user && typeof user === "object" && "locale" in user) {
    return resolveLocale((user as { locale?: unknown }).locale);
  }
  return "EN";
}

const google =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        },
      }
    : {};

const facebook =
  process.env.FACEBOOK_CLIENT_ID && process.env.FACEBOOK_CLIENT_SECRET
    ? {
        facebook: {
          clientId: process.env.FACEBOOK_CLIENT_ID,
          clientSecret: process.env.FACEBOOK_CLIENT_SECRET,
        },
      }
    : {};

/**
 * Origins Better Auth accepts state-changing requests from.
 *
 * Without this the library trusts only what it can derive from the
 * environment, which is not the public host on Vercel - every POST there
 * failed with "Invalid origin". Read from env so a domain move is an env
 * change, not a code change:
 *
 * - BETTER_AUTH_URL     the canonical URL of this deployment
 * - NEXT_PUBLIC_APP_URL the public app URL (metadata reads it too)
 * - VERCEL_URL          this deployment's own URL; Vercel sets it, so it
 *                       covers preview deploys exactly (no *.vercel.app
 *                       wildcard, which would trust every Vercel app)
 * - TRUSTED_ORIGINS     comma-separated extras, e.g. keep the vercel.app
 *                       alias trusted after a custom domain takes over
 */
const devOrigins =
  process.env.NODE_ENV !== "production"
    ? [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3000",
      ]
    : [];

const trustedOrigins = [
  process.env.BETTER_AUTH_URL,
  process.env.NEXT_PUBLIC_APP_URL,
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ...(process.env.TRUSTED_ORIGINS?.split(",") ?? []),
  ...devOrigins,
]
  .map((origin) => origin?.trim())
  .filter((origin): origin is string => Boolean(origin));

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  trustedOrigins: [...new Set(trustedOrigins)],
  // Counters live in Upstash via `customStorage`, NOT via the global
  // `secondaryStorage` option - that option is also used for sessions and would
  // move them out of Postgres, breaking revocable database sessions.
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      // Better Auth's default is 3/10s for sign-in; raised to 5 so several real
      // users behind one carrier-NAT address are not rejected at launch.
      "/sign-in/email": { window: 10, max: 5 },
      // Undocumented in Better Auth's docs but measured: sign-up is also
      // throttled at 3/10s by default. Same reasoning, same adjustment.
      "/sign-up/email": { window: 10, max: 5 },
      // Measured defaults, pinned explicitly so a library upgrade cannot
      // silently loosen the controls that protect outbound email.
      "/request-password-reset": { window: 10, max: 3 },
      "/send-verification-email": { window: 10, max: 3 },
      // Has no tight rule by default, so it inherits the general 100/60s. Every
      // call runs Argon2id (64 MiB, 3 passes), which makes the loose limit a
      // CPU/memory exhaustion vector. Tightened well below it.
      "/reset-password": { window: 60, max: 5 },
      "/change-password": { window: 60, max: 5 },
    },
    customStorage: { consume: consumeRateLimit },
  },
  advanced: {
    ipAddress: {
      // Only trust cf-connecting-ip when Cloudflare proxy is explicitly active;
      // otherwise rely strictly on Caddy's server-set x-real-ip so clients cannot
      // spoof CF-Connecting-IP headers to bypass rate limits.
      ipAddressHeaders:
        process.env.TRUST_CLOUDFLARE_PROXY?.trim().toLowerCase() === "true"
          ? ["cf-connecting-ip", "x-real-ip"]
          : ["x-real-ip"],
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user, context) => {
          const headers = context?.headers ?? context?.request?.headers;
          const cookieHeader = headers?.get("cookie") ?? "";
          const referer = headers?.get("referer") ?? "";
          const isEnCookie = /(?:^|;\s*)doctorfpl_locale=en(?:;|$)/.test(
            cookieHeader
          );
          const isArCookie = /(?:^|;\s*)doctorfpl_locale=ar(?:;|$)/.test(
            cookieHeader
          );
          const isEnReferer = /\/en(?:\/|\?|$)/.test(referer);
          const resolved = isEnCookie
            ? "EN"
            : isArCookie
              ? "AR"
              : isEnReferer
                ? "EN"
                : "AR";
          return { data: { ...user, locale: resolved } };
        },
      },
    },
  },
  account: {
    // Prevents silent account merging on unauthenticated sign-in: a same-email
    // OAuth login is rejected with `account_not_linked` instead of auto-merging.
    // Explicit authenticated linking from `/profile` (`linkSocial`) trusts both
    // OAuth providers (Facebook Graph `/me` never sets `email_verified: true`)
    // and lets a signed-in user connect a Google/Facebook account even when its
    // email differs from their DoctorFPL sign-up email.
    accountLinking: {
      disableImplicitLinking: true,
      trustedProviders: ["google", "facebook"],
      allowDifferentEmails: true,
    },
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "USER",
        input: false,
      },
      locale: {
        type: "string",
        required: false,
        defaultValue: "AR",
        input: false,
      },
      fplManagerId: {
        type: "number",
        required: false,
        input: false,
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    password: {
      hash: hashPassword,
      verify: verifyPassword,
    },
    // A password reset must evict anyone already holding a session, otherwise a
    // compromised account stays compromised after the owner "secures" it.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      if (!(await allowRecipientEmail(user.email))) {
        // Silently suppressed: the endpoint already returns an identical
        // response for known and unknown addresses, and replying differently
        // here would reintroduce the enumeration oracle we just closed.
        console.error(
          "[email] per-recipient throttle reached - password reset email suppressed"
        );
        return;
      }
      sendEmailDeferred({
        to: user.email,
        ...passwordResetEmail({
          name: user.name,
          url,
          locale: localeOf(user),
        }),
      });
    },
  },
  emailVerification: {
    // Sent on signup, never enforced: v1 deliberately lets unverified users sign
    // in, because gating login on verification costs 20-40% of signups.
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => {
      if (!(await allowRecipientEmail(user.email))) {
        console.error(
          "[email] per-recipient throttle reached - verification email suppressed"
        );
        return;
      }
      sendEmailDeferred({
        to: user.email,
        ...verifyEmailAddress({
          name: user.name,
          url,
          locale: localeOf(user),
        }),
      });
    },
  },
  socialProviders: { ...google, ...facebook },
  onAPIError: {
    // Send auth failures (including OAuth `account_not_linked`) to our own page
    // instead of Better Auth's unbranded default, which surfaces a raw code and
    // offers the user no way forward.
    errorURL: "/auth-error",
  },
});

export type Session = typeof auth.$Infer.Session;
