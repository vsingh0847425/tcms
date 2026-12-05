export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const required = (name: string) => {
    const value = env[name];
    if (!value || value.includes('REPLACE_')) throw new Error(`Configure ${name}`);
    return value;
  };
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const jwtSecret = required('JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  const origin = new URL(required('CORS_ORIGIN')).origin;
  const proxy=env.TRUST_PROXY??'false';
  if(!['false','loopback'].includes(proxy))throw new Error('TRUST_PROXY must be false or loopback');
  const cacheNamespace=env.CACHE_NAMESPACE??'tcms';
  if(!/^[a-zA-Z0-9_-]{1,80}$/.test(cacheNamespace))throw new Error('Invalid CACHE_NAMESPACE');
  const serve=env.SERVE_FRONTEND??'false';
  if(!['true','false'].includes(serve))throw new Error('SERVE_FRONTEND must be true or false');
  return { port, origin, databaseUrl: required('DATABASE_URL'), redisUrl: required('REDIS_URL'),
    jwtSecret, jwtIssuer: required('JWT_ISSUER'), jwtAudience: required('JWT_AUDIENCE'), uploadDir: required('UPLOAD_DIR'),
    serveFrontend:serve==='true',trustProxy:proxy==='loopback',cacheNamespace };
}
