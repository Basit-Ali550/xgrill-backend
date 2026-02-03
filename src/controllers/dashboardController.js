import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess } from '../utils/responseHelper.js';

export const getDashboardStats = catchAsync(async (req, res) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // 1. Daily Revenue (Orders from today, not cancelled)
  const revenueResult = await prisma.order.aggregate({
    _sum: { totalAmount: true },
    where: {
      createdAt: { gte: today },
      status: 'DELIVERED'
    }
  });
  const dailyRevenue = revenueResult._sum.totalAmount || 0;

  // 2. Total Investment (Current Stock Value)
  // Products in Inventory
  const inventoryItems = await prisma.inventory.findMany({
    include: { product: true }
  });
  const productInvestment = inventoryItems.reduce((sum, item) => {
    return sum + (item.quantity * (item.product.purchasePrice || 0));
  }, 0);

  // Ingredients
  const ingredients = await prisma.ingredient.findMany();
  const ingredientInvestment = ingredients.reduce((sum, item) => {
    return sum + (item.stock * (item.costPerUnit || 0));
  }, 0);

  const totalInvestment = productInvestment + ingredientInvestment;

  // 3. Total Loss (Waste/Expired from logs)
  // We sum up the negative values for WASTE and EXPIRED reasons
  // Note: 'reason' is stored as free text usually, but we check for keywords or just rely on negative values with specific reasons.
  // In our controllers we use "Manual adjustment" if reason not provided, but frontend usually provides "Waste" or "Expired".
  // Let's filter by negative values generally if reason suggests loss.
  
  const lossResult = await prisma.inventoryLog.aggregate({
    _sum: { totalValue: true },
    where: {
      totalValue: { lt: 0 },
      reason: { in: ['Waste', 'Expired', 'WASTE', 'EXPIRED', 'waste', 'expired'] } 
    }
  });
  
  // totalValue is negative for loss, so take absolute
  const totalLoss = Math.abs(lossResult._sum.totalValue || 0);

  return sendSuccess(res, {
    dailyRevenue,
    totalInvestment,
    totalLoss
  });
});
