import express from 'express';
import { uploadSingleImage, uploadMultiImages, uploadBase64Image, removeImage } from '../controllers/uploadController.js';
import { authenticate } from '../middlewares/auth.js';
import { uploadSingle, uploadMultiple } from '../middlewares/upload.js';

const router = express.Router();

router.post('/single', authenticate, uploadSingle, uploadSingleImage);
router.post('/multiple', authenticate, uploadMultiple, uploadMultiImages);
router.post('/base64', authenticate, uploadBase64Image);
router.delete('/', authenticate, removeImage);

export default router;
