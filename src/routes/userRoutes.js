import express from 'express';
import { getUsers, getStaff, updateUser, deleteUser } from '../controllers/userController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

router.use(authenticate);
router.use(adminOnly);

router.get('/', getUsers);
router.get('/staff', getStaff);
router.put('/:id', updateUser);
router.delete('/:id', deleteUser);

export default router;
