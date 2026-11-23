// DEV ONLY: drops every table in the database from DATABASE_URL.
// `npm run db:reset` then re-applies the schema and the seed data.
import { Client } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

async function reset() {
    if (process.env.NODE_ENV === 'production') throw new Error('Refusing to reset a production database');
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
        await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
        console.log('Database wiped.');
    } finally {
        await client.end();
    }
}

reset().catch((err) => {
    console.error('Reset failed:', err.message);
    process.exit(1);
});
