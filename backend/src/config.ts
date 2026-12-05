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
  return { port, origin, databaseUrl: required('DATABASE_URL'), redisUrl: required('REDIS_URL'),
    jwtSecret, jwtIssuer: required('JWT_ISSUER'), jwtAudience: required('JWT_AUDIENCE'), uploadDir: required('UPLOAD_DIR') };
}
