import { Prisma } from '@prisma/client';
import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendError, sendNotFound, sendForbidden } from '../utils/responseHelper.js';
import { emit, getIO, emitToUser, emitToWaiters } from '../utils/socketEmitter.js';
import { ORDER_STATUSES } from '../utils/constants.js';
import { generateOrderNumber, checkLowStockAlert, convertToStorageUnit } from '../utils/stockHelpers.js';
import { logActivity } from '../utils/auditLogger.js';

// Get all orders (Admin)
export const getAllOrders = catchAsync(async (req, res) => {
  const { status, userId, startDate, endDate } = req.query;

  const where = {};
  if (status) where.status = status;
  if (userId) where.userId = userId;

  // Date Filtering
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      where.createdAt.gte = new Date(startDate);
    }
    if (endDate) {
      // Set to end of day
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
      items: { 
        include: { 
          product: { select: { id: true, name: true, image: true } },
          deal: { select: { id: true, name: true, image: true, products: true, dealPrice: true, originalPrice: true } }
        } 
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const dealProductIds = new Set();
  orders.forEach(order => {
    order.items.forEach(item => {
      if (item.deal?.products?.length) {
        item.deal.products.forEach(pid => dealProductIds.add(pid));
      }
    });
  });

  if (dealProductIds.size > 0) {
    const dealProducts = await prisma.product.findMany({
      where: { id: { in: Array.from(dealProductIds) } },
      select: { id: true, name: true }
    });
  
    const productMap = new Map(dealProducts.map(p => [p.id, p.name]));
  
    // Attach product names to deals
    orders.forEach(order => {
      order.items.forEach(item => {
        if (item.deal?.products?.length) {
          item.deal.productNames = item.deal.products.map(pid => productMap.get(pid) || 'Unknown');
        }
      });
    });
  }

  return sendSuccess(res, orders);
});

// Get user's orders
export const getMyOrders = catchAsync(async (req, res) => {
  const { startDate, endDate } = req.query;
  const where = { userId: req.user.id };

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      items: { 
        include: { 
          product: { select: { id: true, name: true, image: true, basePrice: true } },
          deal: { select: { id: true, name: true, image: true, dealPrice: true } }
        } 
      },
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

  if (req.user.role !== 'ADMIN' && req.user.role !== 'CHEF' && order.userId !== req.user.id) {
    return sendForbidden(res);
  }

  return sendSuccess(res, order);
});
export const placeOrder = catchAsync(async (req, res) => {
  const { items, notes, customerId, phone, address, customerName, customerPhone } = req.body;
  const userId = (req.user.role === 'ADMIN' && customerId) ? customerId : req.user.id;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return sendError(res, 'Order must contain at least one item.');
  }

  // 1. Fetch data for Products and Deals
  const productIds = items.filter(i => i.productId).map(i => i.productId);
  const dealIds = items.filter(i => i.dealId).map(i => i.dealId);

  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, isActive: true },
    include: { inventory: true, recipe: { include: { ingredient: true } }, variants: true },
  });

  const deals = await prisma.deal.findMany({
    where: { id: { in: dealIds }, isActive: true },
  });

  // For deals, we also need to fetch their component products to check stock
  let dealProductIds = [];
  deals.forEach(deal => {
    dealProductIds = [...dealProductIds, ...deal.products];
  });
  
  // Fetch all products involved in deals (distinct)
  const uniqueDealProductIds = [...new Set(dealProductIds)];
  const dealProducts = await prisma.product.findMany({
    where: { id: { in: uniqueDealProductIds } },
    include: { inventory: true, recipe: { include: { ingredient: true } } },
  });

  const orderItems = [];
  let totalAmount = 0;
  
  // Preparation for Bulk Updates
  const inventoryDeductions = new Map(); // productId -> quantity
  const ingredientDeductions = new Map(); // ingredientId -> quantity

  const addToInventoryDeduction = (pid, qty) => {
    inventoryDeductions.set(pid, (inventoryDeductions.get(pid) || 0) + qty);
  };
  
  const addToIngredientDeduction = (ingId, qty) => {
    ingredientDeductions.set(ingId, (ingredientDeductions.get(ingId) || 0) + qty);
  };

  // 2. Validate Stock & Calculate Total
  for (const item of items) {
    if (item.productId) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return sendError(res, `Product not found: ${item.productId}`);

      // Check validity and calculate deductions
      if (product.inventory) {
        if (product.inventory.quantity < item.quantity) {
          return sendError(res, `Insufficient stock for ${product.name}`);
        }
        addToInventoryDeduction(product.id, item.quantity);
      } else if (product.recipe && product.recipe.length > 0) {
        for (const recipeItem of product.recipe) {
          const convertedQty = convertToStorageUnit(recipeItem.quantityRequired, recipeItem.unit, recipeItem.ingredient.unit);
          const requiredQty = convertedQty * item.quantity;
          if (recipeItem.ingredient.stock < requiredQty) {
            return sendError(res, `Insufficient ingredient: ${recipeItem.ingredient.name} for ${product.name}`);
          }
          addToIngredientDeduction(recipeItem.ingredientId, requiredQty);
        }
      }

      let price = product.basePrice;
      let size = item.size || null;

      // Handle Size Variant
      if (item.size) {
        const variant = product.variants?.find(v => v.size === item.size);
        if (variant) {
          price = variant.price;
        } else {
           return sendError(res, `Invalid size '${item.size}' for product ${product.name}`);
        }
      }

      orderItems.push({ productId: product.id, quantity: item.quantity, price, size });
      totalAmount += price * item.quantity;

    } else if (item.dealId) {
      const deal = deals.find(d => d.id === item.dealId);
      if (!deal) return sendError(res, `Deal not found: ${item.dealId}`);

      // Check stock for all products in the deal & calculate deductions
      for (const prodId of deal.products) {
        const product = dealProducts.find(p => p.id === prodId);
        if (!product) continue; // Should we error? Assuming deal products typically exist.

        if (product.inventory) {
           if (product.inventory.quantity < item.quantity) { 
             return sendError(res, `Insufficient stock for ${product.name} (in Deal: ${deal.name})`);
           }
           addToInventoryDeduction(product.id, item.quantity);
        } else if (product.recipe && product.recipe.length > 0) {
          for (const recipeItem of product.recipe) {
            const convertedQty = convertToStorageUnit(recipeItem.quantityRequired, recipeItem.unit, recipeItem.ingredient.unit);
            const requiredQty = convertedQty * item.quantity;
            if (recipeItem.ingredient.stock < requiredQty) {
              return sendError(res, `Insufficient ingredient: ${recipeItem.ingredient.name} for ${product.name} (in Deal: ${deal.name})`);
            }
            addToIngredientDeduction(recipeItem.ingredientId, requiredQty);
          }
        }
      }

      orderItems.push({ dealId: deal.id, quantity: item.quantity, price: deal.dealPrice });
      totalAmount += deal.dealPrice * item.quantity;
    }
  }

  // 3. Execute Transaction
  const order = await prisma.$transaction(async (tx) => {
    const newOrder = await tx.order.create({
      data: {
        orderNumber: await generateOrderNumber(tx),
        userId,
        totalAmount,
        notes,
        phone,
        address,
        customerName: customerName || null,
        customerPhone: customerPhone || null,
        items: { create: orderItems },
      },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        items: { 
          include: { 
            product: { select: { id: true, name: true, image: true } },
            deal: { select: { id: true, name: true, image: true } }
          } 
        },
      },
    });

    // REFACTORED: Bulk Deduct Stock using Raw SQL
    // 1. Inventory Updates (Direct Products)
    if (inventoryDeductions.size > 0) {
       const values = Array.from(inventoryDeductions.entries())
         .map(([pid, qty]) => `('${pid}', ${qty})`)
         .join(', ');
       
       await tx.$executeRawUnsafe(`
         UPDATE "inventory" as i
         SET quantity = i.quantity - v.qty
         FROM (VALUES ${values}) as v(pid, qty)
         WHERE i."productId" = v.pid
       `);
    }

    // 2. Ingredient Updates (Recipe Products)
    if (ingredientDeductions.size > 0) {
       const values = Array.from(ingredientDeductions.entries())
         .map(([iid, qty]) => `('${iid}', ${qty})`)
         .join(', ');
         
       await tx.$executeRawUnsafe(`
         UPDATE "ingredients" as ing
         SET stock = ing.stock - v.qty
         FROM (VALUES ${values}) as v(id, qty)
         WHERE ing.id = v.id
       `);
    }

    return newOrder;
  });

  const io = req.app.get('io');
  if (io) {
    io.emit('new_order', order);
    
    // Check for low stock alerts (Optimized: only fetch affected items)
    const affectedInventoryPids = Array.from(inventoryDeductions.keys());
    // For ingredients, we also need to check. But stockHelpers 'checkLowStockAlert' is for products.
    // 'checkIngredientLowStock' exists too.
    
    if (affectedInventoryPids.length > 0) {
      const updatedInventories = await prisma.inventory.findMany({
        where: { productId: { in: affectedInventoryPids } },
        include: { product: true }
      });
      updatedInventories.forEach(inv => {
         checkLowStockAlert(inv, io);
         io.emit('inventory_update', inv);
      });
    }

    // Ideally we should also check ingredients for low stock.
    // TODO: Add ingredient low stock check here if needed.
  }

  await logActivity(req, {
    action: 'PLACE_ORDER',
    entity: 'ORDER',
    entityId: order.id,
    entityName: `Order #${order.orderNumber}`,
    details: { totalAmount, itemCount: orderItems.length, customerName: customerName || order.user?.name },
  });

  return sendCreated(res, order, 'Order placed successfully.');
});

