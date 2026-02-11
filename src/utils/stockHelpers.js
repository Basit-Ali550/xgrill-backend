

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

export const syncAllProductsActiveStatus = async (prisma) => {
  // Get all products with recipes
  const products = await prisma.product.findMany({
    where: { isInventoryOnly: false },
    include: { recipe: { include: { ingredient: true } } }
  });

  const deactivated = [];
  const activated = [];

  for (const product of products) {
    const hasIngredients = checkProductIngredientsAvailable(product);
    
    // Only update if status needs to change
    if (product.isActive && !hasIngredients) {
      // Product should be deactivated
      await prisma.product.update({
        where: { id: product.id },
        data: { isActive: false }
      });
      deactivated.push(product.name);
    } 
    // Auto-reactivation removed to allow manual control. 
    // If admin sets Inactive, it should stay Inactive even if stock is available.
    /* else if (!product.isActive && hasIngredients && product.recipe?.length > 0) {
      await prisma.product.update({
        where: { id: product.id },
        data: { isActive: true }
      });
      activated.push(product.name);
    } */
  }

  if (deactivated.length > 0 || activated.length > 0) {
    console.log(`Auto-activation sync: Deactivated ${deactivated.length}, Activated ${activated.length}`);
  }

  // After syncing products, also sync deals
  await syncDealsStatusWithProducts(prisma);

  return { updated: deactivated.length + activated.length, deactivated, activated };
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
