import prisma from '../config/database.js';
import { Prisma } from '@prisma/client';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendNotFound } from '../utils/responseHelper.js';
import { emit } from '../utils/socketEmitter.js';
import { checkLowStockAlert } from '../utils/stockHelpers.js';
import { logActivity } from '../utils/auditLogger.js';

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

  await logActivity(req, {
    action: 'CREATE',
    entity: 'INVENTORY',
    entityId: product.id,
    entityName: name,
    details: { quantity: parseFloat(quantity || 0), purchasePrice: parseFloat(purchasePrice || 0), category, isServiceSupply: Boolean(isServiceSupply) },
  });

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

// Get single inventory item
export const getInventoryById = catchAsync(async (req, res) => {
  const { id } = req.params;
  const inventory = await prisma.inventory.findUnique({
    where: { id },
    include: { 
      product: {
        include: { variants: true }
      }
    },
  });

  if (!inventory) return sendNotFound(res, 'Inventory item');
  
  return sendSuccess(res, inventory);
});

// Update inventory
export const updateInventory = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { 
    name, category, brand, unitType, size, basePrice, purchasePrice, 
    quantity, lowStockThreshold, expiryDate, image, isActive, isServiceSupply 
  } = req.body;

  const inventory = await prisma.inventory.findUnique({ where: { id } });
  if (!inventory) return sendNotFound(res, 'Inventory item');

  const updatedInventory = await prisma.$transaction(async (prisma) => {
    // 1. Update Product
    await prisma.product.update({
      where: { id: inventory.productId },
      data: {
        name, 
        category, 
        brand, 
        unitType,
        image,
        basePrice: isServiceSupply ? 0 : (parseFloat(basePrice) || 0),
        purchasePrice: purchasePrice ? parseFloat(purchasePrice) : 0,
        isActive: isActive !== undefined ? isActive : undefined,
        isServiceSupply: isServiceSupply !== undefined ? Boolean(isServiceSupply) : undefined,
      }
    });

    // 2. Update Inventory
    return await prisma.inventory.update({
      where: { id },
      data: {
        quantity: quantity !== undefined ? parseFloat(quantity) : undefined,
        lowStockThreshold: lowStockThreshold !== undefined ? parseFloat(lowStockThreshold) : undefined,
        expiryDate: expiryDate ? new Date(expiryDate) : null,
      },
      include: { product: true },
    });
  });

  const io = req.app.get('io');
  if (io) {
    io.emit('inventory_update', updatedInventory);
    checkLowStockAlert(updatedInventory, io);
  }

  await logActivity(req, {
    action: 'UPDATE',
    entity: 'INVENTORY',
    entityId: id,
    entityName: updatedInventory.product?.name || name || 'Unknown',
    details: {
      before: { quantity: inventory.quantity },
      after: { quantity: updatedInventory.quantity, name, category, brand },
    },
  });

  return sendSuccess(res, updatedInventory, 'Inventory updated successfully.');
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

  await logActivity(req, {
    action: 'ADJUST',
    entity: 'INVENTORY',
    entityId: productId,
    entityName: result.product?.name || 'Unknown',
    details: { adjustment: parseInt(adjustment), reason: reason || 'Manual adjustment', newQuantity: result.quantity },
  });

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

  await logActivity(req, {
    action: 'DELETE',
    entity: 'INVENTORY',
    entityId: id,
    entityName: inventory.product?.name || 'Unknown',
    details: { deleted: { name: inventory.product?.name, quantity: inventory.quantity } },
  });

  emit(req, 'inventory_deleted', { id, productId: inventory.productId });

  return sendSuccess(res, null, 'Inventory item deleted successfully.');
});

// Get Inventory Logs
export const getInventoryLogs = catchAsync(async (req, res) => {
  const { type, reason, startDate, endDate } = req.query;

  const conditions = [];

  if (type) {
    conditions.push(Prisma.sql`l."type" = ${type}`);
  }
  if (reason) {
    conditions.push(Prisma.sql`l."reason" ILIKE ${'%' + reason + '%'}`);
  }
  if (req.query.isLoss === 'true') {
    conditions.push(Prisma.sql`l."totalValue" < 0`);
  }

  if (startDate) {
    const start = new Date(startDate);
    conditions.push(Prisma.sql`l."createdAt" >= ${start}`);
  }
  if (endDate) {
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);
    conditions.push(Prisma.sql`l."createdAt" <= ${end}`);
  }

  const whereClause = conditions.length > 0
    ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
    : Prisma.sql``;

  const logs = await prisma.$queryRaw`
    SELECT 
      l.*,
      COALESCE(p.name, i.name) as "itemName",
      COALESCE(p."unitType", i.unit) as "unit"
    FROM "inventory_logs" l
    LEFT JOIN "products" p ON l."itemId" = p.id AND l."type" = 'PRODUCT'
    LEFT JOIN "ingredients" i ON l."itemId" = i.id AND l."type" = 'INGREDIENT'
    ${whereClause}
    ORDER BY l."createdAt" DESC
  `;

  return sendSuccess(res, logs);
});
