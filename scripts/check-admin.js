const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const bcrypt = require('bcryptjs');

async function main() {
  const email = 'admin@grillx.com';
  const password = 'admin123';

  // Check if user exists
  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    console.log(`User ${email} found.`);
    // specific check: verify password
    const isMatch = await bcrypt.compare(password, existingUser.password);
    if (isMatch) {
        console.log('Password is correct.');
    } else {
        console.log('Password mismatch. Updating password...');
        const hashedPassword = await bcrypt.hash(password, 10);
        await prisma.user.update({
            where: { email },
            data: { password: hashedPassword }
        });
        console.log('Password updated successfully.');
    }
    
    // Check role
    if (existingUser.role !== 'ADMIN') {
        console.log(`User role is ${existingUser.role}. Updating to ADMIN...`);
        await prisma.user.update({
            where: { email },
            data: { role: 'ADMIN' }
        });
        console.log('Role updated to ADMIN.');
    }

  } else {
    console.log(`User ${email} NOT found. Creating...`);
    const hashedPassword = await bcrypt.hash(password, 10);
    await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        name: 'Admin User',
        role: 'ADMIN',
      },
    });
    console.log(`User ${email} created successfully with password ${password}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
