import express from 'express';
import { getDashboardStats } from '../controllers/dashboardController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

router.get('/stats', authenticate, adminOnly, getDashboardStats);

export default router;
