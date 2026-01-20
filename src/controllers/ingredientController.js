const prisma = require('../config/database');

// Get all ingredients
const getAllIngredients = async (req, res, next) => {
  try {
    const ingredients = await prisma.ingredient.findMany({
      orderBy: { name: 'asc' },
    });

    res.json({
      success: true,
      data: ingredients,
    });
  } catch (error) {
    next(error);
  }
};

// Create a new ingredient
const createIngredient = async (req, res, next) => {
  try {
    const { name, unit, stock, costPerUnit, lowStockThreshold } = req.body;

    const ingredient = await prisma.ingredient.create({
      data: {
        name,
        unit,
        stock: parseFloat(stock || 0),
        costPerUnit: parseFloat(costPerUnit || 0),
        lowStockThreshold: parseFloat(lowStockThreshold || 10),
      },
    });

    res.status(201).json({
      success: true,
      message: 'Ingredient created successfully',
      data: ingredient,
    });
  } catch (error) {
    next(error);
  }
};

// Update an ingredient
const updateIngredient = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, unit, stock, costPerUnit, lowStockThreshold } = req.body;

    const ingredient = await prisma.ingredient.update({
      where: { id },
      data: {
        name,
        unit,
        stock: stock !== undefined ? parseFloat(stock) : undefined,
        costPerUnit: costPerUnit !== undefined ? parseFloat(costPerUnit) : undefined,
        lowStockThreshold: lowStockThreshold !== undefined ? parseFloat(lowStockThreshold) : undefined,
      },
    });

    res.json({
      success: true,
      message: 'Ingredient updated successfully',
      data: ingredient,
    });
  } catch (error) {
    next(error);
  }
};

// Delete an ingredient
const deleteIngredient = async (req, res, next) => {
  try {
    const { id } = req.params;

    await prisma.ingredient.delete({
      where: { id },
    });

    res.json({
      success: true,
      message: 'Ingredient deleted successfully',
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllIngredients,
  createIngredient,
  updateIngredient,
  deleteIngredient,
};
