/**
 * Upload Routes
 * Endpoints for image upload operations
 */
const express = require('express');
const router = express.Router();
const uploadController = require('../controllers/uploadController');
const { uploadSingle, uploadMultiple } = require('../middlewares/upload');
const { authenticate, adminOnly } = require('../middlewares/auth');

// All upload routes require authentication
router.use(authenticate);

// Single image upload
// POST /api/v1/upload/image
// Form data: image (file field)
// Query params: folder (optional, default: grill-x/products)
router.post('/image', uploadSingle, uploadController.uploadSingleImage);

// Multiple images upload (max 10)
// POST /api/v1/upload/images
// Form data: images (file field, multiple)
// Query params: folder (optional)
router.post('/images', uploadMultiple, uploadController.uploadMultiImages);

// Base64 image upload (good for mobile apps)
// POST /api/v1/upload/base64
// Body: { image: "base64string", folder: "optional-folder" }
router.post('/base64', uploadController.uploadBase64Image);

// Delete image (Admin only)
// DELETE /api/v1/upload
// Body: { publicId: "cloudinary-public-id" }
router.delete('/', adminOnly, uploadController.removeImage);

module.exports = router;
