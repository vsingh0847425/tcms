import {readiness} from './readiness.js';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { ErrorRequestHandler } from 'express';
import { phase3, type Dependencies } from './phase3.js';
import { ApiError } from './security.js';
import {mountDocumentation,mountFrontend} from './delivery.js';

export function createApp(origin: string, dependencies?: Dependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy',dependencies?.config.trustProxy?'loopback':false);
  app.use(helmet({contentSecurityPolicy:{directives:{upgradeInsecureRequests:null}}}));
  app.use(cors({ origin, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }));
  app.use((_req, res, next) => { res.locals.requestId = randomUUID(); res.setHeader('X-Request-Id', res.locals.requestId); next(); });
  app.use(express.json({ limit: '1mb' }));
  // Liveness is deliberately independent of database/cache health.
  app.get('/api/health', (_req, res) => { res.json({ status: 'ok' }); });
  if(dependencies){const probe=readiness(dependencies);app.get('/api/ready',async(_req,res)=>{const ready=await probe(res.locals.requestId);res.setHeader('Cache-Control','no-store');res.status(ready?200:503).json({status:ready?'ready':'unavailable'});});}
  mountDocumentation(app);
  if (dependencies) app.use('/api', phase3(dependencies));
  if(dependencies?.config.serveFrontend)mountFrontend(app);
  app.use((_req, res) => { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found', details: [], requestId: res.locals.requestId } }); });
  const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: [], requestId: res.locals.requestId } }); return;
    }
    if (err?.code === '23505') {
      res.status(409).json({ error: { code: 'ALREADY_EXISTS', message: 'This account or membership already exists.', details: [], requestId: res.locals.requestId } }); return;
    }
    if (Array.isArray(err?.errors) && [400, 404, 405, 413, 415].includes(err.status)) {
      res.status(err.status).json({ error: { code: 'INVALID_REQUEST', message: 'The request does not match the API contract.', details: err.errors.map((e: { path: string; message: string }) => ({ field: e.path ?? '', message: e.message })), requestId: res.locals.requestId } }); return;
    }
    const malformed = err instanceof SyntaxError;
    const tooLarge = err?.type === 'entity.too.large';
    res.status(tooLarge ? 413 : malformed ? 400 : 500).json({ error: {
      code: tooLarge ? 'BODY_TOO_LARGE' : malformed ? 'INVALID_JSON' : 'INTERNAL_ERROR',
      message: tooLarge ? 'Request body too large' : malformed ? 'Invalid JSON' : 'Unexpected server error',
      details: [], requestId: res.locals.requestId,
    } });
  };
  app.use(handleError);
  return app;
}
