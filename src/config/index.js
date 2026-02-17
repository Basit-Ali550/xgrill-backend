import 'dotenv/config';

export default {
  port: process.env.PORT || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwt: {
    secret: process.env.JWT_SECRET || 'fallback-secret-key',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },
  cors: {
    origins: [
      process.env.ADMIN_URL || 'http://localhost:3000',
      process.env.MOBILE_URL || 'http://localhost:19006',
      'http://localhost:8081',
      'http://192.168.10.2:8081',
      'http://192.168.10.2:19000',
      'http://192.168.10.2:19006',
      'exp://192.168.10.2:19000',
      'http://192.168.2.165:8081',
      'http://192.168.2.165:19000',
      'http://192.168.2.165:19006',
      'exp://192.168.2.165:19000',
      'http://192.168.100.133:8081',
      'http://192.168.100.133:19000',
      'http://192.168.100.133:19006',
      'exp://192.168.100.133:19000',
    ],
  },
};
