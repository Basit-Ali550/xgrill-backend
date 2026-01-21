const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const { authenticate, adminOnly } = require('../middlewares/auth');

// Public routes
router.get('/', productController.getAllProducts);
router.get('/sizes/:category', productController.getCategorySizes);
router.get('/:id', productController.getProduct);

// Admin routes
router.post('/', authenticate, adminOnly, productController.createProduct);
router.put('/:id', authenticate, adminOnly, productController.updateProduct);
router.delete('/:id', authenticate, adminOnly, productController.deleteProduct);

module.exports = router;

