import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendError, sendNotFound } from '../utils/responseHelper.js';

// Start a new customer session
export const startSession = catchAsync(async (req, res) => {
  const { customerName, customerPhone, deviceId } = req.body;

  if (!customerName || !customerPhone) {
    return sendError(res, 'Customer name and phone number are required.');
  }

  const session = await prisma.tableSession.create({
    data: {
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      deviceId: deviceId || null,
      isActive: true,
    },
  });

  return sendCreated(res, session, 'Session started successfully.');
});

// End a customer session (customer is leaving)
export const endSession = catchAsync(async (req, res) => {
  const { id } = req.params;

  const session = await prisma.tableSession.findUnique({
    where: { id },
    include: {
      orders: {
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, image: true } },
              deal: { select: { id: true, name: true, image: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!session) return sendNotFound(res, 'Session');

  if (!session.isActive) {
    return sendError(res, 'Session is already closed.');
  }

  // Close the session
  const updatedSession = await prisma.tableSession.update({
    where: { id },
    data: {
      isActive: false,
      closedAt: new Date(),
    },
    include: {
      orders: {
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, image: true } },
              deal: { select: { id: true, name: true, image: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  // Calculate grand total across all orders in this session
  const grandTotal = updatedSession.orders.reduce(
    (sum, order) => sum + order.totalAmount,
    0
  );

  return sendSuccess(res, {
    ...updatedSession,
    grandTotal,
    orderCount: updatedSession.orders.length,
  }, 'Session ended. Here is the final bill.');
});

// Get session details with all orders
export const getSession = catchAsync(async (req, res) => {
  const { id } = req.params;

  const session = await prisma.tableSession.findUnique({
    where: { id },
    include: {
      orders: {
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, image: true } },
              deal: { select: { id: true, name: true, image: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!session) return sendNotFound(res, 'Session');

  // Calculate grand total
  const grandTotal = session.orders.reduce(
    (sum, order) => sum + order.totalAmount,
    0
  );

  return sendSuccess(res, {
    ...session,
    grandTotal,
    orderCount: session.orders.length,
  });
});
