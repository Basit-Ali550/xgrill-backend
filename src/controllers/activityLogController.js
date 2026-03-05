import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess } from '../utils/responseHelper.js';

/**
 * Get activity logs with filters and pagination.
 * Query params: userId, entity, action, startDate, endDate, page, limit
 */
export const getActivityLogs = catchAsync(async (req, res) => {
  const { userId, entity, action, startDate, endDate, page = 1, limit = 50 } = req.query;

  const where = {};

  if (userId) where.userId = userId;
  if (entity) where.entity = entity;
  if (action) where.action = action;

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      const start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      where.createdAt.gte = start;
    }
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  const skip = (parseInt(page) - 1) * parseInt(limit);

  const [logs, total] = await Promise.all([
    prisma.activityLog.findMany({
      where,
      include: {
        user: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: parseInt(limit),
    }),
    prisma.activityLog.count({ where }),
  ]);

  return sendSuccess(res, {
    logs,
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(total / parseInt(limit)),
    },
  });
});

/**
 * Get summary stats for the activity log page.
 */
export const getActivityStats = catchAsync(async (req, res) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [totalToday, byEntity, byAction] = await Promise.all([
    prisma.activityLog.count({ where: { createdAt: { gte: today } } }),
    prisma.activityLog.groupBy({
      by: ['entity'],
      _count: true,
      where: { createdAt: { gte: today } },
    }),
    prisma.activityLog.groupBy({
      by: ['action'],
      _count: true,
      where: { createdAt: { gte: today } },
    }),
  ]);

  return sendSuccess(res, { totalToday, byEntity, byAction });
});
