/**
 * Seed the Qestino database with the demo data (users, merchants,
 * products, plans, subscriptions) — the same seed the in-memory store
 * starts with. Idempotent: if users already exist nothing is inserted.
 *
 * Run (DATABASE_URL must point at the target database):
 *   npm run db:seed
 */
import { PrismaClient } from "@prisma/client";
import { seedPrismaDatabase } from "../src/server/prisma-store";

const prisma = new PrismaClient();

async function main() {
  const seeded = await seedPrismaDatabase(prisma);
  const counts = {
    users: await prisma.user.count(),
    merchants: await prisma.merchant.count(),
    products: await prisma.product.count(),
    plans: await prisma.plan.count(),
    subscriptions: await prisma.merchantSubscription.count(),
  };
  console.log(seeded ? "Seed inserted." : "Database already seeded — nothing inserted.");
  console.log("Row counts:", counts);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
