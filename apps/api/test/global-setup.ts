import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql from 'mysql2/promise';
import * as schema from '../src/db/schema.js';
import { syncBuiltinTemplates } from '../src/templates/sync-builtin.js';
import { loadTestEnv } from './env.js';

/** Migrates taqrir_test, empties every table, then loads the built-in templates. */
export default async function setup() {
  loadTestEnv();
  const pool = mysql.createPool({
    uri: process.env.DATABASE_URL!,
    multipleStatements: true,
  });
  try {
    await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'taqrir_test' AND table_name <> '__drizzle_migrations'",
    );
    const truncates = rows.map((r) => `TRUNCATE TABLE \`${r.t}\`;`).join('');
    await pool.query(
      `SET FOREIGN_KEY_CHECKS=0;${truncates}SET FOREIGN_KEY_CHECKS=1;`,
    );
    await syncBuiltinTemplates(drizzle(pool, { schema, mode: 'default' }));
  } finally {
    await pool.end();
  }
}
