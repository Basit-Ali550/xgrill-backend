import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendNotFound } from '../utils/responseHelper.js';
import { emit } from '../utils/socketEmitter.js';
import { SIZE_CONFIG, DIRECT_SALE_CATEGORIES } from '../utils/constants.js';
import { checkProductIngredientsAvailable, calculateProductAvailability, syncAllProductsActiveStatus, syncDealsStatusWithProducts, getProductCostsFromDB } from '../utils/stockHelpers.js';

// Get all products
export const getAllProducts = catchAsync(async (req, res) => {
  const { category, search, active } = req.query;

  // First, sync all products' active status based on ingredients
  await syncAllProductsActiveStatus(prisma);

  const where = {};

  if (category) {
    where.category = category;
  }

  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
      { category: { contains: search, mode: 'insensitive' } },
      { brand: { contains: search, mode: 'insensitive' } },
    ];
  }

  if (active !== undefined) {
    where.isActive = active === 'true';
  }

  if (req.query.includeInventory !== 'true') {
    where.isInventoryOnly = false;
  }

  const products = await prisma.product.findMany({
    where,
    include: {
      variants: { orderBy: { price: 'asc' } },
      recipe: { include: { ingredient: true } },
      inventory: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  // REFACTORED: Use SQL query to calculate costs instead of JS map
  const productIds = products.map(p => p.id);
  const costMap = await getProductCostsFromDB(prisma, productIds);

  const productsWithCost = products.map(p => ({
    ...p,
    calculatedCost: costMap[p.id] || 0,
    availableStock: calculateProductAvailability(p),
    price: p.basePrice
  }));

  return sendSuccess(res, productsWithCost);
});

// Get single product
export const getProduct = catchAsync(async (req, res) => {
  const { id } = req.params;

  const product = await prisma.product.findUnique({
    where: { id },
    include: { 
      variants: { orderBy: { price: 'asc' } },
      recipe: { include: { ingredient: true } }
    },
  });

  if (!product) {
    return sendNotFound(res, 'Product');
  }

  // REFACTORED: Use SQL query for single product cost
  const costMap = await getProductCostsFromDB(prisma, [product.id]);

  return sendSuccess(res, {
    ...product,
    calculatedCost: costMap[product.id] || 0,
    price: product.basePrice
  });
});

// Create product
export const createProduct = catchAsync(async (req, res) => {
  const { 
    name, description, basePrice, price, image, category, brand, unitType,
    ingredients, recipeData, hasSizes, variants, quantity, lowStockThreshold, expiryDate
  } = req.body;

  const categoryHasSizes = hasSizes || (category && SIZE_CONFIG[category]);
  const finalBasePrice = parseFloat(basePrice || price || 0);

  const createData = {
    name, description, basePrice: finalBasePrice, image, category, brand, unitType,
    hasSizes: categoryHasSizes && variants && variants.length > 0,
    ingredients: ingredients || [],
  };

  if (DIRECT_SALE_CATEGORIES.includes(category) || unitType) {
    createData.inventory = {
      create: {
        quantity: quantity ? parseFloat(quantity) : 0,
        lowStockThreshold: lowStockThreshold ? parseFloat(lowStockThreshold) : 10,
        expiryDate: expiryDate ? new Date(expiryDate) : null
      }
    };
  }

  if (variants && Array.isArray(variants) && variants.length > 0) {
    createData.variants = {
      create: variants.map(v => ({
        size: v.size,
        price: parseFloat(v.price),
        isDefault: v.isDefault || false
      }))
    };
  }

  if (recipeData && Array.isArray(recipeData) && recipeData.length > 0) {
    createData.recipe = {
      create: recipeData.map(item => ({
        ingredientId: item.ingredientId,
        quantityRequired: parseFloat(item.quantityRequired),
        unit: item.unit || null
      }))
    };
  }

  let product = await prisma.product.create({
    data: createData,
    include: { variants: true, recipe: { include: { ingredient: true } }, inventory: true },
  });

  // Check if product should be active based on ingredient availability
  const shouldBeActive = checkProductIngredientsAvailable(product);
  if (!shouldBeActive) {
    product = await prisma.product.update({
      where: { id: product.id },
      data: { isActive: false },
      include: { variants: true, recipe: { include: { ingredient: true } }, inventory: true },
    });
  }

  emit(req, 'product_added', { ...product, price: product.basePrice });

  return sendCreated(res, { ...product, price: product.basePrice }, 'Product created successfully.');
});

// Update product
export const updateProduct = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { 
    name, description, basePrice, price, image, category, brand, unitType,
    ingredients, recipeData, isActive, hasSizes, variants, expiryDate
  } = req.body;

  const updateData = {
    name, description,
    basePrice: basePrice ? parseFloat(basePrice) : (price ? parseFloat(price) : undefined),
    image, category, brand, unitType, ingredients, isActive, hasSizes,
  };

  if (DIRECT_SALE_CATEGORIES.includes(category) || unitType) {
    updateData.inventory = {
      upsert: {
        create: { quantity: 0, lowStockThreshold: 10, expiryDate: expiryDate ? new Date(expiryDate) : null },
        update: { expiryDate: expiryDate ? new Date(expiryDate) : undefined }, 
      }
    };
  }

  if (variants && Array.isArray(variants)) {
    await prisma.productVariant.deleteMany({ where: { productId: id } });
    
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

  if (recipeData && Array.isArray(recipeData)) {
    await prisma.productRecipe.deleteMany({ where: { productId: id } });
     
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

  let product = await prisma.product.update({
    where: { id },
    data: updateData,
    include: { variants: true, recipe: { include: { ingredient: true } } },
  });

  // If recipe was changed, re-check if product should be active
  if (recipeData && Array.isArray(recipeData)) {
    const shouldBeActive = checkProductIngredientsAvailable(product);
    if (product.isActive !== shouldBeActive) {
      product = await prisma.product.update({
        where: { id },
        data: { isActive: shouldBeActive },
        include: { variants: true, recipe: { include: { ingredient: true } } },
      });
    }
  }

  emit(req, 'product_updated', { ...product, price: product.basePrice });

  return sendSuccess(res, { ...product, price: product.basePrice }, 'Product updated successfully.');
});

// Delete product
export const deleteProduct = catchAsync(async (req, res) => {
  const { id } = req.params;

  await prisma.product.delete({ where: { id } });

  emit(req, 'product_deleted', { id });

  return sendSuccess(res, null, 'Product deleted successfully.');
});

// Get category sizes
export const getCategorySizes = (req, res) => {
  const { category } = req.params;
  const sizes = SIZE_CONFIG[category] || [];
  
  return sendSuccess(res, { category, sizes, hasSizes: sizes.length > 0 });
};

export { SIZE_CONFIG };
