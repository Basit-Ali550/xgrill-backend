const express = require('express');
const router = express.Router();
const {
  getAllDeals,
  getDeal,
  createDeal,
  updateDeal,
  deleteDeal,
} = require('../controllers/dealController');
const { authenticate, adminOnly } = require('../middlewares/auth');

// Public routes
router.get('/', getAllDeals);
router.get('/:id', getDeal);

// Admin only routes
router.post('/', authenticate, adminOnly, createDeal);
router.put('/:id', authenticate, adminOnly, updateDeal);
router.delete('/:id', authenticate, adminOnly, deleteDeal);

module.exports = router;

