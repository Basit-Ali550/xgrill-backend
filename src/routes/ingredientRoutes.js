import express from 'express';
import { getAllIngredients, createIngredient, updateIngredient, deleteIngredient, adjustStock } from '../controllers/ingredientController.js';
import { authenticate, authorize } from '../middlewares/auth.js';

const router = express.Router();

router.get('/', authenticate, authorize('ADMIN', 'RECEPTIONIST'), getAllIngredients);
router.post('/', authenticate, authorize('ADMIN', 'RECEPTIONIST'), createIngredient);
router.put('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST'), updateIngredient);
router.delete('/:id', authenticate, authorize('ADMIN', 'RECEPTIONIST'), deleteIngredient);
router.patch('/:id/adjust', authenticate, authorize('ADMIN', 'RECEPTIONIST'), adjustStock);

export default router;
