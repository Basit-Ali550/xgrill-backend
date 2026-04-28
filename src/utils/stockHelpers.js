

export const generateOrderNumber = async (prisma, prefix = 'ORD') => {
  try {
    const lastOrder = await prisma.order.findFirst({
      orderBy: { createdAt: 'desc' },
    });

    let nextNum = 1000;
    if (lastOrder && lastOrder.orderNumber) {
      const parts = lastOrder.orderNumber.split('-');
      const lastNum = parseInt(parts[parts.length - 1], 10);
      if (!isNaN(lastNum)) {
        nextNum = lastNum + 1;
      }
    }

    return `${prefix}-${nextNum}`;
  } catch (error) {
    // Fallback if DB fails or parsing fails
    const random = Math.floor(1000 + Math.random() * 9000);
    return `${prefix}-${random}`;
  }
};
export const convertToStorageUnit = (quantity, recipeUnit, storageUnit) => {
  if (!recipeUnit || recipeUnit === storageUnit) {
    return quantity;
  }

  // Weight conversions
  if (recipeUnit === 'g' && storageUnit === 'kg') {
    return quantity / 1000;
  }
  if (recipeUnit === 'kg' && storageUnit === 'g') {
    return quantity * 1000;
  }

  // Volume conversions
  if (recipeUnit === 'ml' && storageUnit === 'l') {
    return quantity / 1000;
  }
  if (recipeUnit === 'l' && storageUnit === 'ml') {
    return quantity * 1000;
  }

  // No conversion possible, return as-is
  return quantity;
};

export const checkLowStockAlert = (inventory, io) => {
  if (!inventory || !io) return;

  if (inventory.quantity <= inventory.lowStockThreshold) {
    io.emit('low_stock_alert', {
      productId: inventory.productId,
      productName: inventory.product?.name,
      quantity: inventory.quantity,
      threshold: inventory.lowStockThreshold,
    });
  }
};

export const checkIngredientLowStock = (ingredient, io) => {
  if (!ingredient || !io) return;

  if (ingredient.stock <= ingredient.lowStockThreshold) {
    io.to('admins').emit('low_stock_ingredient_alert', {
      ingredientId: ingredient.id,
      name: ingredient.name,
      stock: ingredient.stock,
      unit: ingredient.unit,
    });
  }
};


export const isDirectSaleCategory = (category, directCategories) => {
  return directCategories.includes(category);
};

export const calculateProductCost = (product) => {
  if (!product.recipe || product.recipe.length === 0) return 0;
  return product.recipe.reduce((total, item) => {
    const quantity = convertToStorageUnit(item.quantityRequired, item.unit, item.ingredient.unit);
    return total + (quantity * item.ingredient.costPerUnit);
  }, 0);
};

export const checkProductIngredientsAvailable = (product) => {
  // If no recipe, product is always available
  if (!product.recipe || product.recipe.length === 0) return true;

  // Check if ALL ingredients have stock > 0
  return product.recipe.every(r => r.ingredient && r.ingredient.stock > 0);
};

// Calculate how many units of a product can currently be prepared/sold.
// Returns null when "unlimited" (no recipe + no inventory record), 0 when out of stock,
// otherwise an integer count.
export const calculateProductAvailability = (product) => {
  // Direct-sale / inventory-only products: tracked by inventory.quantity
  if (product.inventory) {
    return Math.max(0, Math.floor(product.inventory.quantity || 0));
  }

  // Recipe-based products: bottleneck = min(ingredient.stock / quantityRequired)
  if (product.recipe && product.recipe.length > 0) {
    let min = Infinity;
    for (const r of product.recipe) {
      if (!r.ingredient) return 0;
      const required = convertToStorageUnit(r.quantityRequired, r.unit, r.ingredient.unit);
      if (!required || required <= 0) continue;
      const possible = Math.floor((r.ingredient.stock || 0) / required);
      if (possible < min) min = possible;
    }
    return min === Infinity ? null : Math.max(0, min);
  }

  // No recipe, no inventory record → treat as always available
  return null;
};

export const syncAllProductsActiveStatus = async (prisma) => {
  // REFACTORED: Use raw SQL to bulk update products instead of iterating in Node.js
  // Deactivate products that have any ingredient with 0 stock
  const deactivatedCount = await prisma.$executeRaw`
    UPDATE "products"
    SET "isActive" = false
    WHERE "isActive" = true
    AND EXISTS (
      SELECT 1 
      FROM "product_recipes" pr
      JOIN "ingredients" i ON pr."ingredientId" = i.id
      WHERE pr."productId" = "products".id
      AND i.stock <= 0
    )
  `;

  if (deactivatedCount > 0) {
    console.log(`Auto-activation sync: Deactivated ${deactivatedCount} products.`);
  }

  // After syncing products, also sync deals
  await syncDealsStatusWithProducts(prisma);

  // Return counts (deactivated lists are no longer available without extra query, which defeats optimization)
  return { updated: deactivatedCount, deactivated: [], activated: [] };
};

export const syncDealsStatusWithProducts = async (prisma) => {
  const deals = await prisma.deal.findMany();
  // Get all active product IDs for quick lookup
  const activeProducts = await prisma.product.findMany({
    where: { isActive: true },
    select: { id: true }
  });
  
  const activeProductIds = new Set(activeProducts.map(p => p.id));
  
  for (const deal of deals) {
    if (!deal.products || deal.products.length === 0) continue;
    
    // Check if ALL products in the deal are active
    const allProductsActive = deal.products.every(id => activeProductIds.has(id));
    
    if (deal.isActive && !allProductsActive) {
      // Deactivate deal if any product is inactive
      await prisma.deal.update({
        where: { id: deal.id },
        data: { isActive: false }
      });
    } else if (!deal.isActive && allProductsActive) {
      // Reactivate deal if all products are active
      await prisma.deal.update({
        where: { id: deal.id },
        data: { isActive: true }
      });
    }
  }
};

import { Prisma } from '@prisma/client';

export const getProductCostsFromDB = async (prisma, productIds) => {
  if (!productIds || productIds.length === 0) return {};

  const costs = await prisma.$queryRaw`
    SELECT 
      pr."productId", 
      SUM(
        pr."quantityRequired" * (
          CASE 
            WHEN pr.unit = i.unit THEN 1
            WHEN pr.unit = 'g' AND i.unit = 'kg' THEN 0.001
            WHEN pr.unit = 'kg' AND i.unit = 'g' THEN 1000
            WHEN pr.unit = 'ml' AND i.unit = 'l' THEN 0.001
            WHEN pr.unit = 'l' AND i.unit = 'ml' THEN 1000
            ELSE 1 
          END
        ) * i."costPerUnit"
      ) as "totalCost"
    FROM "product_recipes" pr
    JOIN "ingredients" i ON pr."ingredientId" = i.id
    WHERE pr."productId" IN (${Prisma.join(productIds)})
    GROUP BY pr."productId"
  `;

  // Convert array to map
  const costMap = {};
  costs.forEach(c => {
    costMap[c.productId] = c.totalCost || 0;
  });
  
  return costMap;
};
