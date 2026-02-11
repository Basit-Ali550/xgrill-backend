import express from 'express';
import { startSession, endSession, getSession } from '../controllers/sessionController.js';
import { authenticate } from '../middlewares/auth.js';

const router = express.Router();

router.post('/start', authenticate, startSession);
router.post('/:id/end', authenticate, endSession);
router.get('/:id', authenticate, getSession);

export default router;
