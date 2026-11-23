//Runs 01_schema.sql via Node (no psql PATH issues)
import fs from 'fs';
import path from 'path';
import { pool } from '../config/db';

async function initDb() {
    const schemaPath = path.join(__dirname, '../models/sql/01_schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf-8');

    try {
        await pool.query(sql);
        console.log('Database schema initialized successfully.');
    } finally {
        await pool.end();
    }
}

initDb().catch((err) => {
    console.error('Schema initialization failed:', err);
    process.exit(1);
});