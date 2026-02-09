import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../config/database.js';
import config from '../config/index.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendError, sendUnauthorized } from '../utils/responseHelper.js';

// Generate JWT token
const generateToken = (userId) => {
  return jwt.sign({ userId }, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn,
  });
};

// Register new user
export const register = catchAsync(async (req, res) => {
  const { email, password, name, phone, role, profileImage, idCardImage } = req.body;

  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    return sendError(res, 'User with this email already exists.');
  }

  const hashedPassword = await bcrypt.hash(password, 12);

  const user = await prisma.user.create({
    data: {
      email,
      password: hashedPassword,
      name,
      phone,
      role: role || 'USER',
      profileImage,
      idCardImage,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      profileImage: true,
      idCardImage: true,
      createdAt: true,
    },
  });

  const token = generateToken(user.id);

  return sendCreated(res, { user, token }, 'User registered successfully.');
});

// Login user
export const login = catchAsync(async (req, res) => {
  const { email, password } = req.body;

  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (!user) {
    return sendUnauthorized(res, 'Invalid email or password.');
  }

  const isValidPassword = await bcrypt.compare(password, user.password);

  if (!isValidPassword) {
    return sendUnauthorized(res, 'Invalid email or password.');
  }

  const token = generateToken(user.id);

  return sendSuccess(res, {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    token,
  }, 'Login successful.');
});

// Get current user
export const getMe = catchAsync(async (req, res) => {
  return sendSuccess(res, req.user);
});
