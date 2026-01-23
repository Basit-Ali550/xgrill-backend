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
            brand: true,
            unitType: true,
            basePrice: true,
            image: true,
            isActive: true,
            createdAt: true,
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

// Create inventory item (this creates a product marked as inventory-only)
const createInventoryItem = async (req, res, next) => {
  try {
    const {
      name,
      category,
      brand,
      unitType,
      size,
      basePrice,
      quantity,
      lowStockThreshold,
      expiryDate,
      isActive = true,
    } = req.body;

    // Create product with isInventoryOnly = true
    const product = await prisma.product.create({
      data: {
        name,
        category,
        brand,
        unitType,
        basePrice: parseFloat(basePrice) || 0,
        isActive,
        isInventoryOnly: true, // This ensures it doesn't show in products page
        inventory: {
          create: {
            quantity: quantity ? parseFloat(quantity) : 0,
            lowStockThreshold: lowStockThreshold ? parseFloat(lowStockThreshold) : 10,
            expiryDate: expiryDate ? new Date(expiryDate) : null,
          },
        },
        // Store size in variants if provided
        ...(size && {
          variants: {
            create: {
              size,
              price: parseFloat(basePrice) || 0,
              isDefault: true,
            },
          },
        }),
      },
      include: {
        inventory: true,
        variants: true,
      },
    });

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('inventory_added', product);
    }

    res.status(201).json({
      success: true,
      message: 'Inventory item created successfully.',
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// Get low stock items
const getLowStock = async (req, res, next) => {
  try {
    const lowStockItems = await prisma.$queryRaw`
      SELECT i.*, p.name, p.category, p."basePrice" as price, p.image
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

// Delete inventory item and its associated product
const deleteInventoryItem = async (req, res, next) => {
  try {
    const { id } = req.params;

    // Get inventory item to find productId
    const inventory = await prisma.inventory.findUnique({
      where: { id },
      include: { product: true },
    });

    if (!inventory) {
      return res.status(404).json({
        success: false,
        message: 'Inventory item not found.',
      });
    }

    // Delete the product (this will cascade delete inventory due to relation)
    await prisma.product.delete({
      where: { id: inventory.productId },
    });

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('inventory_deleted', { id, productId: inventory.productId });
    }

    res.json({
      success: true,
      message: 'Inventory item deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllInventory,
  createInventoryItem,
  getLowStock,
  updateInventory,
  adjustInventory,
  deleteInventoryItem,
};
