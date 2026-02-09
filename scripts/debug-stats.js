
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  try {
    console.log("Testing Dashboard Queries...");
    const start = new Date();
    start.setHours(0,0,0,0);
    const end = new Date();
    end.setHours(23,59,59,999);

    console.log("1. Revenue Query");
    const revenue = await prisma.order.aggregate({
        _sum: { totalAmount: true },
        where: { createdAt: { gte: start, lte: end }, status: 'DELIVERED' }
    });
    console.log("Revenue result:", revenue);

    console.log("2. Loss Query");
    const loss = await prisma.inventoryLog.aggregate({
        _sum: { totalValue: true },
        where: {
            createdAt: { gte: start, lte: end },
            totalValue: { lt: 0 },
            NOT: {
              reason: { contains: 'Sold', mode: 'insensitive' }
            }
        }
    });
    console.log("Loss result:", loss);

    console.log("3. Investment Added Query");
    const inv = await prisma.inventoryLog.aggregate({
        _sum: { totalValue: true },
        where: { createdAt: { gte: start, lte: end }, totalValue: { gt: 0 } }
    });
    console.log("Investment result:", inv);

  } catch(e) {
    console.error("❌ ERROR:", e);
  } finally {
    await prisma.$disconnect();
  }
}

main();
