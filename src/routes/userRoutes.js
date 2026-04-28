import express from 'express';
import { getUsers, getStaff, getCustomers, updateUser, deleteUser } from '../controllers/userController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

router.use(authenticate);

// Customer search (admin + receptionist for POS)
router.get('/customers', getCustomers);

router.use(adminOnly);

router.get('/', getUsers);
router.get('/staff', getStaff);
router.put('/:id', updateUser);
router.delete('/:id', deleteUser);

export default router;
