import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendError, sendNotFound } from '../utils/responseHelper.js';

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

  const ingredient = await prisma.ingredient.update({
    where: { id },
    data: {
      name, unit,
      stock: stock !== undefined ? parseFloat(stock) : undefined,
      costPerUnit: costPerUnit !== undefined ? parseFloat(costPerUnit) : undefined,
      lowStockThreshold: lowStockThreshold !== undefined ? parseFloat(lowStockThreshold) : undefined,
    },
  });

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

  const newStock = current.stock + parseFloat(adjustment);
  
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

  /* Refactored to use transaction for logging */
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

  const message = `Stock adjusted by ${adjustment > 0 ? '+' : ''}${adjustment} ${current.unit} (${reason || 'No reason provided'})`;
  return sendSuccess(res, ingredient, message);
});
