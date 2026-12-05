import pg from 'pg';
import { createClient } from 'redis';
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
const redis = createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 5000, reconnectStrategy: false } });
redis.on('error', () => {});
try {
  await db.connect();
  const { rows } = await db.query('SELECT current_user AS role, count(*)::int AS projects FROM projects');
  await redis.connect();
  console.log({ postgres: 'connected', runtimeRole: rows[0].role, projects: rows[0].projects, redis: await redis.ping() });
} finally { await db.end(); if (redis.isOpen) redis.destroy(); }
