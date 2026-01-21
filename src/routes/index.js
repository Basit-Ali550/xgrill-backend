const express = require('express');
const router = express.Router();

const authRoutes = require('./authRoutes');
const productRoutes = require('./productRoutes');
const inventoryRoutes = require('./inventoryRoutes');
const orderRoutes = require('./orderRoutes');
const ingredientRoutes = require('./ingredientRoutes');
const uploadRoutes = require('./uploadRoutes');
const dealRoutes = require('./dealRoutes');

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

module.exports = router;
