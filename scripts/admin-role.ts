import "./load-env";
import { prisma } from "../src/lib/prisma";

async function main() {
  const targetArg = process.argv[2]?.trim();

  if (targetArg) {
    const user = await prisma.user.findUnique({
      where: { email: targetArg.toLowerCase() },
      select: { id: true, name: true, email: true, role: true },
    });

    let matched = user;
    if (!matched) {
      matched = await prisma.user.findFirst({
        where: { email: { equals: targetArg, mode: "insensitive" } },
        select: { id: true, name: true, email: true, role: true },
      });
    }

    if (!matched) {
      console.error(`User not found for email: ${targetArg}`);
      process.exit(1);
    }

    const updated = await prisma.user.update({
      where: { id: matched.id },
      data: { role: "ADMIN" },
      select: { id: true, name: true, email: true, role: true },
    });
    console.log(
      `Granted ADMIN role -> ${updated.name} <${updated.email}> (${updated.id})`
    );
    await prisma.$disconnect();
    return;
  }

  const users = await prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });

  console.log(`Total registered users: ${users.length}`);
  for (const u of users) {
    console.log(
      `  [${u.role}] ${u.name} (${u.id}) — created ${u.createdAt.toISOString()}`
    );
  }

  // If zero ADMIN accounts exist yet and there is exactly 1 owner account (or first user),
  // report instructions clearly.
  const hasAdmin = users.some((u) => u.role === "ADMIN");
  if (!hasAdmin && users.length > 0) {
    console.log(
      "\nNo ADMIN account set yet. Run: npm run admin:grant -- <email>"
    );
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
