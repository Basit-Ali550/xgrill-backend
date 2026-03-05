import prisma from '../config/database.js';

/**
 * Log an activity for the audit trail.
 * @param {Object} req - Express request (must have req.user)
 * @param {Object} params
 * @param {string} params.action - CREATE, UPDATE, DELETE, ADJUST, PLACE_ORDER, UPDATE_STATUS, CANCEL
 * @param {string} params.entity - INGREDIENT, INVENTORY, ORDER, DEAL, PRODUCT
 * @param {string} params.entityId - ID of the affected item
 * @param {string} params.entityName - Human-readable name
 * @param {Object} [params.details] - Before/after snapshot, reason, etc.
 */
export async function logActivity(req, { action, entity, entityId, entityName, details }) {
  try {
    // Only log if we have a user context
    if (!req?.user?.id) return;

    await prisma.activityLog.create({
      data: {
        userId: req.user.id,
        action,
        entity,
        entityId,
        entityName: entityName || 'Unknown',
        details: details || undefined,
      },
    });
  } catch (err) {
    // Never let audit logging break the main flow
    console.error('[AuditLog] Failed to create activity log:', err.message);
  }
}
