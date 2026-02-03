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
  const { name, category, brand, unitType, size, basePrice, purchasePrice, quantity, lowStockThreshold, expiryDate, isActive = true, isServiceSupply = false } = req.body;
  const product = await prisma.product.create({
    data: {
      name, category, brand, unitType,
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
