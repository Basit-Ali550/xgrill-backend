import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendNotFound } from '../utils/responseHelper.js';
import { emit } from '../utils/socketEmitter.js';
import { checkLowStockAlert } from '../utils/stockHelpers.js';

// Get all inventory
export const getAllInventory = catchAsync(async (req, res) => {
  const inventory = await prisma.inventory.findMany({
    include: {
      product: {
        select: {
          id: true, name: true, category: true, brand: true, unitType: true,
          basePrice: true, purchasePrice: true, image: true, isActive: true, isServiceSupply: true, createdAt: true,
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  return sendSuccess(res, inventory);
});

// Create inventory item
export const createInventoryItem = catchAsync(async (req, res) => {
  const { name, category, brand, unitType, size, basePrice, purchasePrice, quantity, lowStockThreshold, expiryDate, image, isActive = true, isServiceSupply = false } = req.body;
  const product = await prisma.$transaction(async (prisma) => {
    const newProduct = await prisma.product.create({
      data: {
        name, category, brand, unitType,
        image, // Add image
        basePrice: isServiceSupply ? 0 : (parseFloat(basePrice) || 0),
        purchasePrice: purchasePrice ? parseFloat(purchasePrice) : 0,
        isActive,
        isInventoryOnly: true,
        isServiceSupply: Boolean(isServiceSupply),
        inventory: {
          create: {
            quantity: quantity ? parseFloat(quantity) : 0,
            lowStockThreshold: lowStockThreshold ? parseFloat(lowStockThreshold) : 10,
            expiryDate: expiryDate ? new Date(expiryDate) : null,
          },
        },
        ...(size && {
          variants: { create: { size, price: parseFloat(basePrice) || 0, isDefault: true } },
        }),
      },
      include: { inventory: true, variants: true },
    });

    // Log Initial Investment
    if (quantity && parseFloat(quantity) > 0) {
      await prisma.inventoryLog.create({
        data: {
          type: 'PRODUCT',
          itemId: newProduct.id,
          change: parseFloat(quantity),
          reason: 'Initial Stock',
          costPerUnit: newProduct.purchasePrice || 0,
          totalValue: parseFloat(quantity) * (newProduct.purchasePrice || 0),
        }
      });
    }

    return newProduct;
  });

  emit(req, 'inventory_added', product);

  return sendCreated(res, product, 'Inventory item created successfully.');
});

// Get low stock items
export const getLowStock = catchAsync(async (req, res) => {
  const lowStockItems = await prisma.$queryRaw`
    SELECT i.*, p.name, p.category, p."basePrice" as price, p.image
    FROM inventory i
    JOIN products p ON i."productId" = p.id
    WHERE i.quantity <= i."lowStockThreshold"
  `;

  return sendSuccess(res, lowStockItems);
});

// Update inventory
export const updateInventory = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { quantity, lowStockThreshold } = req.body;

  const inventory = await prisma.inventory.update({
    where: { id },
    data: {
      quantity: quantity !== undefined ? parseInt(quantity) : undefined,
      lowStockThreshold: lowStockThreshold !== undefined ? parseInt(lowStockThreshold) : undefined,
    },
    include: { product: true },
  });

  const io = req.app.get('io');
  if (io) {
    io.emit('inventory_update', inventory);
    checkLowStockAlert(inventory, io);
  }

  return sendSuccess(res, inventory, 'Inventory updated successfully.');
});

// Adjust inventory
export const adjustInventory = catchAsync(async (req, res) => {
  const { productId } = req.params;
  const { adjustment, reason, newPrice } = req.body;

  const result = await prisma.$transaction(async (prisma) => {
    // 1. Update Inventory Adjustment
    const updatedInventory = await prisma.inventory.update({
      where: { productId },
      data: { 
        quantity: { increment: parseInt(adjustment) },
        lastAdjustmentReason: reason || 'Manual adjustment',
        lastAdjustmentDate: new Date()
      },
      include: { product: true },
    });
    if (newPrice !== undefined && newPrice !== null) {
      const updatedProduct = await prisma.product.update({
        where: { id: productId },
        data: { purchasePrice: parseFloat(newPrice) },
      });
      updatedInventory.product = updatedProduct;
    }

    // Create Log
    await prisma.inventoryLog.create({
      data: {
        type: 'PRODUCT',
        itemId: productId,
        change: parseFloat(adjustment),
        reason: reason || 'Manual adjustment',
        costPerUnit: updatedInventory.product.purchasePrice || 0,
        totalValue: parseFloat(adjustment) * (updatedInventory.product.purchasePrice || 0),
      }
    });

    return updatedInventory;
  });

  const io = req.app.get('io');
  if (io) {
    io.emit('inventory_update', result);
    checkLowStockAlert(result, io);
  }

  return sendSuccess(res, result, `Inventory adjusted by ${adjustment}.`);
});

// Delete inventory item
export const deleteInventoryItem = catchAsync(async (req, res) => {
  const { id } = req.params;

  const inventory = await prisma.inventory.findUnique({
    where: { id },
    include: { product: true },
  });

  if (!inventory) return sendNotFound(res, 'Inventory item');

  await prisma.product.delete({ where: { id: inventory.productId } });

  emit(req, 'inventory_deleted', { id, productId: inventory.productId });

  return sendSuccess(res, null, 'Inventory item deleted successfully.');
});

// Get Inventory Logs
export const getInventoryLogs = catchAsync(async (req, res) => {
  const { type, reason, startDate, endDate } = req.query;

  const where = {};

  if (type) where.type = type;
  if (reason) where.reason = { contains: reason, mode: 'insensitive' };
  if (req.query.isLoss === 'true') where.totalValue = { lt: 0 };
  
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  const logs = await prisma.inventoryLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
     // Include product/ingredient details if possible? 
     // Log contains itemId but relation is not defined in Schema for 'itemId'. 
     // We might need to fetch item names separately or just show ID/Type for now if Schema not linked.
     // Schema check: InventoryLog has NO relations.
     // So we will just return logs. Frontend can try to match or we deal with names later.
     // Actually, for better UX, we might want to fetch item names.
  });

  // Enrich logs with item names?
  // Doing it efficiently:
  const productIds = logs.filter(l => l.type === 'PRODUCT').map(l => l.itemId);
  const ingredientIds = logs.filter(l => l.type === 'INGREDIENT').map(l => l.itemId);

  const products = await prisma.product.findMany({ 
    where: { id: { in: productIds } }, 
    select: { id: true, name: true } 
  });
  const ingredients = await prisma.ingredient.findMany({ 
    where: { id: { in: ingredientIds } }, 
    select: { id: true, name: true } 
  });

  const productMap = products.reduce((acc, p) => ({ ...acc, [p.id]: p.name }), {});
  const ingredientMap = ingredients.reduce((acc, i) => ({ ...acc, [i.id]: i.name }), {});

  const enrichedLogs = logs.map(log => ({
    ...log,
    itemName: log.type === 'PRODUCT' ? (productMap[log.itemId] || 'Unknown Product') : (ingredientMap[log.itemId] || 'Unknown Ingredient')
  }));

  return sendSuccess(res, enrichedLogs);
});
