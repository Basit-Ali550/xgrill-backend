import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import { sendSuccess, sendCreated, sendNotFound } from '../utils/responseHelper.js';
import { emit } from '../utils/socketEmitter.js';

// Get all deals
export const getAllDeals = catchAsync(async (req, res) => {
  const { active } = req.query;

  const where = {};
  if (active !== undefined) {
    where.isActive = active === 'true';
  }

  const deals = await prisma.deal.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  });

  // Fetch product details for each deal
  const dealsWithProducts = await Promise.all(
    deals.map(async (deal) => {
      if (deal.products && deal.products.length > 0) {
        const productDetails = await prisma.product.findMany({
          where: { id: { in: deal.products } },
          select: { id: true, name: true, image: true, basePrice: true, category: true },
        });
        return { ...deal, productDetails };
      }
      return { ...deal, productDetails: [] };
    })
  );

  return sendSuccess(res, dealsWithProducts);
});

// Get single deal
export const getDeal = catchAsync(async (req, res) => {
  const { id } = req.params;

  const deal = await prisma.deal.findUnique({ where: { id } });

  if (!deal) return sendNotFound(res, 'Deal');

  return sendSuccess(res, deal);
});

// Create deal
export const createDeal = catchAsync(async (req, res) => {
  const { name, description, image, originalPrice, dealPrice, products, isActive, validFrom, validUntil } = req.body;

  const deal = await prisma.deal.create({
    data: {
      name, description, image,
      originalPrice: parseFloat(originalPrice) || 0,
      dealPrice: parseFloat(dealPrice) || 0,
      products: products || [],
      isActive: isActive !== undefined ? isActive : true,
      validFrom: validFrom ? new Date(validFrom) : null,
      validUntil: validUntil ? new Date(validUntil) : null,
    },
  });

  emit(req, 'deal_added', deal);

  return sendCreated(res, deal, 'Deal created successfully.');
});

// Update deal
export const updateDeal = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { name, description, image, originalPrice, dealPrice, products, isActive, validFrom, validUntil } = req.body;

  const updateData = { name, description, image, isActive };

  if (originalPrice !== undefined) updateData.originalPrice = parseFloat(originalPrice);
  if (dealPrice !== undefined) updateData.dealPrice = parseFloat(dealPrice);
  if (products !== undefined) updateData.products = products;
  if (validFrom !== undefined) updateData.validFrom = validFrom ? new Date(validFrom) : null;
  if (validUntil !== undefined) updateData.validUntil = validUntil ? new Date(validUntil) : null;

  const deal = await prisma.deal.update({
    where: { id },
    data: updateData,
  });

  emit(req, 'deal_updated', deal);

  return sendSuccess(res, deal, 'Deal updated successfully.');
});

// Delete deal
export const deleteDeal = catchAsync(async (req, res) => {
  const { id } = req.params;

  await prisma.deal.delete({ where: { id } });

  emit(req, 'deal_deleted', { id });

  return sendSuccess(res, null, 'Deal deleted successfully.');
});
