const express = require('express');
const router = express.Router();
const ingredientController = require('../controllers/ingredientController');
const { authenticate, adminOnly } = require('../middlewares/auth');

// All routes require authentication and admin privileges for now
router.use(authenticate, adminOnly);

router.get('/', ingredientController.getAllIngredients);
router.post('/', ingredientController.createIngredient);
router.put('/:id', ingredientController.updateIngredient);
router.patch('/:id/adjust', ingredientController.adjustStock);
router.delete('/:id', ingredientController.deleteIngredient);

module.exports = router;
