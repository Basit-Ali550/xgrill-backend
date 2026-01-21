/**
 * Cloudinary Configuration
 * Reusable utility for image uploads across the application
 */
const cloudinary = require('cloudinary').v2;

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || 'dnpaorqjc',
  api_key: process.env.CLOUDINARY_API_KEY || '231535588135732',
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * Upload an image to Cloudinary
 * @param {Buffer|string} file - File buffer or base64 string
 * @param {Object} options - Upload options
 * @returns {Promise<Object>} - Upload result with secure_url, public_id, etc.
 */
const uploadImage = async (file, options = {}) => {
  const defaultOptions = {
    folder: 'grill-x',
    resource_type: 'image',
    transformation: [
      { quality: 'auto', fetch_format: 'auto' },
    ],
  };

  const uploadOptions = { ...defaultOptions, ...options };

  return new Promise((resolve, reject) => {
    // If file is a buffer, use upload_stream
    if (Buffer.isBuffer(file)) {
      const uploadStream = cloudinary.uploader.upload_stream(
        uploadOptions,
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );
      uploadStream.end(file);
    } 
    // If file is a base64 string or URL
    else if (typeof file === 'string') {
      cloudinary.uploader.upload(file, uploadOptions)
        .then(resolve)
        .catch(reject);
    } else {
      reject(new Error('Invalid file format. Expected Buffer or string.'));
    }
  });
};

/**
 * Upload multiple images to Cloudinary
 * @param {Array<Buffer|string>} files - Array of file buffers or base64 strings
 * @param {Object} options - Upload options
 * @returns {Promise<Array>} - Array of upload results
 */
const uploadMultipleImages = async (files, options = {}) => {
  const uploadPromises = files.map(file => uploadImage(file, options));
  return Promise.all(uploadPromises);
};

/**
 * Delete an image from Cloudinary
 * @param {string} publicId - The public ID of the image to delete
 * @returns {Promise<Object>} - Deletion result
 */
const deleteImage = async (publicId) => {
  return cloudinary.uploader.destroy(publicId);
};

/**
 * Get optimized URL for an image
 * @param {string} publicId - The public ID of the image
 * @param {Object} transformations - Cloudinary transformations
 * @returns {string} - Optimized image URL
 */
const getOptimizedUrl = (publicId, transformations = {}) => {
  const defaultTransformations = {
    fetch_format: 'auto',
    quality: 'auto',
  };
  
  return cloudinary.url(publicId, { ...defaultTransformations, ...transformations });
};

/**
 * Get thumbnail URL for an image
 * @param {string} publicId - The public ID of the image
 * @param {number} width - Thumbnail width (default: 300)
 * @param {number} height - Thumbnail height (default: 300)
 * @returns {string} - Thumbnail URL
 */
const getThumbnailUrl = (publicId, width = 300, height = 300) => {
  return cloudinary.url(publicId, {
    crop: 'fill',
    gravity: 'auto',
    width,
    height,
    fetch_format: 'auto',
    quality: 'auto',
  });
};

module.exports = {
  cloudinary,
  uploadImage,
  uploadMultipleImages,
  deleteImage,
  getOptimizedUrl,
  getThumbnailUrl,
};
