require('dotenv').config();

const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');

const config = require('./config');
const routes = require('./routes');
const { errorHandler, notFound } = require('./middlewares/errorHandler');
const { initializeSocket } = require('./socket/socketHandler');
const prisma = require('./config/database');

const app = express();
const server = http.createServer(app);

// Initialize Socket.io
const io = new Server(server, {
  cors: {
    origin: config.cors.origins,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

// Make io accessible to routes
app.set('io', io);

// Initialize socket handlers
initializeSocket(io);

// Middleware
app.use(cors({
  origin: config.cors.origins,
  credentials: true,
}));
// Increase body limit for base64 image uploads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Request logging in development
if (config.nodeEnv === 'development') {
  app.use((req, res, next) => {
    console.log(`${req.method} ${req.originalUrl}`);
    next();
  });
}

// API routes
app.use('/api/v1', routes);

// Root route
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Grill-X API Server',
    version: '1.0.0',
    endpoints: {
      health: '/api/v1/health',
      auth: '/api/v1/auth',
      products: '/api/v1/products',
      orders: '/api/v1/orders',
      inventory: '/api/v1/inventory',
    },
  });
});

// Error handling
app.use(notFound);
app.use(errorHandler);

// Graceful shutdown
const gracefulShutdown = async () => {
  console.log('\n🔄 Shutting down gracefully...');
  await prisma.$disconnect();
  server.close(() => {
    console.log('👋 Server closed');
    process.exit(0);
  });
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

// Start server
const PORT = config.port;

server.listen(PORT, () => {
  console.log(`
🚀 Grill-X Server is running!

   📡 REST API:    http://localhost:${PORT}/api/v1
   🔌 Socket.io:   http://localhost:${PORT}
   🌍 Environment: ${config.nodeEnv}

   Available Endpoints:
   ├── GET  /api/v1/health
   ├── POST /api/v1/auth/register
   ├── POST /api/v1/auth/login
   ├── GET  /api/v1/products
   ├── GET  /api/v1/orders
   └── GET  /api/v1/inventory
  `);
});
