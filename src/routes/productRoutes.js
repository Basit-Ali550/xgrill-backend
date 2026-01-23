import express from 'express';
import { getAllProducts, getProduct, createProduct, updateProduct, deleteProduct, getCategorySizes } from '../controllers/productController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

router.get('/', getAllProducts);
router.get('/sizes/:category', getCategorySizes);
router.get('/:id', getProduct);
router.post('/', authenticate, adminOnly, createProduct);
router.put('/:id', authenticate, adminOnly, updateProduct);
router.delete('/:id', authenticate, adminOnly, deleteProduct);

export default router;
