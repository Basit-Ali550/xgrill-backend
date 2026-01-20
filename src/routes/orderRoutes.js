const express = require('express');
const router = express.Router();
const orderController = require('../controllers/orderController');
const { authenticate, adminOnly } = require('../middlewares/auth');

// All order routes require authentication
router.use(authenticate);

// User routes
router.get('/my-orders', orderController.getMyOrders);
router.post('/', orderController.placeOrder);
router.post('/:id/cancel', orderController.cancelOrder);

// Admin routes
router.get('/', adminOnly, orderController.getAllOrders);
router.get('/:id', orderController.getOrder);
router.patch('/:id/status', adminOnly, orderController.updateOrderStatus);

module.exports = router;
