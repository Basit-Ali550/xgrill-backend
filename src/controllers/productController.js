const prisma = require('../config/database');

// Size configurations by category
const SIZE_CONFIG = {
  Pizza: ['Small', 'Medium', 'Large', 'Extra Large'],
  Pasta: ['Regular', 'Large'],
  Burgers: ['Single', 'Double'],
  Drinks: ['Small', 'Medium', 'Large'],
};

// Helper to calculate product cost based on recipe
const calculateProductCost = (product) => {
  if (!product.recipe || product.recipe.length === 0) return 0;
  return product.recipe.reduce((total, item) => {
    return total + (item.quantityRequired * item.ingredient.costPerUnit);
  }, 0);
};

// Get all products (with variants and recipe cost)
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

    // By default, exclude inventory-only items from products list
    where.isInventoryOnly = false;

    const products = await prisma.product.findMany({
      where,
      include: {
        variants: {
          orderBy: { price: 'asc' }
        },
        recipe: {
          include: { ingredient: true }
        }
      },
      orderBy: { createdAt: 'desc' },
    });
    
    // Add calculated cost to response
    const productsWithCost = products.map(p => ({
      ...p,
      calculatedCost: calculateProductCost(p),
      // For backward compatibility, use basePrice as price
      price: p.basePrice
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
        variants: {
          orderBy: { price: 'asc' }
        },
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
        calculatedCost: calculateProductCost(product),
        price: product.basePrice
      },
    });
  } catch (error) {
    next(error);
  }
};

// Create product (Admin only)
const createProduct = async (req, res, next) => {
  try {
    const { 
      name, 
      description, 
      basePrice,
      price, // Backward compatibility
      image, 
      category, 
      brand,       // New field
      unitType,    // New field
      ingredients, 
      recipeData, 
      hasSizes,
      variants, // Array of { size, price, isDefault }
      quantity, // Opening stock
      lowStockThreshold,
      expiryDate
    } = req.body;

    // Determine if this category supports sizes
    const categoryHasSizes = hasSizes || (category && SIZE_CONFIG[category]);
    const finalBasePrice = parseFloat(basePrice || price || 0);

    // Build the create query
    const createData = {
      name,
      description,
      basePrice: finalBasePrice,
      image,
      category,
      brand,
      unitType,
      hasSizes: categoryHasSizes && variants && variants.length > 0,
      ingredients: ingredients || [],
    };

    // Helper: Direct sale categories
    const directCategories = ['Drink', 'Drinks', 'Water', 'Snack', 'Dessert', 'Beverage', 'Packed'];
    
    // If it's a direct sale item OR has a specific unit type (implying individual item), create inventory
    if (directCategories.includes(category) || unitType) {
      createData.inventory = {
        create: {
          quantity: quantity ? parseFloat(quantity) : 0,
          lowStockThreshold: lowStockThreshold ? parseFloat(lowStockThreshold) : 10,
          expiryDate: expiryDate ? new Date(expiryDate) : null
        }
      };
    }

    // Add variants if provided
    if (variants && Array.isArray(variants) && variants.length > 0) {
      createData.variants = {
        create: variants.map(v => ({
          size: v.size,
          price: parseFloat(v.price),
          isDefault: v.isDefault || false
        }))
      };
    }

    // Add recipe if provided
    if (recipeData && Array.isArray(recipeData) && recipeData.length > 0) {
      createData.recipe = {
        create: recipeData.map(item => ({
          ingredientId: item.ingredientId,
          quantityRequired: parseFloat(item.quantityRequired),
          unit: item.unit || null
        }))
      };
    }

    const product = await prisma.product.create({
      data: createData,
      include: { 
        variants: true,
        recipe: { include: { ingredient: true } },
        inventory: true
      },
    });

    // Emit socket event for new product
    const io = req.app.get('io');
    if (io) {
      io.emit('product_added', { ...product, price: product.basePrice });
    }

    res.status(201).json({
      success: true,
      message: 'Product created successfully.',
      data: { ...product, price: product.basePrice },
    });
  } catch (error) {
    next(error);
  }
};

// Update product (Admin only)
const updateProduct = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { 
      name, 
      description, 
      basePrice,
      price, 
      image, 
      category, 
      brand,
      unitType,
      ingredients, 
      recipeData, 
      isActive,
      hasSizes,
      variants,
      expiryDate // Can update expiry date
    } = req.body;

    const updateData = {
      name,
      description,
      basePrice: basePrice ? parseFloat(basePrice) : (price ? parseFloat(price) : undefined),
      image,
      category,
      brand,
      unitType,
      ingredients,
      isActive,
      hasSizes,
    };

    // Using simplified check for direct categories same as creation
    const directCategories = ['Drink', 'Drinks', 'Water', 'Snack', 'Dessert', 'Beverage', 'Packed'];

    if (directCategories.includes(category) || unitType) {
      updateData.inventory = {
        upsert: {
          create: { 
            quantity: 0, 
            lowStockThreshold: 10,
            expiryDate: expiryDate ? new Date(expiryDate) : null
          },
          update: {
            expiryDate: expiryDate ? new Date(expiryDate) : undefined
          }, 
        }
      };
    }

    // If variants is provided, replace old variants
    if (variants && Array.isArray(variants)) {
      // First delete existing variants
      await prisma.productVariant.deleteMany({
        where: { productId: id }
      });
      
      // Create new variants if any
      if (variants.length > 0) {
        updateData.variants = {
          create: variants.map(v => ({
            size: v.size,
            price: parseFloat(v.price),
            isDefault: v.isDefault || false
          }))
        };
        updateData.hasSizes = true;
      } else {
        updateData.hasSizes = false;
      }
    }

    // If recipeData is provided, replace the old recipe
    if (recipeData && Array.isArray(recipeData)) {
      await prisma.productRecipe.deleteMany({
        where: { productId: id }
      });
       
      if (recipeData.length > 0) {
        updateData.recipe = {
          create: recipeData.map(item => ({
            ingredientId: item.ingredientId,
            quantityRequired: parseFloat(item.quantityRequired),
            unit: item.unit || null
          }))
        };
      }
    }

    const product = await prisma.product.update({
      where: { id },
      data: updateData,
      include: { 
        variants: true,
        recipe: { include: { ingredient: true } }
      },
    });

    // Emit socket event for product update
    const io = req.app.get('io');
    if (io) {
      io.emit('product_updated', { ...product, price: product.basePrice });
    }

    res.json({
      success: true,
      message: 'Product updated successfully.',
      data: { ...product, price: product.basePrice },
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

// Get available sizes for a category
const getCategorySizes = (req, res) => {
  const { category } = req.params;
  const sizes = SIZE_CONFIG[category] || [];
  
  res.json({
    success: true,
    data: {
      category,
      sizes,
      hasSizes: sizes.length > 0
    }
  });
};

module.exports = {
  getAllProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  getCategorySizes,
  SIZE_CONFIG,
};
