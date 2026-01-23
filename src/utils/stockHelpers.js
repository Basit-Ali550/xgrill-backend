
/**
 * Generate a unique order number
 * @param {string} prefix - Prefix for order number (default: 'ORD')
 * @returns {string} - Generated order number
 */
export const generateOrderNumber = (prefix = 'ORD') => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${timestamp}-${random}`;
};

/**
 * Convert recipe quantity to ingredient's storage unit
 * @param {number} quantity - Quantity in recipe unit
 * @param {string} recipeUnit - Unit used in recipe (e.g., 'g', 'ml')
 * @param {string} storageUnit - Unit used for storage (e.g., 'kg', 'l')
 * @returns {number} - Converted quantity in storage unit
 */
export const convertToStorageUnit = (quantity, recipeUnit, storageUnit) => {
  // If no recipe unit specified, assume same as storage unit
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

/**
 * Check and emit low stock alert for inventory
 * @param {Object} inventory - Inventory object with quantity, lowStockThreshold, product
 * @param {Object} io - Socket.io instance
 */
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

/**
 * Check and emit low stock alert for ingredients
 * @param {Object} ingredient - Ingredient object with stock, lowStockThreshold
 * @param {Object} io - Socket.io instance
 */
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
    return total + (item.quantityRequired * item.ingredient.costPerUnit);
  }, 0);
};
