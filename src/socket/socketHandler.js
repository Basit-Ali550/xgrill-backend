import jwt from 'jsonwebtoken';
import config from '../config/index.js';
import prisma from '../config/database.js';
import { generateOrderNumber, convertToStorageUnit, checkLowStockAlert, checkIngredientLowStock } from '../utils/stockHelpers.js';

export const initializeSocket = (io) => {
  // Authentication middleware for socket connections
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token;

      if (token) {
        const decoded = jwt.verify(token, config.jwt.secret);
        const user = await prisma.user.findUnique({
          where: { id: decoded.userId },
          select: { id: true, email: true, name: true, role: true },
        });

        if (user) socket.user = user;
      }

      next();
    } catch (error) {
      next();
    }
  });

  io.on('connection', (socket) => {
    console.log(`🔌 Client connected: ${socket.id}${socket.user ? ` (${socket.user.name})` : ''}`);

    if (socket.user) {
      socket.join(`user:${socket.user.id}`);

      if (socket.user.role === 'ADMIN') {
        socket.join('admins');
        console.log(`👑 Admin joined: ${socket.user.name}`);
      }

      if (socket.user.role === 'WAITER') {
        socket.join('waiters');
        console.log(`🍽️ Waiter joined: ${socket.user.name}`);
      }
    }

    // Place order
    socket.on('place_order', async (orderData, callback) => {
      try {
        if (!socket.user) {
          callback({ success: false, message: 'Authentication required' });
          return;
        }

        const { items } = orderData;

        if (!items || items.length === 0) {
          callback({ success: false, message: 'No items in order' });
          return;
        }

        const productIds = items.map((item) => item.productId);
        const products = await prisma.product.findMany({
          where: { id: { in: productIds }, isActive: true },
          include: { inventory: true, recipe: { include: { ingredient: true } } },
        });

        let totalAmount = 0;
        const orderItems = [];

        for (const item of items) {
          const product = products.find((p) => p.id === item.productId);
          if (!product) {
            callback({ success: false, message: `Product not found: ${item.productId}` });
            return;
          }

          if (product.recipe && product.recipe.length > 0) {
            for (const recipeItem of product.recipe) {
              const convertedQty = convertToStorageUnit(recipeItem.quantityRequired, recipeItem.unit, recipeItem.ingredient.unit);
              const totalRequired = convertedQty * item.quantity;
              if (recipeItem.ingredient.stock < totalRequired) {
                callback({ success: false, message: `Insufficient stock for ingredient: ${recipeItem.ingredient.name}` });
                return;
              }
            }
          } else if (product.inventory && product.inventory.quantity < item.quantity) {
            callback({ success: false, message: `Insufficient stock for ${product.name}` });
            return;
          }

          totalAmount += product.basePrice * item.quantity;
          orderItems.push({ productId: product.id, productName: product.name, quantity: item.quantity, price: product.basePrice });
        }

        const order = await prisma.order.create({
          data: {
            orderNumber: await generateOrderNumber(prisma, 'XG'),
            userId: socket.user.id,
            totalAmount,
            status: 'PENDING',
            items: { create: orderItems },
          },
          include: {
            items: { include: { product: { select: { id: true, name: true, image: true } } } },
            user: { select: { id: true, name: true, email: true } },
          },
        });

        for (const item of items) {
          const product = products.find((p) => p.id === item.productId);
          
          if (product.recipe && product.recipe.length > 0) {
            for (const recipeItem of product.recipe) {
              const convertedQty = convertToStorageUnit(recipeItem.quantityRequired, recipeItem.unit, recipeItem.ingredient.unit);
              await prisma.ingredient.update({
                where: { id: recipeItem.ingredientId },
                data: { stock: { decrement: convertedQty * item.quantity } },
              });
              
              const updatedIngredient = await prisma.ingredient.findUnique({ where: { id: recipeItem.ingredientId } });
              checkIngredientLowStock(updatedIngredient, io);
            }
          } else if (product.inventory) {
            await prisma.inventory.update({
              where: { productId: item.productId },
              data: { quantity: { decrement: item.quantity } },
            });
          }
        }

        socket.emit('new_order', order);
        io.to('admins').emit('new_order_received', {
          orderId: order.id, orderNumber: order.orderNumber,
          customerName: socket.user.name, totalAmount: order.totalAmount, itemCount: order.items.length,
        });

        callback({ success: true, message: `Order ${order.orderNumber} placed successfully!`, order });
      } catch (error) {
        console.error('Socket place_order error:', error);
        callback({ success: false, message: error.message || 'Failed to place order' });
      }
    });

    // Get user's orders
    socket.on('get_my_orders', async (data, callback) => {
      try {
        if (!socket.user) {
          callback({ success: false, message: 'Authentication required', orders: [] });
          return;
        }

        const orders = await prisma.order.findMany({
          where: { userId: socket.user.id },
          include: { items: { include: { product: { select: { id: true, name: true, image: true } } } } },
          orderBy: { createdAt: 'desc' },
        });

        callback({ success: true, orders });
      } catch (error) {
        console.error('Socket get_my_orders error:', error);
        callback({ success: false, message: error.message, orders: [] });
      }
    });

    // Cancel order
    socket.on('cancel_order', async ({ orderId }, callback) => {
      try {
        if (!socket.user) {
          callback({ success: false, message: 'Authentication required' });
          return;
        }

        const order = await prisma.order.findUnique({
          where: { id: orderId },
          include: { items: true },
        });

        if (!order) {
          callback({ success: false, message: 'Order not found' });
          return;
        }

        if (order.userId !== socket.user.id && socket.user.role !== 'ADMIN') {
          callback({ success: false, message: 'Not authorized' });
          return;
        }

        if (order.status !== 'PENDING') {
          callback({ success: false, message: 'Only pending orders can be cancelled' });
          return;
        }

        const updatedOrder = await prisma.order.update({
          where: { id: orderId },
          data: { status: 'CANCELLED' },
        });

        for (const item of order.items) {
          const product = await prisma.product.findUnique({
            where: { id: item.productId },
            include: { inventory: true, recipe: { include: { ingredient: true } } }
          });
          
          if (product) {
            if (product.recipe && product.recipe.length > 0) {
              for (const recipeItem of product.recipe) {
                const convertedQty = convertToStorageUnit(recipeItem.quantityRequired, recipeItem.unit, recipeItem.ingredient.unit);
                await prisma.ingredient.update({
                  where: { id: recipeItem.ingredientId },
                  data: { stock: { increment: convertedQty * item.quantity } }
                });
              }
            } else if (product.inventory) {
              await prisma.inventory.update({
                where: { productId: item.productId },
                data: { quantity: { increment: item.quantity } },
              });
            }
          }
        }

        io.to(`user:${order.userId}`).emit('my_order_updated', { orderId: order.id, orderNumber: order.orderNumber, status: 'CANCELLED' });
        io.to('admins').emit('order_status_update', { orderId: order.id, orderNumber: order.orderNumber, status: 'CANCELLED' });

        callback({ success: true, order: updatedOrder });
      } catch (error) {
        console.error('Socket cancel_order error:', error);
        callback({ success: false, message: error.message });
      }
    });

    // Update order status
    socket.on('update_order_status', async ({ orderId, status }, callback) => {
      try {
        if (!socket.user || socket.user.role !== 'ADMIN') {
          callback({ success: false, message: 'Admin access required' });
          return;
        }

        const order = await prisma.order.update({
          where: { id: orderId },
          data: { status },
          include: { user: { select: { id: true, name: true } } },
        });

        io.emit('order_status_update', { orderId: order.id, orderNumber: order.orderNumber, status: order.status, userId: order.userId });
        io.to(`user:${order.userId}`).emit('my_order_updated', { orderId: order.id, orderNumber: order.orderNumber, status: order.status });

        callback({ success: true, order });
      } catch (error) {
        console.error('Socket update_order_status error:', error);
        callback({ success: false, message: error.message });
      }
    });

    // Update inventory
    socket.on('update_inventory', async ({ productId, quantity }, callback) => {
      try {
        if (!socket.user || socket.user.role !== 'ADMIN') {
          callback({ success: false, message: 'Admin access required' });
          return;
        }

        const inventory = await prisma.inventory.update({
          where: { productId },
          data: { quantity: parseInt(quantity) },
          include: { product: true },
        });

        io.emit('inventory_update', { productId: inventory.productId, quantity: inventory.quantity });
        checkLowStockAlert(inventory, io);

        callback({ success: true, inventory });
      } catch (error) {
        console.error('Socket update_inventory error:', error);
        callback({ success: false, message: error.message });
      }
    });

    // Get inventory status
    socket.on('get_inventory_status', async (callback) => {
      try {
        const inventory = await prisma.inventory.findMany({
          include: { product: { select: { id: true, name: true, category: true, basePrice: true, image: true, isActive: true } } },
        });

        callback({ success: true, inventory });
      } catch (error) {
        console.error('Socket get_inventory_status error:', error);
        callback({ success: false, message: error.message });
      }
    });

    socket.on('disconnect', () => {
      console.log(`❌ Client disconnected: ${socket.id}`);
    });
  });

  return io;
};
