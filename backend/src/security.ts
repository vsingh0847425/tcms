import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { SignJWT, jwtVerify } from 'jose';
import type { readConfig } from './config.js';

const scrypt = promisify(scryptCallback);
export type Config = ReturnType<typeof readConfig>;
export type Role = 'admin' | 'test-lead' | 'tester' | 'read-only';
export type Principal = { id: string; role: Role; authVersion: number };
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64) as Buffer;
  return `scrypt$16384$8$1$${salt}$${key.toString('hex')}`;
}
export async function verifyPassword(password: string, hash: string) {
  const [algorithm, n, r, p, salt, hex] = hash.split('$');
  if (algorithm !== 'scrypt' || n !== '16384' || r !== '8' || p !== '1' || !salt || !/^[a-f0-9]{128}$/.test(hex ?? '')) return false;
  const key = await scrypt(password, salt, 64) as Buffer;
  return timingSafeEqual(key, Buffer.from(hex, 'hex'));
}
export async function issueToken(user: Principal, config: Config) {
  return new SignJWT({ role: user.role, authVersion: user.authVersion })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).setSubject(user.id)
    .setIssuer(config.jwtIssuer).setAudience(config.jwtAudience).setIssuedAt().setExpirationTime('15m')
    .sign(new TextEncoder().encode(config.jwtSecret));
}
export async function decodeToken(header: string | undefined, config: Config): Promise<Principal> {
  if (!header?.startsWith('Bearer ')) throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in.');
  try {
    const { payload } = await jwtVerify(header.slice(7), new TextEncoder().encode(config.jwtSecret), {
      algorithms: ['HS256'], issuer: config.jwtIssuer, audience: config.jwtAudience, requiredClaims: ['sub', 'exp', 'iat'],
    });
    if (typeof payload.sub !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.sub) || !Number.isInteger(payload.authVersion)
      || !['admin', 'test-lead', 'tester', 'read-only'].includes(String(payload.role))) throw new Error();
    return { id: payload.sub, role: payload.role as Role, authVersion: payload.authVersion as number };
  } catch { throw new ApiError(401, 'UNAUTHENTICATED', 'Your session is invalid or expired.'); }
}