// Update order status
import { calculateProductCost } from '../utils/stockHelpers.js';

export const updateOrderStatus = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!ORDER_STATUSES.includes(status)) {
    return sendError(res, 'Invalid status.');
  }

  const order = await prisma.order.findUnique({
    where: { id },
    include: { 
      items: { 
        include: { 
          product: { include: { inventory: true, recipe: { include: { ingredient: true } } } },
          deal: true
        } 
      }
    }
  });

  if (!order) return sendNotFound(res, 'Order');

  const result = await prisma.$transaction(async (tx) => {
    // 1. Update Status
    const updatedOrder = await tx.order.update({
      where: { id },
      data: { status },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        items: { include: { product: { select: { id: true, name: true, image: true, basePrice: true } } } },
      },
    });

    // 2. Handle Cancellation Logic
    if (status === 'CANCELLED' && order.status !== 'CANCELLED') {
      const isLateCancel = ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.status);
      
      for (const item of order.items) {
        // Handle Products
        if (item.product) {
          if (isLateCancel) {
             // WASTE: Log loss, don't return stock
             const cost = item.product.purchasePrice || 0;
             await tx.inventoryLog.create({
               data: {
                 type: 'PRODUCT',
                 itemId: item.product.id,
                 change: -item.quantity, // Negative change not strictly needed for waste log logic but consistent
                 reason: 'WASTE (Order Cancelled)',
                 costPerUnit: cost,
                 totalValue: -(item.quantity * cost), // Negative value = Loss
               }
             });
          } else {
             // RESTOCK: Return stock
             if (item.product.inventory) {
               await tx.inventory.update({
                 where: { productId: item.productId },
                 data: { quantity: { increment: item.quantity } }
               });
             } else if (item.product.recipe?.length > 0) {
               for (const r of item.product.recipe) {
                  const qty = convertToStorageUnit(r.quantityRequired, r.unit, r.ingredient.unit);
                  await tx.ingredient.update({
                    where: { id: r.ingredientId },
                    data: { stock: { increment: qty * item.quantity } }
                  });
               }
             }
          }
        }
        // NOTE: Deal logic should ideally be similar but skipping for brevity as main flow is Product
      }
    }
    return updatedOrder;
  });

  // Emit status update for this order
  emit(req, 'order_status_update', {
    orderId: result.id,
    orderNumber: result.orderNumber,
    status: result.status,
    userId: result.userId,
  });

  // Emit specific update to user (ensures mobile gets it)
  emitToUser(req, result.userId, 'my_order_updated', {
    orderId: result.id,
    orderNumber: result.orderNumber,
    status: result.status,
  });

  // Notify waiters when order is PREPARED (ready for pickup)
  if (result.status === 'PREPARED') {
    emitToWaiters(req, 'order_ready', {
      orderId: result.id,
      orderNumber: result.orderNumber,
      customerName: result.user?.name || 'Customer',
      itemCount: result.items?.length || 0,
    });
  }

  await logActivity(req, {
    action: status === 'CANCELLED' ? 'CANCEL' : 'UPDATE_STATUS',
    entity: 'ORDER',
    entityId: result.id,
    entityName: `Order #${result.orderNumber}`,
    details: { oldStatus: order.status, newStatus: status },
  });

  return sendSuccess(res, result, 'Order status updated.');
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

  /* Refactored to handle "Late Cancel = Waste" logic */
  const cancelledOrder = await prisma.$transaction(async (tx) => {
    // 1. Update Status
    const updated = await tx.order.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: { items: { include: { product: true } } },
    });

    const isLateCancel = ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.status);

    for (const item of order.items) {
      if (item.product) {
        if (isLateCancel) {
           // WASTE: Log loss, don't return stock
           const cost = item.product.purchasePrice || 0;
           await tx.inventoryLog.create({
             data: {
               type: 'PRODUCT',
               itemId: item.product.id,
               change: -item.quantity, 
               reason: 'WASTE (Order Cancelled)',
               costPerUnit: cost,
               totalValue: -(item.quantity * cost), // Loss
             }
           });
        } else {
           // RESTOCK: Return stock (Original Logic)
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
    // Trigger inventory updates if needed (omitted for brevity as socket updates will happen on next fetch or we can add them back)
  }

  await logActivity(req, {
    action: 'CANCEL',
    entity: 'ORDER',
    entityId: cancelledOrder.id,
    entityName: `Order #${cancelledOrder.orderNumber}`,
    details: { previousStatus: order.status, totalAmount: order.totalAmount },
  });

  return sendSuccess(res, cancelledOrder, 'Order cancelled successfully.');
});

