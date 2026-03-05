
export const getIO = (req) => req.app.get('io');

export const emit = (req, event, data) => {
  const io = getIO(req);
  if (io) {
    io.emit(event, data);
  }
};

export const emitToAdmins = (req, event, data) => {
  const io = getIO(req);
  if (io) {
    io.to('admins').emit(event, data);
  }
};

export const emitToWaiters = (req, event, data) => {
  const io = getIO(req);
  if (io) {
    io.to('waiters').emit(event, data);
  }
};

export const emitToUser = (req, userId, event, data) => {
  const io = getIO(req);
  if (io) {
    io.to(`user:${userId}`).emit(event, data);
  }
};

export const emitMultiple = (req, events) => {
  const io = getIO(req);
  if (io) {
    events.forEach(({ event, data }) => {
      io.emit(event, data);
    });
  }
};
