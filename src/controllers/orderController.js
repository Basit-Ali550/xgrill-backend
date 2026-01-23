const prisma = require('../config/database');

// Generate order number
const generateOrderNumber = () => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `ORD-${timestamp}-${random}`;
};

// Get all orders (Admin)
const getAllOrders = async (req, res, next) => {
  try {
    const { status, userId } = req.query;

    const where = {};
    if (status) where.status = status;
    if (userId) where.userId = userId;

    const orders = await prisma.order.findMany({
      where,
      include: {
        user: {
          select: { id: true, name: true, email: true, phone: true },
        },
        items: {
          include: {
            product: {
              select: { id: true, name: true, image: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: orders,
    });
  } catch (error) {
    next(error);
  }
};

// Get user's orders
const getMyOrders = async (req, res, next) => {
  try {
    const orders = await prisma.order.findMany({
      where: { userId: req.user.id },
      include: {
        items: {
          include: {
            product: {
              select: { id: true, name: true, image: true, price: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: orders,
    });
  } catch (error) {
    next(error);
  }
};

// Get single order
const getOrder = async (req, res, next) => {
  try {
    const { id } = req.params;

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        user: {
          select: { id: true, name: true, email: true, phone: true },
        },
        items: {
          include: {
            product: true,
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found.',
      });
    }

    // Check if user can view this order
    if (req.user.role !== 'ADMIN' && order.userId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied.',
      });
    }

    res.json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

// Place order (User)
const placeOrder = async (req, res, next) => {
  try {
    const { items, notes } = req.body;
    // items: [{ productId, quantity }]

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Order must contain at least one item.',
      });
    }

    // Get products and calculate total
    const productIds = items.map((item) => item.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, isActive: true },
      include: { 
        inventory: true,
        recipe: { include: { ingredient: true } }
      },
    });

    // Validate products exist and have stock
    const orderItems = [];
    let totalAmount = 0;

    for (const item of items) {
      const product = products.find((p) => p.id === item.productId);

      if (!product) {
        return res.status(400).json({
          success: false,
          message: `Product not found: ${item.productId}`,
        });
      }

      if (product.inventory) {
        if (product.inventory.quantity < item.quantity) {
          return res.status(400).json({
            success: false,
            message: `Insufficient stock for ${product.name}`,
          });
        }
      } else if (product.recipe && product.recipe.length > 0) {
        for (const recipeItem of product.recipe) {
          const requiredQty = recipeItem.quantityRequired * item.quantity;
          if (recipeItem.ingredient.stock < requiredQty) {
            return res.status(400).json({
              success: false,
              message: `Insufficient ingredient: ${recipeItem.ingredient.name} for ${product.name}`,
            });
          }
        }
      }
      // If neither, we assume it's untracked or a service, allow it.

      orderItems.push({
        productId: product.id,
        quantity: item.quantity,
        price: product.price,
      });

      totalAmount += product.price * item.quantity;
    }

    // Create order and update inventory/ingredients in transaction
    const order = await prisma.$transaction(async (tx) => {
      // Create order
      const newOrder = await tx.order.create({
        data: {
          orderNumber: generateOrderNumber(),
          userId: req.user.id,
          totalAmount,
          notes,
          items: {
            create: orderItems,
          },
        },
        include: {
          user: {
            select: { id: true, name: true, email: true, phone: true },
          },
          items: {
            include: {
              product: {
                select: { id: true, name: true, image: true },
              },
            },
          },
        },
      });

      // Decrease inventory or ingredients
      for (const item of orderItems) {
        const product = products.find(p => p.id === item.productId);
        
        if (product.inventory) {
          await tx.inventory.update({
            where: { productId: item.productId },
            data: {
              quantity: { decrement: item.quantity },
            },
          });
        } else if (product.recipe && product.recipe.length > 0) {
          for (const recipeItem of product.recipe) {
            await tx.ingredient.update({
              where: { id: recipeItem.ingredientId },
              data: {
                stock: { decrement: recipeItem.quantityRequired * item.quantity }
              }
            });
          }
        }
      }

      return newOrder;
    });

    // Emit socket events
    const io = req.app.get('io');
    if (io) {
      // Notify admin of new order
      io.emit('new_order', order);

      // Check for low stock and emit alerts
      for (const item of orderItems) {
        const inventory = await prisma.inventory.findUnique({
          where: { productId: item.productId },
          include: { product: true },
        });

        if (inventory && inventory.quantity <= inventory.lowStockThreshold) {
          io.emit('low_stock_alert', {
            productId: inventory.productId,
            productName: inventory.product.name,
            quantity: inventory.quantity,
            threshold: inventory.lowStockThreshold,
          });
        }

        // Emit inventory update
        io.emit('inventory_update', inventory);
      }
    }

    res.status(201).json({
      success: true,
      message: 'Order placed successfully.',
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

// Update order status (Admin)
const updateOrderStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const validStatuses = ['PENDING', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status.',
      });
    }

    const order = await prisma.order.update({
      where: { id },
      data: { status },
      include: {
        user: {
          select: { id: true, name: true, email: true, phone: true },
        },
        items: {
          include: {
            product: {
              select: { id: true, name: true, image: true },
            },
          },
        },
      },
    });

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('order_status_update', {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        userId: order.userId,
      });
    }

    res.json({
      success: true,
      message: 'Order status updated.',
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

// Cancel order
const cancelOrder = async (req, res, next) => {
  try {
    const { id } = req.params;

    const order = await prisma.order.findUnique({
      where: { id },
      include: { 
        items: { 
          include: { 
            product: {
              include: {
                inventory: true,
                recipe: { include: { ingredient: true } }
              }
            } 
          }
        } 
      },
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found.',
      });
    }

    // Check permissions
    if (req.user.role !== 'ADMIN' && order.userId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied.',
      });
    }

    // Can only cancel pending orders (or admin can cancel any)
    if (req.user.role !== 'ADMIN' && order.status !== 'PENDING') {
      return res.status(400).json({
        success: false,
        message: 'Can only cancel pending orders.',
      });
    }

    // Cancel and restore inventory in transaction
    const cancelledOrder = await prisma.$transaction(async (tx) => {
      // Update order status
      const updated = await tx.order.update({
        where: { id },
        data: { status: 'CANCELLED' },
        include: {
          items: {
            include: { product: true },
          },
        },
      });

      // Restore inventory or ingredients
      for (const item of order.items) {
        if (item.product.inventory) {
           await tx.inventory.update({
            where: { productId: item.productId },
            data: {
              quantity: { increment: item.quantity },
            },
          });
        } else if (item.product.recipe && item.product.recipe.length > 0) {
           for (const recipeItem of item.product.recipe) {
              await tx.ingredient.update({
                where: { id: recipeItem.ingredientId },
                data: {
                  stock: { increment: recipeItem.quantityRequired * item.quantity }
                }
              });
           }
        }
      }

      return updated;
    });

    // Emit socket events
    const io = req.app.get('io');
    if (io) {
      io.emit('order_status_update', {
        orderId: cancelledOrder.id,
        orderNumber: cancelledOrder.orderNumber,
        status: 'CANCELLED',
        userId: cancelledOrder.userId,
      });

      // Emit inventory updates
      for (const item of cancelledOrder.items) {
        const inventory = await prisma.inventory.findUnique({
          where: { productId: item.productId },
          include: { product: true },
        });
        io.emit('inventory_update', inventory);
      }
    }

    res.json({
      success: true,
      message: 'Order cancelled successfully.',
      data: cancelledOrder,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllOrders,
  getMyOrders,
  getOrder,
  placeOrder,
  updateOrderStatus,
  cancelOrder,
};