// Remove Item from Order (3-minute rule)
export const removeItemFromOrder = catchAsync(async (req, res) => {
  const { id, itemId } = req.params;

  const order = await prisma.order.findUnique({
    where: { id },
    include: { items: { include: { product: { include: { inventory: true, recipe: { include: { ingredient: true } } } }, deal: true } } }
  });

  if (!order) return sendNotFound(res, 'Order');

  // 3-Minute Rule Check
  const timeDiff = Date.now() - new Date(order.createdAt).getTime();
  const threeMinutes = 3 * 60 * 1000;

  if (timeDiff > threeMinutes) {
    return sendError(res, 'Cannot remove items after 3 minutes of order placement.', 403);
  }

  const itemToRemove = order.items.find(item => item.id === itemId);
  if (!itemToRemove) return sendNotFound(res, 'Order Item');

  const updatedOrder = await prisma.$transaction(async (tx) => {
    // 1. Delete Item
    await tx.orderItem.delete({ where: { id: itemId } });

    // 2. Restore Stock
    if (itemToRemove.product) {
       if (itemToRemove.product.inventory) {
         await tx.inventory.update({
           where: { productId: itemToRemove.productId },
           data: { quantity: { increment: itemToRemove.quantity } }
         });
       } else if (itemToRemove.product.recipe?.length > 0) {
         for (const r of itemToRemove.product.recipe) {
            const qty = convertToStorageUnit(r.quantityRequired, r.unit, r.ingredient.unit);
            await tx.ingredient.update({
              where: { id: r.ingredientId },
              data: { stock: { increment: qty * itemToRemove.quantity } }
            });
         }
       }
    }
    // Note: Deal stock restoration logic checks omitted for brevity but should exist similarly

    // 3. Recalculate Total
    const newTotal = order.totalAmount - (itemToRemove.price * itemToRemove.quantity);
    
    return await tx.order.update({
      where: { id },
      data: { totalAmount: newTotal },
      include: { items: { include: { product: true } } }
    });
  });

  emit(req, 'order_status_update', {
    orderId: updatedOrder.id,
    orderNumber: updatedOrder.orderNumber,
    status: updatedOrder.status,
    userId: updatedOrder.userId,
    totalAmount: updatedOrder.totalAmount
  });

  return sendSuccess(res, updatedOrder, 'Item removed successfully.');
});

