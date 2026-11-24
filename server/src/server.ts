import app from './app';
import { config } from './config/env';
import { pool } from './config/db';
import { purgeRejectedUsers } from './controllers/admin.controller';

async function start() {
  // Fail fast with a clear message if PostgreSQL isn't reachable
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    console.error('❌ Could not connect to PostgreSQL. Check DATABASE_URL in server/.env');
    console.error(`   ${(err as Error).message}`);
    process.exit(1);
  }

  purgeRejectedUsers().catch((e) => console.error('Purge failed:', e.message));
  setInterval(() => purgeRejectedUsers().catch(() => undefined), 24 * 3600 * 1000).unref();

  const server = app.listen(config.port, () => {
    console.log(`===============================================`);
    console.log(`🚀 Express server running on port: ${config.port}`);
    console.log(`📡 Environment: ${config.nodeEnv}`);
    console.log(`🗄  Database: connected`);
    console.log(`🔗 Health check: http://localhost:${config.port}/api/health`);
    console.log(`🌐 Allowed Client URL: ${config.clientUrl}`);
    console.log(`===============================================`);
  });

  // Handle graceful shutdown
  process.on('SIGTERM', () => {
    console.log('SIGTERM signal received. Closing HTTP server...');
    server.close(() => {
      pool.end().finally(() => console.log('HTTP server closed.'));
    });
  });
}

start();
