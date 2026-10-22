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
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(requestLogger);

// API Routes
app.use('/api', apiRoutes);

// Root Fallback Route
app.get('/', (req, res) => {
  res.json({
    name: 'HCI Project Express API',
    version: '1.0.0',
    endpoints: {
      health: '/api/health'
    }
  });
});

// Error handling
app.use(errorHandler);

export default app;