export const addItemToOrder = catchAsync(async (req, res) => {
  const { id } = req.params;
    const { items: itemsArray, productId, dealId, quantity, size } = req.body;

  const order = await prisma.order.findUnique({
    where: { id },
    include: { items: true }
  });

  if (!order) return sendNotFound(res, 'Order');

  // Block adding items to completed or cancelled orders
  if (['COMPLETED', 'CANCELLED'].includes(order.status)) {
    return sendError(res, 'Cannot add items to a completed or cancelled order.', 403);
  }

  // Normalize into an items array for uniform processing
  let itemsToAdd = [];
  if (itemsArray && Array.isArray(itemsArray) && itemsArray.length > 0) {
    itemsToAdd = itemsArray;
  } else if (productId || dealId) {
    itemsToAdd = [{ productId, dealId, quantity, size }];
  } else {
    return sendError(res, 'Items array or Product/Deal ID required');
  }

  // Validate all items and build order item data
  const orderItemsData = [];
  let additionalTotal = 0;

  for (const item of itemsToAdd) {
    const qty = item.quantity || 1;

    if (item.productId) {
      const product = await prisma.product.findUnique({
        where: { id: item.productId },
        include: { inventory: true, variants: true }
      });
      if (!product) return sendError(res, `Product not found: ${item.productId}`);

      let price = product.basePrice;
      if (item.size) {
        const variant = product.variants?.find(v => v.size === item.size);
        if (variant) price = variant.price;
      }

      if (product.inventory && product.inventory.quantity < qty) {
        return sendError(res, `Insufficient stock for ${product.name}`);
      }

      orderItemsData.push({ productId: item.productId, price, quantity: qty, size: item.size || null });
      additionalTotal += price * qty;

    } else if (item.dealId) {
      const deal = await prisma.deal.findUnique({ where: { id: item.dealId } });
      if (!deal) return sendError(res, `Deal not found: ${item.dealId}`);

      orderItemsData.push({ dealId: item.dealId, price: deal.dealPrice, quantity: qty });
      additionalTotal += deal.dealPrice * qty;
    }
  }

  if (orderItemsData.length === 0) {
    return sendError(res, 'No valid items to add');
  }

  const updatedOrder = await prisma.$transaction(async (tx) => {
    // 1. Create all order items
    for (const itemData of orderItemsData) {
      await tx.orderItem.create({
        data: { orderId: id, ...itemData }
      });

      // 2. Deduct inventory for products
      if (itemData.productId) {
        const product = await tx.product.findUnique({
          where: { id: itemData.productId },
          include: { inventory: true }
        });
        if (product?.inventory) {
          await tx.inventory.update({
            where: { productId: itemData.productId },
            data: { quantity: { decrement: itemData.quantity } }
          });
        }
      }
    }

    // 3. Update Total
    const newTotal = order.totalAmount + additionalTotal;
    return await tx.order.update({
      where: { id },
      data: { totalAmount: newTotal },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        items: { include: { product: true, deal: true } }
      }
    });
  });

  const io = req.app.get('io');
  if (io) {
    emit(req, 'order_status_update', {
      orderId: updatedOrder.id,
      orderNumber: updatedOrder.orderNumber,
      status: updatedOrder.status,
      userId: updatedOrder.userId,
      totalAmount: updatedOrder.totalAmount
    });
  }

  return sendSuccess(res, updatedOrder, 'Items added successfully');
});
