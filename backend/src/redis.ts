import { createClient } from 'redis';
export function connectableRedis(url: string) {
  return createClient({ url, socket: { connectTimeout: 5000, reconnectStrategy: false } });
}
