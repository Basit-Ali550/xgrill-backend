import express from 'express';
import { getAllInventory, getInventoryById, createInventoryItem, getLowStock, updateInventory, adjustInventory, deleteInventoryItem, getInventoryLogs } from '../controllers/inventoryController.js';
import { authenticate, adminOnly, authorize } from '../middlewares/auth.js';

const router = express.Router();

// Public route for mobile app to view sale items
router.get('/', getAllInventory);
router.get('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST'), getInventoryById);
router.get('/logs', authenticate, adminOnly, getInventoryLogs);  // Financial data - admin only
router.get('/low-stock', authenticate, authorize('ADMIN', 'RECEPTIONIST'), getLowStock);
router.post('/', authenticate, authorize('ADMIN', 'RECEPTIONIST'), createInventoryItem);
router.put('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST'), updateInventory);
router.patch('/adjust/:productId', authenticate, authorize('ADMIN', 'RECEPTIONIST'), adjustInventory);
router.delete('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST'), deleteInventoryItem);

export default router;
