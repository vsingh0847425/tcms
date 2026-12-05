import {startScheduler} from './schedules.js';
import { Pool } from 'pg';
import { connectableRedis } from './redis.js';
import { createApp } from './app.js';
import { readConfig } from './config.js';

const config = readConfig();
const pool = new Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000 });
const redis = connectableRedis(config.redisUrl);
redis.on('error', () => console.error('Redis connection error'));
try {
  await pool.query('SELECT 1');
  await redis.connect();
  await redis.ping();
} catch {
  console.error('Required services unavailable. Run npm run check:services.');
  await pool.end();
  if (redis.isOpen) redis.destroy();
  process.exit(1);
}
const server = createApp(config.origin, { pool, redis, config,
  ratePrefix:`${config.cacheNamespace}:rate:`,cachePrefix:config.cacheNamespace,
  ...(process.env.NODE_ENV === 'test' && process.env.TEST_DATABASE_NAME ? {ratePrefix: `${process.env.TEST_DATABASE_NAME}:rate:`,cachePrefix: process.env.TEST_DATABASE_NAME} : {}),
}).listen(config.port, '127.0.0.1', () => {
  console.log(`API listening at http://127.0.0.1:${config.port}`);
});
const stopScheduler=process.env.NODE_ENV==='test'?async()=>{}:startScheduler(pool);
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close(async () => { await stopScheduler(); await pool.end(); if (redis.isOpen) await redis.quit(); });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
