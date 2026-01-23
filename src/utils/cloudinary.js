import cloudinaryPkg from 'cloudinary';
const cloudinary = cloudinaryPkg.v2;

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || 'dnpaorqjc',
  api_key: process.env.CLOUDINARY_API_KEY || '231535588135732',
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export const uploadImage = async (file, options = {}) => {
  const defaultOptions = {
    folder: 'grill-x',
    resource_type: 'image',
    transformation: [
      { quality: 'auto', fetch_format: 'auto' },
    ],
  };

  const uploadOptions = { ...defaultOptions, ...options };

  return new Promise((resolve, reject) => {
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
    else if (typeof file === 'string') {
      cloudinary.uploader.upload(file, uploadOptions)
        .then(resolve)
        .catch(reject);
    } else {
      reject(new Error('Invalid file format. Expected Buffer or string.'));
    }
  });
};

export const uploadMultipleImages = async (files, options = {}) => {
  const uploadPromises = files.map(file => uploadImage(file, options));
  return Promise.all(uploadPromises);
};

export const deleteImage = async (publicId) => {
  return cloudinary.uploader.destroy(publicId);
};

export const getOptimizedUrl = (publicId, transformations = {}) => {
  const defaultTransformations = {
    fetch_format: 'auto',
    quality: 'auto',
  };
  
  return cloudinary.url(publicId, { ...defaultTransformations, ...transformations });
};

export const getThumbnailUrl = (publicId, width = 300, height = 300) => {
  return cloudinary.url(publicId, {
    crop: 'fill',
    gravity: 'auto',
    width,
    height,
    fetch_format: 'auto',
    quality: 'auto',
  });
};

export { cloudinary };
