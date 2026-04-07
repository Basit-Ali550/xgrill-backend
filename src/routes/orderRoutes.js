import express from 'express';
import { getAllOrders, getMyOrders, getOrder, placeOrder, updateOrderStatus, cancelOrder, removeItemFromOrder, addItemToOrder } from '../controllers/orderController.js';
import { authenticate, authorize } from '../middlewares/auth.js';

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'CHEF', 'RECEPTIONIST'), getAllOrders);
router.get('/my', authenticate, getMyOrders);
router.get('/:id', authenticate, authorize('ADMIN', 'CHEF', 'RECEPTIONIST'), getOrder);
router.post('/', authenticate, placeOrder);
router.post('/:id/items', authenticate, authorize('ADMIN', 'CHEF', 'RECEPTIONIST'), addItemToOrder);
router.patch('/:id/items/:itemId', authenticate, removeItemFromOrder);
router.delete('/:id/items/:itemId', authenticate, removeItemFromOrder);
router.patch('/:id/status', authenticate, authorize('ADMIN', 'CHEF', 'RECEPTIONIST'), updateOrderStatus);
router.patch('/:id/cancel', authenticate, authorize('ADMIN'), cancelOrder);

export default router;
