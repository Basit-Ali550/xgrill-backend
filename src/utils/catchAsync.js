
/**
 * Wraps an async function to automatically catch errors and pass to next()
 * @param {Function} fn - Async controller function
 * @returns {Function} - Express middleware function
 */
const catchAsync = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export default catchAsync;
