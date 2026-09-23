import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvFile(file: string) {
  try {
    const content = readFileSync(resolve(process.cwd(), file), "utf8");
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
      if (!match) continue;
      const [, key, rawValue] = match;
      if (process.env[key] !== undefined) continue;
      let value = rawValue.trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // .env is optional (CI supplies real env vars)
  }
}

loadEnvFile(".env");

const TEST_EMAIL_PREFIX = "auth-check+";

/**
 * Neon suspends idle compute, so the first query can fail with
 * PrismaClientInitializationError while the database wakes. Warm the connection
 * once, with backoff, instead of letting a cold start look like a test failure.
 */
async function warmDatabase(attempts = 4) {
  const { prisma } = await import("../src/lib/prisma");
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      if (attempt > 1) console.log(`   (database awake after ${attempt} attempts)`);
      return;
    } catch (error) {
      if (attempt === attempts) throw error;
      const waitMs = attempt * 2000;
      console.log(
        `   (database cold start - retry ${attempt}/${attempts - 1} in ${waitMs / 1000}s)`
      );
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

type SessionShape = {
  user?: Record<string, unknown>;
  session?: Record<string, unknown>;
} | null;

async function main() {
  const { auth } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");

  await warmDatabase();

  const email = `${TEST_EMAIL_PREFIX}${Date.now()}@doctorfpl.test`;
  const password = "TestPassword123!";

  await prisma.user.deleteMany({
    where: { email: { startsWith: TEST_EMAIL_PREFIX } },
  });

  const signUp = await auth.api.signUpEmail({
    body: { name: "Auth Check", email, password },
  });
  console.log("1. signUpEmail   :", signUp.user.id, "|", signUp.user.email);

  const account = await prisma.account.findFirst({
    where: { userId: signUp.user.id, providerId: "credential" },
    select: { id: true, password: true },
  });
  const stored = account?.password ?? "";
  const algo = stored.startsWith("$argon2id$")
    ? "argon2id (override ACTIVE)"
    : stored.toLowerCase().includes("scrypt")
      ? "scrypt (Better Auth default - OVERRIDE NOT ACTIVE)"
      : stored
        ? "unrecognised"
        : "(no password stored)";
  console.log("2. account row   :", account?.id, "| providerId=credential |", algo);

  const signIn = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  const headers = (signIn as { headers?: Headers }).headers;
  const setCookie = headers?.get("set-cookie") ?? "";
  console.log("3. signInEmail   : ok | set-cookie issued:", setCookie.length > 0);

  const session = (await auth.api.getSession({
    headers: new Headers({ cookie: setCookie.split(";")[0] }),
  })) as SessionShape;

  console.log("4. getSession    :", JSON.stringify(session, null, 2));

  let wrongPasswordRejected = false;
  try {
    await auth.api.signInEmail({ body: { email, password: "definitely-wrong" } });
  } catch {
    wrongPasswordRejected = true;
  }
  console.log(
    "5. wrong password:",
    wrongPasswordRejected ? "rejected" : "ACCEPTED (BUG)"
  );

  console.log(
    "6. role in session:",
    session?.user?.role ?? "(absent - needs user.additionalFields)"
  );

  const sessionsBeforeSignOut = await prisma.session.count({
    where: { userId: signUp.user.id },
  });
  const signOutResult = await auth.api.signOut({
    headers: new Headers({ cookie: setCookie.split(";")[0] }),
  });
  const sessionsAfterSignOut = await prisma.session.count({
    where: { userId: signUp.user.id },
  });
  console.log(
    "7. signOut       :",
    signOutResult && signOutResult.success ? "reported ok" : "FAILED",
    `| session rows ${sessionsBeforeSignOut} -> ${sessionsAfterSignOut} (expect -1):`,
    sessionsAfterSignOut === sessionsBeforeSignOut - 1 ? "correct" : "UNEXPECTED"
  );

  const cleaned = await prisma.user.deleteMany({
    where: { email: { startsWith: TEST_EMAIL_PREFIX } },
  });
  const leftoverAccounts = await prisma.account.count({
    where: { user: { email: { startsWith: TEST_EMAIL_PREFIX } } },
  });
  console.log(
    "8. cleanup       : removed",
    cleaned.count,
    "test user(s) | accounts left:",
    leftoverAccounts
  );

  const social = (auth.options as { socialProviders?: Record<string, unknown> })
    .socialProviders;
  const providerNames = Object.keys(social ?? {});
  console.log(
    "9. providers     :",
    providerNames.length
      ? providerNames.join(", ")
      : "(none registered - credentials only)"
  );
  console.log(
    "   (Better Auth exposes no /api/auth/providers endpoint; this is the equivalent check)"
  );
}

main()
  .then(async () => {
    const { prisma } = await import("../src/lib/prisma");
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    const { prisma } = await import("../src/lib/prisma");
    await prisma.$disconnect();
    process.exit(1);
  });
