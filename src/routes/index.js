import express from 'express';
import authRoutes from './authRoutes.js';
import productRoutes from './productRoutes.js';
import inventoryRoutes from './inventoryRoutes.js';
import orderRoutes from './orderRoutes.js';
import ingredientRoutes from './ingredientRoutes.js';
import uploadRoutes from './uploadRoutes.js';
import dealRoutes from './dealRoutes.js';

const router = express.Router();

router.use('/auth', authRoutes);
router.use('/products', productRoutes);
router.use('/inventory', inventoryRoutes);
router.use('/orders', orderRoutes);
router.use('/ingredients', ingredientRoutes);
router.use('/upload', uploadRoutes);
router.use('/deals', dealRoutes);

// Health check
router.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

export default router;
