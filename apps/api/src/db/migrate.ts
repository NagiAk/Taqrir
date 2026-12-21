import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql from 'mysql2/promise';
import { fileURLToPath } from 'node:url';
import { syncBuiltinTemplates } from '../templates/sync-builtin.js';
import * as schema from './schema.js';

const migrationsFolder = fileURLToPath(
  new URL('../../drizzle', import.meta.url),
);
const pool = mysql.createPool({ uri: process.env.DATABASE_URL! });
try {
  const db = drizzle(pool, { schema, mode: 'default' });
  await migrate(db, { migrationsFolder });
  console.log('Migrations applied');
  const changes = await syncBuiltinTemplates(db);
  console.log(
    changes.length
      ? `Built-in templates published: ${changes.join(', ')}`
      : 'Built-in templates up to date',
  );
} finally {
  await pool.end();
}
