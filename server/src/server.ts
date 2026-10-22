import app from './app';
import { config } from './config/env';

const server = app.listen(config.port, () => {
  console.log(`===============================================`);
  console.log(`🚀 Express server running on port: ${config.port}`);
  console.log(`📡 Environment: ${config.nodeEnv}`);
  console.log(`🔗 Health check: http://localhost:${config.port}/api/health`);
  console.log(`🌐 Allowed Client URL: ${config.clientUrl}`);
  console.log(`===============================================`);
});

// Handle graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received. Closing HTTP server...');
  server.close(() => {
    console.log('HTTP server closed.');
  });
});
