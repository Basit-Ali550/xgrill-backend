import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess } from '../utils/responseHelper.js';
import bcrypt from 'bcryptjs';

// Get customers (role=USER) for POS customer-picker.
// Prioritises customers with order history (regulars first), then alphabetical.
// Excludes team members (ADMIN, CHEF, RECEPTIONIST, DELIVERY_BOY, WAITER).
export const getCustomers = catchAsync(async (req, res) => {
  const { search } = req.query;

  const where = { role: 'USER' };

  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ];
  }

  const customers = await prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      profileImage: true,
      _count: { select: { orders: true } },
    },
    take: 20,
  });

  // Sort: most orders first (regular customers), then alphabetical by name
  customers.sort((a, b) => {
    const diff = (b._count?.orders || 0) - (a._count?.orders || 0);
    if (diff !== 0) return diff;
    return (a.name || '').localeCompare(b.name || '');
  });

  // Flatten _count into orderCount for the client
  const data = customers.map((c) => ({
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    role: c.role,
    profileImage: c.profileImage,
    orderCount: c._count?.orders || 0,
  }));

  return sendSuccess(res, data);
});

// Get list of users (Admin only)
export const getUsers = catchAsync(async (req, res) => {
  const { search } = req.query;

  const where = {};
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
    ];
  }

  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      profileImage: true,
      idCardImage: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 50, // Limit results
  });

  return sendSuccess(res, users);
});

// Get staff members (Admin only) - NOW INCLUDES 'USER' ROLE
export const getStaff = catchAsync(async (req, res) => {
  const staff = await prisma.user.findMany({
    // Removed role filter to include everyone as per user request
    // or we can explicitly list all roles if we want to be safe against future roles
    // where: {
    //   role: {
    //     in: ['ADMIN', 'DELIVERY_BOY', 'WAITER', 'CHEF', 'RECEPTIONIST', 'USER'] 
    //   }
    // },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      profileImage: true,
      idCardImage: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  return sendSuccess(res, staff);
});

// Update User (Admin)
export const updateUser = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { name, email, phone, role, password, profileImage, idCardImage } = req.body;

  const data = { name, email, phone, role, profileImage, idCardImage };
  
  if (password) {
    data.password = await bcrypt.hash(password, 12);
  }

  const user = await prisma.user.update({
    where: { id },
    data,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      profileImage: true,
      idCardImage: true,
      createdAt: true,
    }
  });

  return sendSuccess(res, user);
});

// Delete User (Admin)
export const deleteUser = catchAsync(async (req, res) => {
  const { id } = req.params;

  await prisma.user.delete({
    where: { id }
  });

  return sendSuccess(res, { message: 'User deleted successfully' });
});
