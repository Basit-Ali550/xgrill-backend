import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendError, sendNotFound, sendForbidden } from '../utils/responseHelper.js';
import { emit } from '../utils/socketEmitter.js';
import { ORDER_STATUSES } from '../utils/constants.js';
import { generateOrderNumber, checkLowStockAlert, convertToStorageUnit } from '../utils/stockHelpers.js';

// Get all orders (Admin)
export const getAllOrders = catchAsync(async (req, res) => {
  const { status, userId } = req.query;

  const where = {};
  if (status) where.status = status;
  if (userId) where.userId = userId;

  const orders = await prisma.order.findMany({
    where,
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
      items: { include: { product: { select: { id: true, name: true, image: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });

  return sendSuccess(res, orders);
});

// Get user's orders
export const getMyOrders = catchAsync(async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { userId: req.user.id },
    include: {
      items: { include: { product: { select: { id: true, name: true, image: true, price: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });

  return sendSuccess(res, orders);
});

// Get single order
export const getOrder = catchAsync(async (req, res) => {
  const { id } = req.params;

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
      items: { include: { product: true } },
    },
  });

  if (!order) return sendNotFound(res, 'Order');

  if (req.user.role !== 'ADMIN' && order.userId !== req.user.id) {
    return sendForbidden(res);
  }

  return sendSuccess(res, order);
});

// Place order
export const placeOrder = catchAsync(async (req, res) => {
  const { items, notes } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return sendError(res, 'Order must contain at least one item.');
  }

  const productIds = items.map((item) => item.productId);
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, isActive: true },
    include: { inventory: true, recipe: { include: { ingredient: true } } },
  });

  const orderItems = [];
  let totalAmount = 0;

  for (const item of items) {
    const product = products.find((p) => p.id === item.productId);

    if (!product) return sendError(res, `Product not found: ${item.productId}`);

    if (product.inventory) {
      if (product.inventory.quantity < item.quantity) {
        return sendError(res, `Insufficient stock for ${product.name}`);
      }
    } else if (product.recipe && product.recipe.length > 0) {
      for (const recipeItem of product.recipe) {
        const convertedQty = convertToStorageUnit(recipeItem.quantityRequired, recipeItem.unit, recipeItem.ingredient.unit);
        const requiredQty = convertedQty * item.quantity;
        if (recipeItem.ingredient.stock < requiredQty) {
          return sendError(res, `Insufficient ingredient: ${recipeItem.ingredient.name} for ${product.name}`);
        }
      }
    }

    orderItems.push({ productId: product.id, quantity: item.quantity, price: product.price });
    totalAmount += product.price * item.quantity;
  }

  const order = await prisma.$transaction(async (tx) => {
    const newOrder = await tx.order.create({
      data: {
        orderNumber: generateOrderNumber(),
        userId: req.user.id,
        totalAmount,
        notes,
        items: { create: orderItems },
      },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        items: { include: { product: { select: { id: true, name: true, image: true } } } },
      },
    });

    for (const item of orderItems) {
      const product = products.find(p => p.id === item.productId);
      
      if (product.inventory) {
        await tx.inventory.update({
          where: { productId: item.productId },
          data: { quantity: { decrement: item.quantity } },
        });
      } else if (product.recipe && product.recipe.length > 0) {
        for (const recipeItem of product.recipe) {
          const convertedQty = convertToStorageUnit(recipeItem.quantityRequired, recipeItem.unit, recipeItem.ingredient.unit);
          await tx.ingredient.update({
            where: { id: recipeItem.ingredientId },
            data: { stock: { decrement: convertedQty * item.quantity } }
          });
        }
      }
    }

    return newOrder;
  });

  const io = req.app.get('io');
  if (io) {
    io.emit('new_order', order);

    for (const item of orderItems) {
      const inventory = await prisma.inventory.findUnique({
        where: { productId: item.productId },
        include: { product: true },
      });

      if (inventory) {
        checkLowStockAlert(inventory, io);
        io.emit('inventory_update', inventory);
      }
    }
  }

  return sendCreated(res, order, 'Order placed successfully.');
});

// Update order status
export const updateOrderStatus = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!ORDER_STATUSES.includes(status)) {
    return sendError(res, 'Invalid status.');
  }

  const order = await prisma.order.update({
    where: { id },
    data: { status },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
      items: { include: { product: { select: { id: true, name: true, image: true } } } },
    },
  });

  emit(req, 'order_status_update', {
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    userId: order.userId,
  });

  return sendSuccess(res, order, 'Order status updated.');
});

// Cancel order
export const cancelOrder = catchAsync(async (req, res) => {
  const { id } = req.params;

  const order = await prisma.order.findUnique({
    where: { id },
    include: { 
      items: { include: { product: { include: { inventory: true, recipe: { include: { ingredient: true } } } } } } 
    },
  });

  if (!order) return sendNotFound(res, 'Order');

  if (req.user.role !== 'ADMIN' && order.userId !== req.user.id) {
    return sendForbidden(res);
  }

  if (req.user.role !== 'ADMIN' && order.status !== 'PENDING') {
    return sendError(res, 'Can only cancel pending orders.');
  }

  const cancelledOrder = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: { items: { include: { product: true } } },
    });

    for (const item of order.items) {
      if (item.product.inventory) {
        await tx.inventory.update({
          where: { productId: item.productId },
          data: { quantity: { increment: item.quantity } },
        });
      } else if (item.product.recipe && item.product.recipe.length > 0) {
        for (const recipeItem of item.product.recipe) {
          const convertedQty = convertToStorageUnit(recipeItem.quantityRequired, recipeItem.unit, recipeItem.ingredient.unit);
          await tx.ingredient.update({
            where: { id: recipeItem.ingredientId },
            data: { stock: { increment: convertedQty * item.quantity } }
          });
        }
      }
    }

    return updated;
  });

  const io = req.app.get('io');
  if (io) {
    emit(req, 'order_status_update', {
      orderId: cancelledOrder.id,
      orderNumber: cancelledOrder.orderNumber,
      status: 'CANCELLED',
      userId: cancelledOrder.userId,
    });

    for (const item of cancelledOrder.items) {
      const inventory = await prisma.inventory.findUnique({
        where: { productId: item.productId },
        include: { product: true },
      });
      if (inventory) io.emit('inventory_update', inventory);
    }
  }

  return sendSuccess(res, cancelledOrder, 'Order cancelled successfully.');
});
