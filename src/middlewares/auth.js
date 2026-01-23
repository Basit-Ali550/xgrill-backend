import jwt from 'jsonwebtoken';
import config from '../config/index.js';
import prisma from '../config/database.js';
import { UnauthorizedError, ForbiddenError } from '../utils/ApiError.js';

// Verify JWT token middleware
export const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Access denied. No token provided.');
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, config.jwt.secret);

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, email: true, name: true, role: true },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid token. User not found.');
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
};

// Admin only middleware
export const adminOnly = (req, res, next) => {
  if (req.user.role !== 'ADMIN') {
    return next(new ForbiddenError('Access denied. Admin privileges required.'));
  }
  next();
};
