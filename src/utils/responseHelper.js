
export const sendSuccess = (res, data = null, message = null, statusCode = 200) => {
  const response = { success: true };
  if (message) response.message = message;
  if (data !== null) response.data = data;
  return res.status(statusCode).json(response);
};
export const sendCreated = (res, data, message = 'Created successfully.') => {
  return sendSuccess(res, data, message, 201);
};

export const sendError = (res, message, statusCode = 400) => {
  return res.status(statusCode).json({
    success: false,
    message,
  });
};

export const sendNotFound = (res, resource = 'Resource') => {
  return sendError(res, `${resource} not found.`, 404);
};

export const sendUnauthorized = (res, message = 'Access denied.') => {
  return sendError(res, message, 401);
};
export const sendForbidden = (res, message = 'Access denied.') => {
  return sendError(res, message, 403);
};
