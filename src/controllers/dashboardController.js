import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess } from '../utils/responseHelper.js';

import { calculateProductCost } from '../utils/stockHelpers.js';

export const getDashboardStats = catchAsync(async (req, res) => {
  const { startDate, endDate } = req.query;
  let start = new Date();
  start.setHours(0, 0, 0, 0);
  let end = new Date();
  end.setHours(23, 59, 59, 999);

  if (startDate) {
    start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
  }
  if (endDate) {
    end = new Date(endDate);
    end.setHours(23, 59, 59, 999);
  }

  // 1. REVENUE (Confirmed Sales)
  const revenueResult = await prisma.order.aggregate({
    _sum: { totalAmount: true },
    where: {
      createdAt: { gte: start, lte: end },
      status: { in: ['DELIVERED', 'COMPLETED'] }
    }
  });
  const revenue = revenueResult._sum.totalAmount || 0;

  // 2. INVESTMENT ADDED (New Stock Value)
  // Sum of positive inventory logs (Restock/Adjustments)
  const investmentAddedResult = await prisma.inventoryLog.aggregate({
    _sum: { totalValue: true },
    where: {
      createdAt: { gte: start, lte: end },
      totalValue: { gt: 0 }
    }
  });
  const investmentAdded = investmentAddedResult._sum.totalValue || 0;

  // 3. LOSS / WASTE
  // 3. LOSS / WASTE
  const lossResult = await prisma.inventoryLog.aggregate({
    _sum: { totalValue: true },
    where: {
      createdAt: { gte: start, lte: end },
      totalValue: { lt: 0 },
      // Exclude Sales and Restocks (though restocks are >0 usually). 
      // Main exclusion is standard sales which are NOT waste.
      NOT: {
         reason: { contains: 'Sold', mode: 'insensitive' }
      }
    }
  });
  const totalLoss = Math.abs(lossResult._sum.totalValue || 0);

  // 4. COGS (Cost of Goods Sold)
  // A. Build Product Cost Map
  const allProducts = await prisma.product.findMany({
    include: { recipe: { include: { ingredient: true } } }
  });
  
  const productCostMap = {};
  allProducts.forEach(p => {
    if (p.recipe && p.recipe.length > 0) {
      productCostMap[p.id] = calculateProductCost(p);
    } else {
      productCostMap[p.id] = p.purchasePrice || 0;
    }
  });

  // B. Build Deal Cost Map
  const allDeals = await prisma.deal.findMany();
  const dealCostMap = {};
  allDeals.forEach(d => {
    if (d.products && d.products.length > 0) {
      let cost = 0;
      d.products.forEach(pid => cost += (productCostMap[pid] || 0));
      dealCostMap[d.id] = cost;
    } else {
      dealCostMap[d.id] = 0;
    }
  });

  // C. Calculate COGS for Delivered Orders
  // C. Calculate COGS for Delivered Orders
  // REFACTORED: Use groupBy to aggregate item quantities instead of fetching all orders
  const soldItems = await prisma.orderItem.groupBy({
    by: ['productId', 'dealId'],
    _sum: { quantity: true },
    where: {
      order: {
        createdAt: { gte: start, lte: end },
        status: { in: ['DELIVERED', 'COMPLETED'] }
      }
    }
  });

  let cogs = 0;
  soldItems.forEach(item => {
    const quantity = item._sum.quantity || 0;
    if (item.productId) {
      cogs += (productCostMap[item.productId] || 0) * quantity;
    } else if (item.dealId) {
      cogs += (dealCostMap[item.dealId] || 0) * quantity;
    }
  });

  const grossProfit = revenue - cogs;
  const netProfit = grossProfit - totalLoss; // Gross Profit minus Waste Loss

  // 5. SNAPSHOT METRICS (Current State - Independent of Date Filter)
  
  // Total Investment (Current Stock Value)
  const inventoryItems = await prisma.inventory.findMany({ include: { product: true } });
  const productInvestment = inventoryItems.reduce((sum, item) => sum + (item.quantity * (item.product.purchasePrice || 0)), 0);
  
  const ingredients = await prisma.ingredient.findMany();
  const ingredientInvestment = ingredients.reduce((sum, item) => sum + (item.stock * (item.costPerUnit || 0)), 0);
  
  let currentInvestment = productInvestment + ingredientInvestment;

  // If Date Filter is applied (and endDate is in the past), calculate Historical Stock Value
  // Formula: HistoricValue = CurrentValue + COGS(Future) - NetInventoryLogChange(Future)
  const now = new Date();
  if (end < now) {
     // REFACTORED: Use groupBy for future orders
     const futureSoldItems = await prisma.orderItem.groupBy({
       by: ['productId', 'dealId'],
       _sum: { quantity: true },
       where: {
         order: {
           createdAt: { gt: end },
           status: { not: 'CANCELLED' }
         }
       }
     });

     let futureCOGS = 0;
     futureSoldItems.forEach(item => {
       const quantity = item._sum.quantity || 0;
       if (item.productId) {
         futureCOGS += (productCostMap[item.productId] || 0) * quantity;
       } else if (item.dealId) {
          futureCOGS += (dealCostMap[item.dealId] || 0) * quantity;
       }
     });

     const futureLogs = await prisma.inventoryLog.aggregate({
       _sum: { totalValue: true },
       where: { createdAt: { gt: end } }
     });
     
     const netLogChange = futureLogs._sum.totalValue || 0;
     
     // Rollback
     currentInvestment = currentInvestment + futureCOGS - netLogChange;
  }

  // Total Customers
  const totalCustomers = await prisma.user.count({ where: { role: 'USER' } });

  // Active Deals
  const activeDeals = await prisma.deal.count({ where: { isActive: true } });

  // Total Discount Given (Flow Metric)
  const discountItems = await prisma.orderItem.findMany({
    where: {
      dealId: { not: null },
      order: { 
        status: { in: ['DELIVERED', 'COMPLETED'] },
        createdAt: { gte: start, lte: end } 
      }
    },
    include: { deal: true }
  });
  const totalDiscountGiven = discountItems.reduce((sum, item) => {
    if (!item.deal) return sum;
    const discountPerItem = (item.deal.originalPrice || 0) - (item.deal.dealPrice || 0);
    return sum + (discountPerItem * item.quantity);
  }, 0);
  // 6. COUNTS
  // Date-Filtered Orders
  const totalOrders = await prisma.order.count({
    where: {
      createdAt: { gte: start, lte: end }
    }
  });

  // Deals Sold
  const dealsSoldResult = await prisma.orderItem.aggregate({
    _sum: { quantity: true },
    where: {
      dealId: { not: null },
      order: {
        createdAt: { gte: start, lte: end },
        status: { in: ['DELIVERED', 'COMPLETED'] }
      }
    }
  });
  const dealsSold = dealsSoldResult._sum.quantity || 0;

  const totalProducts = await prisma.product.count({ where: { isActive: true } });
  
  // Low Stock
  let lowStockItems = 0;
  inventoryItems.forEach(item => {
    if (item.quantity <= item.lowStockThreshold) lowStockItems++;
  });
  ingredients.forEach(item => {
    if (item.stock <= item.lowStockThreshold) lowStockItems++;
  });

  return sendSuccess(res, {
    revenue,
    cogs,
    grossProfit,
    netProfit,
    investmentAdded,
    totalLoss,
    currentInvestment,
    totalCustomers,
    activeDeals,
    dealsSold, // New metric
    totalDiscountGiven,
    totalOrders,
    totalProducts,
    lowStockItems,
    dateRange: { start, end }
  });
});
