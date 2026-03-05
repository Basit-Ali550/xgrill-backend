import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendError, sendNotFound } from '../utils/responseHelper.js';
import { emit } from '../utils/socketEmitter.js';
import { logActivity } from '../utils/auditLogger.js';

async function checkProductIngredientsAvailable(productId) {
  const recipe = await prisma.productRecipe.findMany({
    where: { productId },
    include: { ingredient: true }
  });
  if (recipe.length === 0) return true;
  return recipe.every(r => r.ingredient.stock > 0);
}
async function updateProductsActivationStatus(ingredientId, req) {
  const affectedRecipes = await prisma.productRecipe.findMany({
    where: { ingredientId },
    select: { productId: true }
  });

  const productIds = [...new Set(affectedRecipes.map(r => r.productId))];

  for (const productId of productIds) {
    const isAvailable = await checkProductIngredientsAvailable(productId);

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { isActive: true, name: true }
    });

    if (product && product.isActive !== isAvailable) {
      const updatedProduct = await prisma.product.update({
        where: { id: productId },
        data: { isActive: isAvailable },
        include: { variants: true, recipe: { include: { ingredient: true } } }
      });
      emit(req, 'product_updated', { ...updatedProduct, price: updatedProduct.basePrice });
      
      console.log(`Product "${product.name}" auto-${isAvailable ? 'activated' : 'deactivated'} based on ingredient availability`);
    }
  }
}

// Get all ingredients
export const getAllIngredients = catchAsync(async (req, res) => {
  const { unit, startDate, endDate, sort, order } = req.query;

  const where = {};
  if (unit) {
    where.unit = unit;
  }
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      const start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      where.createdAt.gte = start;
    }
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  // Sorting
  const orderBy = {};
  if (sort) {
    orderBy[sort] = order === 'asc' ? 'asc' : 'desc';
  } else {
    // Default: Newest first
    orderBy.createdAt = 'desc';
  }

  const ingredients = await prisma.ingredient.findMany({
    where,
    orderBy,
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

  await logActivity(req, {
    action: 'CREATE',
    entity: 'INGREDIENT',
    entityId: ingredient.id,
    entityName: ingredient.name,
    details: { stock: ingredient.stock, unit: ingredient.unit, costPerUnit: ingredient.costPerUnit },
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

  await logActivity(req, {
    action: 'UPDATE',
    entity: 'INGREDIENT',
    entityId: ingredient.id,
    entityName: ingredient.name,
    details: {
      before: { name: oldIngredient.name, stock: oldIngredient.stock, unit: oldIngredient.unit, costPerUnit: oldIngredient.costPerUnit },
      after: { name: ingredient.name, stock: ingredient.stock, unit: ingredient.unit, costPerUnit: ingredient.costPerUnit },
    },
  });

  return sendSuccess(res, ingredient, 'Ingredient updated successfully');
});

// Delete ingredient
export const deleteIngredient = catchAsync(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.ingredient.findUnique({ where: { id } });
  await prisma.ingredient.delete({ where: { id } });

  if (existing) {
    await logActivity(req, {
      action: 'DELETE',
      entity: 'INGREDIENT',
      entityId: id,
      entityName: existing.name,
      details: { deleted: { name: existing.name, stock: existing.stock, unit: existing.unit, costPerUnit: existing.costPerUnit } },
    });
  }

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

  if ((oldStock === 0 && newStock > 0) || (oldStock > 0 && newStock === 0)) {
    await updateProductsActivationStatus(id, req);
  }

  await logActivity(req, {
    action: 'ADJUST',
    entity: 'INGREDIENT',
    entityId: id,
    entityName: current.name,
    details: { oldStock, newStock, adjustment: parseFloat(adjustment), reason: reason || 'Manual adjustment' },
  });

  const message = `Stock adjusted by ${adjustment > 0 ? '+' : ''}${adjustment} ${current.unit} (${reason || 'No reason provided'})`;
  return sendSuccess(res, ingredient, message);
});
