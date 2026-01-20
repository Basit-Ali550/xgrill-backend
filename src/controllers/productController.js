const prisma = require('../config/database');

// Helper to calculate product cost based on recipe
const calculateProductCost = (product) => {
  if (!product.recipe || product.recipe.length === 0) return 0;
  return product.recipe.reduce((total, item) => {
    return total + (item.quantityRequired * item.ingredient.costPerUnit);
  }, 0);
};

// Get all products (with inventory and recipe cost)
const getAllProducts = async (req, res, next) => {
  try {
    const { category, search, active } = req.query;

    const where = {};

    if (category) {
      where.category = category;
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (active !== undefined) {
      where.isActive = active === 'true';
    }

    const products = await prisma.product.findMany({
      where,
      include: {
        inventory: true,
        recipe: {
          include: { ingredient: true }
        }
      },
      orderBy: { createdAt: 'desc' },
    });
    
    // Add calculated cost to response
    const productsWithCost = products.map(p => ({
      ...p,
      calculatedCost: calculateProductCost(p)
    }));

    res.json({
      success: true,
      data: productsWithCost,
    });
  } catch (error) {
    next(error);
  }
};

// Get single product
const getProduct = async (req, res, next) => {
  try {
    const { id } = req.params;

    const product = await prisma.product.findUnique({
      where: { id },
      include: { 
        inventory: true,
        recipe: {
          include: { ingredient: true }
        }
      },
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    res.json({
      success: true,
      data: {
        ...product,
        calculatedCost: calculateProductCost(product)
      },
    });
  } catch (error) {
    next(error);
  }
};

// Create product (Admin only)
const createProduct = async (req, res, next) => {
  try {
    // recipeData should be an array of { ingredientId, quantityRequired }
    const { name, description, price, image, category, ingredients, recipeData, initialStock, lowStockThreshold } = req.body;

    // Build the create query
    const createData = {
        name,
        description,
        price: parseFloat(price),
        image,
        category,
        ingredients: ingredients || [], // legacy support
        inventory: {
          create: {
            quantity: initialStock ? parseInt(initialStock) : 0,
            lowStockThreshold: lowStockThreshold ? parseInt(lowStockThreshold) : 10,
          },
        },
    };

    // Add recipe if provided
    if (recipeData && Array.isArray(recipeData) && recipeData.length > 0) {
      createData.recipe = {
        create: recipeData.map(item => ({
          ingredientId: item.ingredientId,
          quantityRequired: parseFloat(item.quantityRequired)
        }))
      };
    }

    const product = await prisma.product.create({
      data: createData,
      include: { 
        inventory: true,
        recipe: { include: { ingredient: true } }
      },
    });

    // Emit socket event for new product
    const io = req.app.get('io');
    if (io) {
      io.emit('product_added', product);
    }

    res.status(201).json({
      success: true,
      message: 'Product created successfully.',
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// Update product (Admin only)
const updateProduct = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, description, price, image, category, ingredients, recipeData, isActive } = req.body;

    const updateData = {
        name,
        description,
        price: price ? parseFloat(price) : undefined,
        image,
        category,
        ingredients, // legacy
        isActive,
    };

    // If recipeData is provided, we need to replace the old recipe
    if (recipeData && Array.isArray(recipeData)) {
       // First delete existing recipe items
       await prisma.productRecipe.deleteMany({
         where: { productId: id }
       });
       
       // Then create new ones in the update (using 'create' within 'recipe' relation update is not direct replacement usually without deleteMany first, but managing via nested writes)
       // Prisma update: deleteMany and create logic
       updateData.recipe = {
         create: recipeData.map(item => ({
            ingredientId: item.ingredientId,
            quantityRequired: parseFloat(item.quantityRequired)
         }))
       };
    }

    const product = await prisma.product.update({
      where: { id },
      data: updateData,
      include: { 
        inventory: true,
        recipe: { include: { ingredient: true } }
      },
    });

    // Emit socket event for product update
    const io = req.app.get('io');
    if (io) {
      io.emit('product_updated', product);
    }

    res.json({
      success: true,
      message: 'Product updated successfully.',
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// Delete product (Admin only)
const deleteProduct = async (req, res, next) => {
  try {
    const { id } = req.params;

    await prisma.product.delete({
      where: { id },
    });

    // Emit socket event for product deletion
    const io = req.app.get('io');
    if (io) {
      io.emit('product_deleted', { id });
    }

    res.json({
      success: true,
      message: 'Product deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
};
