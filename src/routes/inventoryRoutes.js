const express = require('express');
const router = express.Router();
const inventoryController = require('../controllers/inventoryController');
const { authenticate, adminOnly } = require('../middlewares/auth');

// All inventory routes are admin-only
router.use(authenticate, adminOnly);

router.get('/', inventoryController.getAllInventory);
router.post('/', inventoryController.createInventoryItem);
router.get('/low-stock', inventoryController.getLowStock);
router.put('/:id', inventoryController.updateInventory);
router.delete('/:id', inventoryController.deleteInventoryItem);
router.patch('/adjust/:productId', inventoryController.adjustInventory);

module.exports = router;
