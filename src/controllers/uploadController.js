/**
 * Upload Controller
 * Handles image upload endpoints
 */
const { uploadImage, uploadMultipleImages, deleteImage } = require('../utils/cloudinary');

// Upload single image
const uploadSingleImage = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file provided.',
      });
    }

    // Get folder from query or use default
    const folder = req.query.folder || 'grill-x/products';

    // Upload to Cloudinary
    const result = await uploadImage(req.file.buffer, { folder });

    res.json({
      success: true,
      message: 'Image uploaded successfully.',
      data: {
        url: result.secure_url,
        publicId: result.public_id,
        width: result.width,
        height: result.height,
        format: result.format,
        bytes: result.bytes,
      },
    });
  } catch (error) {
    console.error('Upload error:', error);
    next(error);
  }
};

// Upload multiple images
const uploadMultiImages = async (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No image files provided.',
      });
    }

    const folder = req.query.folder || 'grill-x/products';

    // Upload all images to Cloudinary
    const uploadPromises = req.files.map(file => 
      uploadImage(file.buffer, { folder })
    );

    const results = await Promise.all(uploadPromises);

    const uploadedImages = results.map(result => ({
      url: result.secure_url,
      publicId: result.public_id,
      width: result.width,
      height: result.height,
      format: result.format,
      bytes: result.bytes,
    }));

    res.json({
      success: true,
      message: `${uploadedImages.length} image(s) uploaded successfully.`,
      data: uploadedImages,
    });
  } catch (error) {
    console.error('Upload error:', error);
    next(error);
  }
};

// Upload base64 image (useful for mobile apps)
const uploadBase64Image = async (req, res, next) => {
  try {
    const { image, folder = 'grill-x/products' } = req.body;

    if (!image) {
      return res.status(400).json({
        success: false,
        message: 'No image data provided.',
      });
    }

    // Ensure proper base64 format
    const base64Image = image.startsWith('data:') 
      ? image 
      : `data:image/jpeg;base64,${image}`;

    // Upload to Cloudinary
    const result = await uploadImage(base64Image, { folder });

    res.json({
      success: true,
      message: 'Image uploaded successfully.',
      data: {
        url: result.secure_url,
        publicId: result.public_id,
        width: result.width,
        height: result.height,
        format: result.format,
        bytes: result.bytes,
      },
    });
  } catch (error) {
    console.error('Upload error:', error);
    next(error);
  }
};

// Delete image from Cloudinary
const removeImage = async (req, res, next) => {
  try {
    const { publicId } = req.body;

    if (!publicId) {
      return res.status(400).json({
        success: false,
        message: 'Public ID is required.',
      });
    }

    const result = await deleteImage(publicId);

    res.json({
      success: true,
      message: 'Image deleted successfully.',
      data: result,
    });
  } catch (error) {
    console.error('Delete error:', error);
    next(error);
  }
};

module.exports = {
  uploadSingleImage,
  uploadMultiImages,
  uploadBase64Image,
  removeImage,
};
