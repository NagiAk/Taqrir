import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import * as schema from './schema.js';

export const DB = Symbol('DB');
export const DB_POOL = Symbol('DB_POOL');
export type Db = MySql2Database<typeof schema>;

@Global()
@Module({
  providers: [
    {
      provide: DB_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        mysql.createPool({
          uri: config.getOrThrow<string>('DATABASE_URL'),
          connectionLimit: 10,
        }),
    },
    {
      provide: DB,
      inject: [DB_POOL],
      useFactory: (pool: mysql.Pool): Db =>
        drizzle(pool, { schema, mode: 'default' }),
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB_POOL) private readonly pool: mysql.Pool) {}

  async onApplicationShutdown() {
    await this.pool.end();
  }
}
