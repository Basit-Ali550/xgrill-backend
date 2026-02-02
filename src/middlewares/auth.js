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
// Role based authorization middleware
export const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    // Admin always has access
    if (req.user.role === 'ADMIN') {
      return next();
    }

    // Check if user role is in the allowed roles list
    if (allowedRoles.includes(req.user.role)) {
      return next();
    }

    return next(new ForbiddenError('Access denied. Insufficient privileges.'));
  };
};

// Keep adminOnly for backward compatibility if needed, using the new authorize function
export const adminOnly = authorize('ADMIN');
