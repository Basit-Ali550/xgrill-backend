import express from 'express';
import { getAllOrders, getMyOrders, getOrder, placeOrder, updateOrderStatus, cancelOrder } from '../controllers/orderController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

router.get('/', authenticate, adminOnly, getAllOrders);
router.get('/my', authenticate, getMyOrders);
router.get('/:id', authenticate, getOrder);
router.post('/', authenticate, placeOrder);
router.patch('/:id/status', authenticate, adminOnly, updateOrderStatus);
router.patch('/:id/cancel', authenticate, cancelOrder);

export default router;
