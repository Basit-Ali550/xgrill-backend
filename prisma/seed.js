const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting seed...');

  // Create admin user
  const adminPassword = await bcrypt.hash('admin123', 12);
  const existingAdmin = await prisma.user.findUnique({ where: { email: 'admin@grillx.com' } });
  
  if (!existingAdmin) {
    const admin = await prisma.user.create({
      data: {
        email: 'admin@grillx.com',
        password: adminPassword,
        name: 'Admin User',
        phone: '+923001234567',
        role: 'ADMIN',
      },
    });
    console.log('✅ Admin user created:', admin.email);
  } else {
    console.log('✅ Admin user already exists:', existingAdmin.email);
  }

  // Create test user
  const userPassword = await bcrypt.hash('user123', 12);
  const existingUser = await prisma.user.findUnique({ where: { email: 'user@grillx.com' } });
  
  if (!existingUser) {
    const user = await prisma.user.create({
      data: {
        email: 'user@grillx.com',
        password: userPassword,
        name: 'Test User',
        phone: '+923009876543',
        role: 'USER',
      },
    });
    console.log('✅ Test user created:', user.email);
  } else {
    console.log('✅ Test user already exists:', existingUser.email);
  }

  // Create sample products
  const products = [
    {
      name: 'Chicken Burger',
      description: 'Juicy grilled chicken patty with fresh lettuce, tomato, and special sauce',
      price: 450,
      category: 'Burgers',
      image: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=400',
    },
    {
      name: 'Beef Burger',
      description: 'Premium beef patty with cheese, pickles, and house mayo',
      price: 550,
      category: 'Burgers',
      image: 'https://images.unsplash.com/photo-1553979459-d2229ba7433b?w=400',
    },
    {
      name: 'Chicken Wings (6 pcs)',
      description: 'Crispy fried wings with your choice of sauce',
      price: 350,
      category: 'Appetizers',
      image: 'https://images.unsplash.com/photo-1527477396000-e27163b481c2?w=400',
    },
    {
      name: 'Loaded Fries',
      description: 'Crispy fries topped with cheese sauce and jalapeños',
      price: 300,
      category: 'Sides',
      image: 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?w=400',
    },
    {
      name: 'Grilled Steak',
      description: '300g premium beef steak grilled to perfection',
      price: 1200,
      category: 'Grills',
      image: 'https://images.unsplash.com/photo-1600891964092-4316c288032e?w=400',
    },
    {
      name: 'BBQ Platter',
      description: 'Mixed grill with seekh kebab, tikka, and wings',
      price: 1500,
      category: 'Grills',
      image: 'https://images.unsplash.com/photo-1544025162-d76694265947?w=400',
    },
    {
      name: 'Fresh Juice',
      description: 'Your choice of orange, mango, or watermelon',
      price: 150,
      category: 'Beverages',
      image: 'https://images.unsplash.com/photo-1534353473418-4cfa6c56fd38?w=400',
    },
    {
      name: 'Soft Drink',
      description: 'Coca Cola, Sprite, or Fanta',
      price: 80,
      category: 'Beverages',
      image: 'https://images.unsplash.com/photo-1581636625402-29b2a704ef13?w=400',
    },
  ];

  // Check if products exist
  const existingProducts = await prisma.product.count();
  
  if (existingProducts === 0) {
    for (const product of products) {
      const created = await prisma.product.create({
        data: {
          ...product,
          inventory: {
            create: {
              quantity: Math.floor(Math.random() * 50) + 20,
              lowStockThreshold: 10,
            },
          },
        },
      });
      console.log(`✅ Product created: ${created.name}`);
    }
  } else {
    console.log(`✅ ${existingProducts} products already exist`);
  }

  console.log('\n🎉 Seed completed successfully!');
  console.log('\n📝 Login credentials:');
  console.log('   Admin: admin@grillx.com / admin123');
  console.log('   User:  user@grillx.com / user123\n');
}

main()
  .catch((e) => {
    console.error('❌ Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
