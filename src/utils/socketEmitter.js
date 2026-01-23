
/**
 * Get the io instance from express app
 * @param {Object} req - Express request object
 * @returns {Object|null} - Socket.io instance or null
 */
export const getIO = (req) => req.app.get('io');

/**
 * Emit an event to all connected clients
 * @param {Object} req - Express request object
 * @param {string} event - Event name
 * @param {*} data - Event data
 */
export const emit = (req, event, data) => {
  const io = getIO(req);
  if (io) {
    io.emit(event, data);
  }
};

/**
 * Emit an event to admin users only
 * @param {Object} req - Express request object
 * @param {string} event - Event name
 * @param {*} data - Event data
 */
export const emitToAdmins = (req, event, data) => {
  const io = getIO(req);
  if (io) {
    io.to('admins').emit(event, data);
  }
};

/**
 * Emit an event to a specific user
 * @param {Object} req - Express request object
 * @param {string} userId - User ID
 * @param {string} event - Event name
 * @param {*} data - Event data
 */
export const emitToUser = (req, userId, event, data) => {
  const io = getIO(req);
  if (io) {
    io.to(`user:${userId}`).emit(event, data);
  }
};

/**
 * Emit multiple events at once
 * @param {Object} req - Express request object
 * @param {Array} events - Array of {event, data} objects
 */
export const emitMultiple = (req, events) => {
  const io = getIO(req);
  if (io) {
    events.forEach(({ event, data }) => {
      io.emit(event, data);
    });
  }
};
