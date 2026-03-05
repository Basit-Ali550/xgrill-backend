import express from 'express';
import { getActivityLogs, getActivityStats } from '../controllers/activityLogController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

// All routes require admin authentication
router.get('/', authenticate, adminOnly, getActivityLogs);
router.get('/stats', authenticate, adminOnly, getActivityStats);

export default router;
