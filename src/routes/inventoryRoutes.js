import express from 'express';
import { getAllInventory, getInventoryById, createInventoryItem, getLowStock, updateInventory, adjustInventory, deleteInventoryItem, getInventoryLogs } from '../controllers/inventoryController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

// Public route for mobile app to view sale items
router.get('/', getAllInventory);
router.get('/:id', authenticate, adminOnly, getInventoryById);
router.get('/logs', authenticate, adminOnly, getInventoryLogs);
router.get('/low-stock', authenticate, adminOnly, getLowStock);
router.post('/', authenticate, adminOnly, createInventoryItem);
router.put('/:id', authenticate, adminOnly, updateInventory);
router.patch('/adjust/:productId', authenticate, adminOnly, adjustInventory);
router.delete('/:id', authenticate, adminOnly, deleteInventoryItem);

export default router;
