import express from 'express';
import { getAllIngredients, createIngredient, updateIngredient, deleteIngredient, adjustStock } from '../controllers/ingredientController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

router.get('/', authenticate, adminOnly, getAllIngredients);
router.post('/', authenticate, adminOnly, createIngredient);
router.put('/:id', authenticate, adminOnly, updateIngredient);
router.delete('/:id', authenticate, adminOnly, deleteIngredient);
router.patch('/:id/adjust', authenticate, adminOnly, adjustStock);

export default router;
