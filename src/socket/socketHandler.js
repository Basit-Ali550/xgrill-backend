const jwt = require('jsonwebtoken');
const config = require('../config');
const prisma = require('../config/database');

// Generate order number
const generateOrderNumber = () => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `XG-${timestamp}-${random}`;
};

// Helper: Convert recipe quantity to ingredient's storage unit
const convertToStorageUnit = (quantity, recipeUnit, storageUnit) => {
  // If no recipe unit specified, assume same as storage unit
  if (!recipeUnit || recipeUnit === storageUnit) {
    return quantity;
  }
  
  // Weight conversions
  if (recipeUnit === 'g' && storageUnit === 'kg') {
    return quantity / 1000;
  }
  if (recipeUnit === 'kg' && storageUnit === 'g') {
    return quantity * 1000;
  }
  
  // Volume conversions
  if (recipeUnit === 'ml' && storageUnit === 'l') {
    return quantity / 1000;
  }
  if (recipeUnit === 'l' && storageUnit === 'ml') {
    return quantity * 1000;
  }
  
  // No conversion possible, return as-is
  return quantity;
};

const initializeSocket = (io) => {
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

        if (user) {
          socket.user = user;
        }
      }

      next();
    } catch (error) {
      // Allow connection but without user data
      next();
    }
  });

  io.on('connection', (socket) => {
    console.log(`🔌 Client connected: ${socket.id}${socket.user ? ` (${socket.user.name})` : ''}`);

    // Join user-specific room if authenticated
    if (socket.user) {
      socket.join(`user:${socket.user.id}`);

      // Join admin room if admin
      if (socket.user.role === 'ADMIN') {
        socket.join('admins');
        console.log(`👑 Admin joined: ${socket.user.name}`);
      }
    }

    // ============================================
    // REAL-TIME ORDER PLACEMENT
    // ============================================
    socket.on('place_order', async (orderData, callback) => {
      console.log('📦 Received place_order request:', JSON.stringify(orderData, null, 2));
      try {
        if (!socket.user) {
          console.warn('⚠️ place_order failed: Authentication required');
          callback({ success: false, message: 'Authentication required' });
          return;
        }

        console.log(`👤 User authenticated: ${socket.user.email} (${socket.user.id})`);
        const { items } = orderData;

        if (!items || items.length === 0) {
          callback({ success: false, message: 'No items in order' });
          return;
        }

        // Fetch products with their recipes and inventory
        const productIds = items.map((item) => item.productId);
        const products = await prisma.product.findMany({
          where: { id: { in: productIds }, isActive: true },
          include: { 
            inventory: true,
            recipe: {
              include: {
                ingredient: true
              }
            }
          },
        });

        // 1. Validation Phase: Check stock for ALL items before creating order
        let totalAmount = 0;
        const orderItems = [];

        for (const item of items) {
          const product = products.find((p) => p.id === item.productId);
          if (!product) {
            callback({ success: false, message: `Product not found: ${item.productId}` });
            return;
          }

          // Case A: Product has a Recipe (ingredients)
          if (product.recipe && product.recipe.length > 0) {
            for (const recipeItem of product.recipe) {
              // Convert recipe quantity to ingredient's storage unit
              const convertedQty = convertToStorageUnit(
                recipeItem.quantityRequired,
                recipeItem.unit,
                recipeItem.ingredient.unit
              );
              const totalRequired = convertedQty * item.quantity;
              if (recipeItem.ingredient.stock < totalRequired) {
                callback({
                  success: false,
                  message: `Insufficient stock for ingredient: ${recipeItem.ingredient.name}. Available: ${recipeItem.ingredient.stock} ${recipeItem.ingredient.unit}, Required: ${totalRequired.toFixed(2)} ${recipeItem.ingredient.unit}`,
                });
                return;
              }
            }
          } 
          // Case B: Simple Product (direct inventory)
          else {
            if (product.inventory && product.inventory.quantity < item.quantity) {
              callback({
                success: false,
                message: `Insufficient stock for ${product.name}`,
              });
              return;
            }
          }

          totalAmount += product.price * item.quantity;
          orderItems.push({
            productId: product.id,
            productName: product.name,
            quantity: item.quantity,
            price: product.price,
          });
        }

        // 2. Execution Phase: Create Order and Deduct Stock
        const order = await prisma.order.create({
          data: {
            orderNumber: generateOrderNumber(),
            userId: socket.user.id,
            totalAmount,
            status: 'PENDING',
            items: {
              create: orderItems,
            },
          },
          include: {
            items: {
              include: {
                product: { select: { id: true, name: true, image: true } },
              },
            },
            user: { select: { id: true, name: true, email: true } },
          },
        });

        // Deduct Stock
        for (const item of items) {
          const product = products.find((p) => p.id === item.productId);
          
          if (product.recipe && product.recipe.length > 0) {
            // Deduct ingredients with unit conversion
            for (const recipeItem of product.recipe) {
              const convertedQty = convertToStorageUnit(
                recipeItem.quantityRequired,
                recipeItem.unit,
                recipeItem.ingredient.unit
              );
              const totalRequired = convertedQty * item.quantity;
              await prisma.ingredient.update({
                where: { id: recipeItem.ingredientId },
                data: { stock: { decrement: totalRequired } },
              });
              
              // Check for low stock alert for ingredient
              const updatedIngredient = await prisma.ingredient.findUnique({ where: { id: recipeItem.ingredientId } });
              if (updatedIngredient.stock <= updatedIngredient.lowStockThreshold) {
                 io.to('admins').emit('low_stock_ingredient_alert', {
                    ingredientId: updatedIngredient.id,
                    name: updatedIngredient.name,
                    stock: updatedIngredient.stock,
                    unit: updatedIngredient.unit
                 });
              }
            }
          } else {
             // Deduct product inventory (legacy)
             if (product.inventory) {
                await prisma.inventory.update({
                  where: { productId: item.productId },
                  data: { quantity: { decrement: item.quantity } },
                });
             }
          }
        }

        console.log(`📦 New order placed: ${order.orderNumber} by ${socket.user.name}`);

        // Emit to the user who placed the order
        socket.emit('new_order', order);

        // Emit to all admins
        io.to('admins').emit('new_order_received', {
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerName: socket.user.name,
          totalAmount: order.totalAmount,
          itemCount: order.items.length,
        });

        callback({
          success: true,
          message: `Order ${order.orderNumber} placed successfully!`,
          order,
        });
      } catch (error) {
        console.error('Socket place_order error:', error);
        callback({ success: false, message: error.message || 'Failed to place order' });
      }
    });

    // ============================================
    // GET USER'S ORDERS
    // ============================================
    socket.on('get_my_orders', async (data, callback) => {
      try {
        if (!socket.user) {
          callback({ success: false, message: 'Authentication required', orders: [] });
          return;
        }

        const orders = await prisma.order.findMany({
          where: { userId: socket.user.id },
          include: {
            items: {
              include: {
                product: { select: { id: true, name: true, image: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        });

        callback({ success: true, orders });
      } catch (error) {
        console.error('Socket get_my_orders error:', error);
        callback({ success: false, message: error.message, orders: [] });
      }
    });

    // ============================================
    // CANCEL ORDER
    // ============================================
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

        // Only allow cancellation of own orders or by admin
        if (order.userId !== socket.user.id && socket.user.role !== 'ADMIN') {
          callback({ success: false, message: 'Not authorized' });
          return;
        }

        // Only allow cancellation of pending orders
        if (order.status !== 'PENDING') {
          callback({ success: false, message: 'Only pending orders can be cancelled' });
          return;
        }

        // Update order status
        const updatedOrder = await prisma.order.update({
          where: { id: orderId },
          data: { status: 'CANCELLED' },
        });

        // Restore inventory
        for (const item of order.items) {
          const product = await prisma.product.findUnique({
            where: { id: item.productId },
            include: { 
              inventory: true,
              recipe: { include: { ingredient: true } }
            }
          });
          
          if (product) {
            if (product.recipe && product.recipe.length > 0) {
               // Restore ingredients
               for (const recipeItem of product.recipe) {
                 const totalRestored = recipeItem.quantityRequired * item.quantity;
                 await prisma.ingredient.update({
                   where: { id: recipeItem.ingredientId },
                   data: { stock: { increment: totalRestored } }
                 });
               }
            } else if (product.inventory) {
               // Restore legacy inventory
               await prisma.inventory.update({
                  where: { productId: item.productId },
                  data: { quantity: { increment: item.quantity } },
               });
            }
          }
        }

        console.log(`❌ Order cancelled: ${order.orderNumber}`);

        // Emit to user
        io.to(`user:${order.userId}`).emit('my_order_updated', {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: 'CANCELLED',
        });

        // Emit to admins
        io.to('admins').emit('order_status_update', {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: 'CANCELLED',
        });

        callback({ success: true, order: updatedOrder });
      } catch (error) {
        console.error('Socket cancel_order error:', error);
        callback({ success: false, message: error.message });
      }
    });

    // ============================================
    // UPDATE ORDER STATUS (ADMIN ONLY)
    // ============================================
    socket.on('update_order_status', async ({ orderId, status }, callback) => {
      try {
        if (!socket.user || socket.user.role !== 'ADMIN') {
          callback({ success: false, message: 'Admin access required' });
          return;
        }

        const order = await prisma.order.update({
          where: { id: orderId },
          data: { status },
          include: {
            user: { select: { id: true, name: true } },
          },
        });

        console.log(`📦 Order ${order.orderNumber} status updated to ${status}`);

        // Emit to all clients
        io.emit('order_status_update', {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          userId: order.userId,
        });

        // Emit to specific user
        io.to(`user:${order.userId}`).emit('my_order_updated', {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
        });

        callback({ success: true, order });
      } catch (error) {
        console.error('Socket update_order_status error:', error);
        callback({ success: false, message: error.message });
      }
    });

    // ============================================
    // INVENTORY MANAGEMENT
    // ============================================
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

        // Emit to all clients
        io.emit('inventory_update', {
          productId: inventory.productId,
          quantity: inventory.quantity,
        });

        // Check for low stock
        if (inventory.quantity <= inventory.lowStockThreshold) {
          io.to('admins').emit('low_stock_alert', {
            productId: inventory.productId,
            productName: inventory.product.name,
            quantity: inventory.quantity,
            threshold: inventory.lowStockThreshold,
          });
        }

        callback({ success: true, inventory });
      } catch (error) {
        console.error('Socket update_inventory error:', error);
        callback({ success: false, message: error.message });
      }
    });

    // Request current inventory status
    socket.on('get_inventory_status', async (callback) => {
      try {
        const inventory = await prisma.inventory.findMany({
          include: {
            product: {
              select: { id: true, name: true, category: true, price: true, image: true, isActive: true },
            },
          },
        });

        callback({ success: true, inventory });
      } catch (error) {
        console.error('Socket get_inventory_status error:', error);
        callback({ success: false, message: error.message });
      }
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      console.log(`❌ Client disconnected: ${socket.id}`);
    });
  });

  return io;
};

module.exports = { initializeSocket };
