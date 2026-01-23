import { uploadImage, deleteImage } from '../utils/cloudinary.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendError } from '../utils/responseHelper.js';

// Upload single image
export const uploadSingleImage = catchAsync(async (req, res) => {
  if (!req.file) return sendError(res, 'No image file provided.');

  const folder = req.query.folder || 'grill-x/products';
  const result = await uploadImage(req.file.buffer, { folder });

  return sendSuccess(res, {
    url: result.secure_url,
    publicId: result.public_id,
    width: result.width,
    height: result.height,
    format: result.format,
    bytes: result.bytes,
  }, 'Image uploaded successfully.');
});

// Upload multiple images
export const uploadMultiImages = catchAsync(async (req, res) => {
  if (!req.files || req.files.length === 0) return sendError(res, 'No image files provided.');

  const folder = req.query.folder || 'grill-x/products';
  const uploadPromises = req.files.map(file => uploadImage(file.buffer, { folder }));
  const results = await Promise.all(uploadPromises);

  const uploadedImages = results.map(result => ({
    url: result.secure_url,
    publicId: result.public_id,
    width: result.width,
    height: result.height,
    format: result.format,
    bytes: result.bytes,
  }));

  return sendSuccess(res, uploadedImages, `${uploadedImages.length} image(s) uploaded successfully.`);
});

// Upload base64 image
export const uploadBase64Image = catchAsync(async (req, res) => {
  const { image, folder = 'grill-x/products' } = req.body;

  if (!image) return sendError(res, 'No image data provided.');

  const base64Image = image.startsWith('data:') ? image : `data:image/jpeg;base64,${image}`;
  const result = await uploadImage(base64Image, { folder });

  return sendSuccess(res, {
    url: result.secure_url,
    publicId: result.public_id,
    width: result.width,
    height: result.height,
    format: result.format,
    bytes: result.bytes,
  }, 'Image uploaded successfully.');
});

// Delete image
export const removeImage = catchAsync(async (req, res) => {
  const { publicId } = req.body;

  if (!publicId) return sendError(res, 'Public ID is required.');

  const result = await deleteImage(publicId);

  return sendSuccess(res, result, 'Image deleted successfully.');
});
