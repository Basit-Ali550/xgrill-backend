import express from 'express';
import { getAllDeals, getDeal, createDeal, updateDeal, deleteDeal } from '../controllers/dealController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

router.get('/', getAllDeals);
router.get('/:id', getDeal);
router.post('/', authenticate, adminOnly, createDeal);
router.put('/:id', authenticate, adminOnly, updateDeal);
router.delete('/:id', authenticate, adminOnly, deleteDeal);

export default router;
