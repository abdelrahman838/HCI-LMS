import express, { Application } from 'express';
import cors from 'cors';
import { config } from './config/env';
import { requestLogger } from './middlewares/logger';
import { errorHandler } from './middlewares/errorHandler';
import apiRoutes from './routes';

const app: Application = express();

// Middlewares
app.use(cors({
  origin: config.clientUrl,
  credentials: true
}));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(requestLogger);

// Uploaded files (POST /api/uploads) are served from /uploads/<file>
app.use('/uploads', express.static(config.uploadDir, { fallthrough: false, index: false }));

// API Routes
app.use('/api', apiRoutes);

// Root Fallback Route
app.get('/', (req, res) => {
  res.json({
    name: 'HCI Project Express API',
    version: '1.0.0',
    endpoints: {
      health: '/api/health',
      docs: 'See docs/api-endpoints.md in the repository'
    }
  });
});

// Error handling
app.use(errorHandler);

export default app;
