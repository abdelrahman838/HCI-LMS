// Creates the database (if missing) and runs every models/sql/*.sql file in order.
// All SQL files are idempotent, so this is safe to run again after pulling changes.
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

async function ensureDatabaseExists(connectionString: string) {
    const url = new URL(connectionString);
    const dbName = decodeURIComponent(url.pathname.replace(/^\//, ''));
    if (!dbName) throw new Error('DATABASE_URL must include a database name');

    url.pathname = '/postgres';
    const admin = new Client({ connectionString: url.toString() });
    await admin.connect();
    try {
        const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
        if (exists.rowCount === 0) {
            await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
            console.log(`Created database "${dbName}".`);
        }
    } finally {
        await admin.end();
    }
}

async function initDb() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
        throw new Error('DATABASE_URL is not set — copy server/.env.example to server/.env and fill it in');
    }

    await ensureDatabaseExists(connectionString);

    const sqlDir = path.join(__dirname, '../models/sql');
    const files = fs.readdirSync(sqlDir).filter((f) => f.endsWith('.sql')).sort();

    const client = new Client({ connectionString });
    await client.connect();
    try {
        for (const file of files) {
            const sql = fs.readFileSync(path.join(sqlDir, file), 'utf-8');
            await client.query(sql);
            console.log(`Applied ${file}`);
        }
        console.log('Database schema initialized successfully.');
    } finally {
        await client.end();
    }
}

initDb().catch((err) => {
    console.error('Schema initialization failed:', err);
    process.exit(1);
});
