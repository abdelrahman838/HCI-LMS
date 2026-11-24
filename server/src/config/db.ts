//Shared pg Pool & transaction helper
import { Pool, PoolClient, QueryResult, QueryResultRow, types } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

// DATE columns stay "yyyy-mm-dd" — as JS Dates they shift a day when serialised to UTC
types.setTypeParser(types.builtins.DATE, (v) => v);

export const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30000,
});

export const query = <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
): Promise<QueryResult<T>> => pool.query<T>(text, params);

export const getClient = (): Promise<PoolClient> => pool.connect();