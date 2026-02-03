import express from 'express';
import { getUsers } from '../controllers/userController.js';
import { authenticate, adminOnly } from '../middlewares/auth.js';

const router = express.Router();

router.use(authenticate);
router.use(adminOnly);

router.get('/', getUsers);

export default router;
