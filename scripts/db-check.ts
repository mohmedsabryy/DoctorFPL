import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const created = await prisma.syncRun.create({
    data: { job: "db-check", status: "SUCCESS", finishedAt: new Date() },
  });

  const total = await prisma.syncRun.count();
  const byJob = await prisma.syncRun.count({ where: { job: "db-check" } });
  const latest = await prisma.syncRun.findFirst({
    orderBy: { startedAt: "desc" },
  });

  console.log("inserted     :", created.id, "|", created.job, "|", created.status);
  console.log("total rows   :", total);
  console.log("db-check rows:", byJob);
  console.log("latest       :", latest?.id, "|", latest?.startedAt.toISOString());
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
