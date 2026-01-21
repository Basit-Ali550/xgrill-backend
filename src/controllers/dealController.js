const prisma = require('../config/database');

// Get all deals
const getAllDeals = async (req, res, next) => {
  try {
    const { active } = req.query;

    const where = {};
    if (active !== undefined) {
      where.isActive = active === 'true';
    }

    const deals = await prisma.deal.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: deals,
    });
  } catch (error) {
    next(error);
  }
};

// Get single deal
const getDeal = async (req, res, next) => {
  try {
    const { id } = req.params;

    const deal = await prisma.deal.findUnique({
      where: { id },
    });

    if (!deal) {
      return res.status(404).json({
        success: false,
        message: 'Deal not found.',
      });
    }

    res.json({
      success: true,
      data: deal,
    });
  } catch (error) {
    next(error);
  }
};

// Create deal (Admin only)
const createDeal = async (req, res, next) => {
  try {
    const { 
      name, 
      description, 
      image, 
      originalPrice,
      dealPrice,
      products,
      isActive,
      validFrom,
      validUntil
    } = req.body;

    const deal = await prisma.deal.create({
      data: {
        name,
        description,
        image,
        originalPrice: parseFloat(originalPrice) || 0,
        dealPrice: parseFloat(dealPrice) || 0,
        products: products || [],
        isActive: isActive !== undefined ? isActive : true,
        validFrom: validFrom ? new Date(validFrom) : null,
        validUntil: validUntil ? new Date(validUntil) : null,
      },
    });

    // Emit socket event for new deal
    const io = req.app.get('io');
    if (io) {
      io.emit('deal_added', deal);
    }

    res.status(201).json({
      success: true,
      message: 'Deal created successfully.',
      data: deal,
    });
  } catch (error) {
    next(error);
  }
};

// Update deal (Admin only)
const updateDeal = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { 
      name, 
      description, 
      image, 
      originalPrice,
      dealPrice,
      products,
      isActive,
      validFrom,
      validUntil
    } = req.body;

    const updateData = {
      name,
      description,
      image,
      isActive,
    };

    if (originalPrice !== undefined) {
      updateData.originalPrice = parseFloat(originalPrice);
    }
    if (dealPrice !== undefined) {
      updateData.dealPrice = parseFloat(dealPrice);
    }
    if (products !== undefined) {
      updateData.products = products;
    }
    if (validFrom !== undefined) {
      updateData.validFrom = validFrom ? new Date(validFrom) : null;
    }
    if (validUntil !== undefined) {
      updateData.validUntil = validUntil ? new Date(validUntil) : null;
    }

    const deal = await prisma.deal.update({
      where: { id },
      data: updateData,
    });

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('deal_updated', deal);
    }

    res.json({
      success: true,
      message: 'Deal updated successfully.',
      data: deal,
    });
  } catch (error) {
    next(error);
  }
};

// Delete deal (Admin only)
const deleteDeal = async (req, res, next) => {
  try {
    const { id } = req.params;

    await prisma.deal.delete({
      where: { id },
    });

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('deal_deleted', { id });
    }

    res.json({
      success: true,
      message: 'Deal deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllDeals,
  getDeal,
  createDeal,
  updateDeal,
  deleteDeal,
};
