import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendError, sendNotFound } from '../utils/responseHelper.js';
import { emit } from '../utils/socketEmitter.js';

/**
 * Check if all ingredients for a product are available (stock > 0)
 * @param {string} productId 
 * @returns {Promise<boolean>}
 */
async function checkProductIngredientsAvailable(productId) {
  const recipe = await prisma.productRecipe.findMany({
    where: { productId },
    include: { ingredient: true }
  });

  // If no recipe, product is always available
  if (recipe.length === 0) return true;

  // Check if all ingredients have stock > 0
  return recipe.every(r => r.ingredient.stock > 0);
}

/**
 * Update product isActive status based on ingredient availability
 * @param {string} ingredientId - The ingredient that was updated
 * @param {object} req - Request object for socket emit
 */
async function updateProductsActivationStatus(ingredientId, req) {
  // Find all products using this ingredient
  const affectedRecipes = await prisma.productRecipe.findMany({
    where: { ingredientId },
    select: { productId: true }
  });

  const productIds = [...new Set(affectedRecipes.map(r => r.productId))];

  for (const productId of productIds) {
    const isAvailable = await checkProductIngredientsAvailable(productId);
    
    // Get current product state
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { isActive: true, name: true }
    });

    // Only update if status needs to change
    if (product && product.isActive !== isAvailable) {
      const updatedProduct = await prisma.product.update({
        where: { id: productId },
        data: { isActive: isAvailable },
        include: { variants: true, recipe: { include: { ingredient: true } } }
      });

      // Emit socket event for real-time update
      emit(req, 'product_updated', { ...updatedProduct, price: updatedProduct.basePrice });
      
      console.log(`Product "${product.name}" auto-${isAvailable ? 'activated' : 'deactivated'} based on ingredient availability`);
    }
  }
}

// Get all ingredients
export const getAllIngredients = catchAsync(async (req, res) => {
  const ingredients = await prisma.ingredient.findMany({
    orderBy: { name: 'asc' },
  });

  return sendSuccess(res, ingredients);
});

// Create ingredient
export const createIngredient = catchAsync(async (req, res) => {
  const { name, unit, stock, costPerUnit, lowStockThreshold } = req.body;

  const ingredient = await prisma.ingredient.create({
    data: {
      name, unit,
      stock: parseFloat(stock || 0),
      costPerUnit: parseFloat(costPerUnit || 0),
      lowStockThreshold: parseFloat(lowStockThreshold || 10),
    },
  });

  return sendCreated(res, ingredient, 'Ingredient created successfully');
});

// Update ingredient
export const updateIngredient = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { name, unit, stock, costPerUnit, lowStockThreshold } = req.body;

  const oldIngredient = await prisma.ingredient.findUnique({ where: { id } });
  const oldStock = oldIngredient?.stock || 0;

  const ingredient = await prisma.ingredient.update({
    where: { id },
    data: {
      name, unit,
      stock: stock !== undefined ? parseFloat(stock) : undefined,
      costPerUnit: costPerUnit !== undefined ? parseFloat(costPerUnit) : undefined,
      lowStockThreshold: lowStockThreshold !== undefined ? parseFloat(lowStockThreshold) : undefined,
    },
  });

  // Check if stock changed and update affected products
  const newStock = ingredient.stock;
  if (oldStock !== newStock) {
    await updateProductsActivationStatus(id, req);
  }

  return sendSuccess(res, ingredient, 'Ingredient updated successfully');
});

// Delete ingredient
export const deleteIngredient = catchAsync(async (req, res) => {
  const { id } = req.params;

  await prisma.ingredient.delete({ where: { id } });

  return sendSuccess(res, null, 'Ingredient deleted successfully');
});

// Adjust stock
export const adjustStock = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { adjustment, reason, newPrice } = req.body;

  if (adjustment === undefined || adjustment === 0) {
    return sendError(res, 'Adjustment value is required and cannot be zero');
  }

  const current = await prisma.ingredient.findUnique({ where: { id } });
  if (!current) return sendNotFound(res, 'Ingredient');

  const oldStock = current.stock;
  const newStock = oldStock + parseFloat(adjustment);
  
  if (newStock < 0) {
    return sendError(res, `Cannot adjust. Current stock is ${current.stock} ${current.unit}. Adjustment would result in negative stock.`);
  }

  const updateData = {
    stock: newStock,
    lastAdjustmentReason: reason || 'Manual adjustment',
    lastAdjustmentDate: new Date()
  };

  if (newPrice !== undefined && newPrice !== null && newPrice !== '') {
    updateData.costPerUnit = parseFloat(newPrice);
  }

  /* Transaction for logging */
  const ingredient = await prisma.$transaction(async (prisma) => {
    const updatedIngredient = await prisma.ingredient.update({
      where: { id },
      data: updateData,
    });

    await prisma.inventoryLog.create({
      data: {
        type: 'INGREDIENT',
        itemId: id,
        change: parseFloat(adjustment),
        reason: reason || 'Manual adjustment',
        costPerUnit: updatedIngredient.costPerUnit,
        totalValue: parseFloat(adjustment) * updatedIngredient.costPerUnit,
      }
    });

    return updatedIngredient;
  });

  // Auto-activate/deactivate products based on stock change
  // If stock went from 0 to >0, or from >0 to 0, update affected products
  if ((oldStock === 0 && newStock > 0) || (oldStock > 0 && newStock === 0)) {
    await updateProductsActivationStatus(id, req);
  }

  const message = `Stock adjusted by ${adjustment > 0 ? '+' : ''}${adjustment} ${current.unit} (${reason || 'No reason provided'})`;
  return sendSuccess(res, ingredient, message);
});
