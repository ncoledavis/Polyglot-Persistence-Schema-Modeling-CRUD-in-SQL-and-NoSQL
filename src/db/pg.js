import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { config } from '../config.js';

export const pool = new pg.Pool({ connectionString: config.pgUrl, max: 10 });

// Idle clients can emit errors (e.g. server restart). Without a handler Node would crash.
pool.on('error', (err) => console.error('[pg] idle client error:', err.message));

/** All SQL goes through here: text and values are always separate (parameterized). */
export async function query(text, values = []) {
  if (config.logSql) console.log('[sql]', text.replace(/\s+/g, ' ').trim(), JSON.stringify(values, (_k, v) => (typeof v === 'string' && v.length > 80 ? v.slice(0, 80) + '...' : v)));
  return pool.query(text, values);
}

export const closePg = () => pool.end();

/** Applies db/schema.sql. Every statement is IF NOT EXISTS, so it is safe on each start. */
export async function initSchema() {
  const sql = await readFile(new URL('../../db/schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}
