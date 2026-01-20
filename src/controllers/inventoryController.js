const prisma = require('../config/database');

// Get all inventory
const getAllInventory = async (req, res, next) => {
  try {
    const inventory = await prisma.inventory.findMany({
      include: {
        product: {
          select: {
            id: true,
            name: true,
            category: true,
            price: true,
            image: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.json({
      success: true,
      data: inventory,
    });
  } catch (error) {
    next(error);
  }
};

// Get low stock items
const getLowStock = async (req, res, next) => {
  try {
    const lowStockItems = await prisma.$queryRaw`
      SELECT i.*, p.name, p.category, p.price, p.image
      FROM inventory i
      JOIN products p ON i."productId" = p.id
      WHERE i.quantity <= i."lowStockThreshold"
    `;

    res.json({
      success: true,
      data: lowStockItems,
    });
  } catch (error) {
    next(error);
  }
};

// Update inventory quantity
const updateInventory = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { quantity, lowStockThreshold } = req.body;

    const inventory = await prisma.inventory.update({
      where: { id },
      data: {
        quantity: quantity !== undefined ? parseInt(quantity) : undefined,
        lowStockThreshold: lowStockThreshold !== undefined ? parseInt(lowStockThreshold) : undefined,
      },
      include: {
        product: true,
      },
    });

    const io = req.app.get('io');
    if (io) {
      // Emit inventory update
      io.emit('inventory_update', inventory);

      // Check for low stock alert
      if (inventory.quantity <= inventory.lowStockThreshold) {
        io.emit('low_stock_alert', {
          productId: inventory.productId,
          productName: inventory.product.name,
          quantity: inventory.quantity,
          threshold: inventory.lowStockThreshold,
        });
      }
    }

    res.json({
      success: true,
      message: 'Inventory updated successfully.',
      data: inventory,
    });
  } catch (error) {
    next(error);
  }
};

// Adjust inventory (add/subtract)
const adjustInventory = async (req, res, next) => {
  try {
    const { productId } = req.params;
    const { adjustment, reason } = req.body; // adjustment can be positive or negative

    const inventory = await prisma.inventory.update({
      where: { productId },
      data: {
        quantity: {
          increment: parseInt(adjustment),
        },
      },
      include: {
        product: true,
      },
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('inventory_update', inventory);

      // Check for low stock alert
      if (inventory.quantity <= inventory.lowStockThreshold) {
        io.emit('low_stock_alert', {
          productId: inventory.productId,
          productName: inventory.product.name,
          quantity: inventory.quantity,
          threshold: inventory.lowStockThreshold,
        });
      }
    }

    res.json({
      success: true,
      message: `Inventory adjusted by ${adjustment}.`,
      data: inventory,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllInventory,
  getLowStock,
  updateInventory,
  adjustInventory,
};
