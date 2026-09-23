import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { hashPassword, verifyPassword } from "./password";
import { prisma } from "./prisma";
import { consumeRateLimit } from "./rate-limit";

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

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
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
    },
    customStorage: { consume: consumeRateLimit },
  },
  advanced: {
    ipAddress: {
      // Cloudflare sets this. We deliberately do NOT fall back to
      // x-forwarded-for: Better Auth refuses to trust comma-separated chains
      // because the leftmost token is client-controlled. This is only safe
      // while Cloudflare is the sole ingress path to the origin.
      ipAddressHeaders: ["cf-connecting-ip"],
    },
  },
  account: {
    // Prevents silent account merging: a same-email OAuth sign-in is rejected
    // with `account_not_linked` instead of being auto-linked to an existing
    // user row. Without this, anyone could pre-register a victim's email with a
    // password and gain access when the victim later uses Google sign-in.
    accountLinking: {
      disableImplicitLinking: true,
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
        defaultValue: "EN",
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
  },
  socialProviders: { ...google, ...facebook },
});

export type Session = typeof auth.$Infer.Session;
