import express from 'express';
import { getAllOrders, getMyOrders, getOrder, placeOrder, updateOrderStatus, cancelOrder } from '../controllers/orderController.js';
import { authenticate, authorize } from '../middlewares/auth.js';

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'CHEF'), getAllOrders);
router.get('/my', authenticate, getMyOrders);
router.get('/:id', authenticate, authorize('ADMIN', 'CHEF'), getOrder);
router.post('/', authenticate, placeOrder);
router.patch('/:id/status', authenticate, authorize('ADMIN', 'CHEF'), updateOrderStatus);
router.patch('/:id/cancel', authenticate, authorize('ADMIN'), cancelOrder);

export default router;
