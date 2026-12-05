import { randomBytes } from 'node:crypto';
import { access, writeFile, chmod } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';
try { await access('.env'); console.log('Existing .env retained.'); process.exit(0); } catch {}
const ownerPassword = randomBytes(24).toString('hex');
const appPassword = randomBytes(24).toString('hex');
const client = new pg.Client({ host: resolve('.local/pg-socket'), port: 55432, user: 'tcms_bootstrap', database: 'postgres' });
await client.connect();
try {
  // Generated hexadecimal values only; no user text is interpolated into SQL.
  await client.query(`CREATE ROLE tcms_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${ownerPassword}'`);
  await client.query(`CREATE ROLE tcms_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}'`);
  await client.query('CREATE DATABASE tcms_dev OWNER tcms_owner');
  await client.query('REVOKE ALL ON DATABASE tcms_dev FROM PUBLIC');
  await client.query('GRANT CONNECT ON DATABASE tcms_dev TO tcms_owner, tcms_app');
} finally { await client.end(); }
await writeFile('.env', [
  'NODE_ENV=development', 'PORT=3000', 'CORS_ORIGIN=http://127.0.0.1:5173',
  `DATABASE_URL=postgresql://tcms_app:${appPassword}@127.0.0.1:55432/tcms_dev`,
  `MIGRATION_DATABASE_URL=postgresql://tcms_owner:${ownerPassword}@127.0.0.1:55432/tcms_dev`,
  'REDIS_URL=redis://127.0.0.1:56379', `JWT_SECRET=${randomBytes(48).toString('hex')}`,
  'JWT_ISSUER=tcms-api', 'JWT_AUDIENCE=tcms-web',
  'UPLOAD_DIR=/tmp/tcms-private-uploads', 'ALLOW_DEMO_SEED=true',
  `DEMO_PASSWORD=${randomBytes(18).toString('base64url')}`, '',
].join('\n'), { mode: 0o600, flag: 'wx' });
await chmod('.env', 0o600);
console.log('Created local .env with generated credentials (not printed).');
