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
  const lossResult = await prisma.inventoryLog.aggregate({
    _sum: { totalValue: true },
    where: {
      totalValue: { lt: 0 },
      reason: { in: ['Waste', 'Expired', 'WASTE', 'EXPIRED', 'waste', 'expired'] } 
    }
  });
  
  // totalValue is negative for loss, so take absolute
  const totalLoss = Math.abs(lossResult._sum.totalValue || 0);


  // 4. Total Customers
  const totalCustomers = await prisma.user.count({
    where: { role: 'USER' }
  });

  // 5. Active Deals
  const activeDeals = await prisma.deal.count({
    where: { isActive: true }
  });

  // 6. Total Discount Given (Only on Delivered Orders)
  // We need to fetch order items that are deals and calculate difference
  const discountItems = await prisma.orderItem.findMany({
    where: {
      dealId: { not: null },
      order: { status: 'DELIVERED' }
    },
    include: {
      deal: true
    }
  });

  const totalDiscountGiven = discountItems.reduce((sum, item) => {
    if (!item.deal) return sum;
    const discountPerItem = (item.deal.originalPrice || 0) - (item.deal.dealPrice || 0);
    return sum + (discountPerItem * item.quantity);
  }, 0);

  return sendSuccess(res, {
    dailyRevenue,
    totalInvestment,
    totalLoss,
    totalCustomers,
    activeDeals,
    totalDiscountGiven
  });
});
