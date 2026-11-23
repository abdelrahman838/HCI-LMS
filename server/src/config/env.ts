import path from 'path';
import dotenv from 'dotenv';
dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';

if (!process.env.JWT_SECRET && nodeEnv === 'production') {
  throw new Error('JWT_SECRET must be set in production');
}

export const config = {
  port: process.env.PORT ? parseInt(process.env.PORT, 10) : 5000,
  nodeEnv,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:4200',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-insecure-secret',
  // Where POST /api/uploads stores files; served at /uploads/<name>
  uploadDir: process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'),
};
