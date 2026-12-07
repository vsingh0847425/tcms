import {report} from './observability.js';
import {scheduleRoutes} from './schedules.js';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Router, type Request, type Response, type RequestHandler } from 'express';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import type { connectableRedis } from './redis.js';
import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { middleware as validateOpenApi } from 'express-openapi-validator';
import { ApiError, decodeToken, hashPassword, issueToken, verifyPassword, type Principal, type Config } from './security.js';
import { testManagement } from './test-management.js';
import { executionRoutes } from './execution.js';
import multer from 'multer';
import { MAX_FILE_SIZE } from './attachments.js';
import {analyticsRoutes} from './analytics.js';

export type Dependencies = { pool: Pool; redis: ReturnType<typeof connectableRedis>; config: Config; ratePrefix?: string; cachePrefix?: string };
const apiSpec = JSON.parse(readFileSync(new URL('../../docs/models/openapi.json', import.meta.url), 'utf8'));
const safeUser = (u: QueryResultRow) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active, revision: u.revision });
const projectJson = (p: QueryResultRow) => ({ id: p.id, name: p.name, description: p.description, version: p.version, status: p.status,
  revision: p.revision, createdBy: p.created_by, createdAt: p.created_at, updatedAt: p.updated_at });
const manager = (p: Principal) => { if (!['admin', 'test-lead'].includes(p.role)) throw new ApiError(403, 'FORBIDDEN', 'A project manager is required.'); };
const admin = (p: Principal) => { if (p.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'Administrator access is required.'); };
const conflict = () => new ApiError(409, 'REVISION_CONFLICT', 'This record has changed. Reload before saving.');
const pageParams = (req: Request) => ({ page: Number(req.query.page ?? 1), pageSize: Number(req.query.pageSize ?? 25) });

export function phase3({ pool, redis, config, ratePrefix = 'tcms:rate:', cachePrefix = 'tcms' }: Dependencies) {
  const router = Router();
  const limiter = (name: string, limit: number, windowMs: number, authenticated: boolean) => rateLimit({
    limit, windowMs, standardHeaders: 'draft-8', legacyHeaders: false,
    ...(authenticated ? { keyGenerator: (_req: Request, res: Response) => (res.locals.principal as Principal).id } : {}),
    store: new RedisStore({ prefix: `${ratePrefix}${name}:`, sendCommand: (...args: string[]) => redis.sendCommand(args) }),
    passOnStoreError: false,
    logger:{error:error=>report('rate_limit.store_error',name,error),warn:error=>report('rate_limit.warning',name,error)},
    handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.', details: [], requestId: res.locals.requestId } }),
  });
  const wrapLimiter = (name:string,handler: RequestHandler): RequestHandler => (req, res, next) => {
    handler(req,res,err=>{if(err)report('rate_limit.unavailable',name,err,res.locals.requestId);next(err?new ApiError(503,'RATE_LIMIT_UNAVAILABLE','Request limiting is temporarily unavailable.'):undefined);});
  };
  const authLimit = wrapLimiter('auth',limiter('auth', 5, 900_000, false));
  const generalLimit = wrapLimiter('general',limiter('general', 1000, 3_600_000, true));
  const caseLimit = wrapLimiter('testcases',limiter('testcases', 100, 3_600_000, true));
  const executionLimit = wrapLimiter('executions',limiter('executions', 200, 3_600_000, true));
  const analyticsLimit = wrapLimiter('analytics',limiter('analytics', 50, 3_600_000, true));
  const dummyHashPromise = hashPassword(randomUUID());

  async function current(db: Pool | PoolClient, p: Principal) {
    const { rows } = await db.query('SELECT * FROM users WHERE id=$1', [p.id]);
    const user = rows[0];
    if (!user?.active || user.auth_version !== p.authVersion || user.role !== p.role) throw new ApiError(401, 'UNAUTHENTICATED', 'Your session has ended. Please sign in.');
    return user;
  }
  async function scope(db: Pool | PoolClient, p: Principal, id: string, lock = false) {
    const { rows } = await db.query(`SELECT * FROM projects WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
    if (!rows[0]) throw new ApiError(404, 'NOT_FOUND', 'Project not found.');
    if (p.role !== 'admin') {
      const membership = await db.query('SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2', [id, p.id]);
      if (!membership.rowCount) throw new ApiError(404, 'NOT_FOUND', 'Project not found.');
    }
    return rows[0];
  }
  async function transaction<T>(req: Request, res: Response, work: (db: PoolClient, p: Principal) => Promise<T>) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      // Serializes account/membership mutations with all Phase 3 writes. Future writers must use this gate too.
      await db.query("SELECT pg_advisory_xact_lock(hashtext('tcms:authorization'))");
      const p = res.locals.principal as Principal;
      await db.query("SELECT set_config('tcms.actor_id',$1,true)",[p.id]);
      await current(db, p);
      const result = await work(db, p);
      await db.query('COMMIT');
      return result;
    } catch (err) { await db.query('ROLLBACK'); throw err; }
    finally { db.release(); }
  }
  async function audit(db: PoolClient, res: Response, action: string, type: string, targetId: string, projectId: string | null, changes: object = {}) {
    await db.query('INSERT INTO audit_events(id,project_id,actor_id,action,target_type,target_id,changes,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [randomUUID(), projectId, res.locals.principal.id, action, type, targetId, JSON.stringify(changes), res.locals.requestId]);
  }
  async function cleanupAssignments(db: PoolClient, res: Response, userId: string, projectId?: string) {
    const args = projectId ? [userId, projectId] : [userId];
    const filter = projectId ? ' AND project_id=$2' : '';
    const cases = await db.query(`UPDATE test_cases SET default_assignee_id=NULL,revision=revision+1,updated_at=now() WHERE default_assignee_id=$1${filter} RETURNING id,project_id`, args);
    const items = await db.query(`UPDATE test_run_items i SET assignee_id=NULL,revision=revision+1 WHERE assignee_id=$1${filter}
      AND NOT EXISTS (SELECT 1 FROM test_executions e WHERE e.run_item_id=i.id) RETURNING id,project_id`, args);
    const affected = [...new Set([...cases.rows, ...items.rows].map(r => r.project_id as string))];
    for (const id of affected) {
      await db.query('UPDATE projects SET analytics_generation=analytics_generation+1,suites_generation=suites_generation+1 WHERE id=$1', [id]);
      await audit(db, res, 'assignment.clear', 'user', userId, id, { caseIds: cases.rows.filter(r => r.project_id === id).map(r => r.id), itemIds: items.rows.filter(r => r.project_id === id).map(r => r.id) });
    }
  }
  async function list(db: Pool | PoolClient, req: Request, from: string, where: string, values: unknown[], select: string, map: (r: QueryResultRow) => unknown) {
    const { page, pageSize } = pageParams(req);
    const count = await db.query(`SELECT count(*)::int AS total FROM ${from} WHERE ${where}`, values);
    const records = await db.query(`SELECT ${select} FROM ${from} WHERE ${where} ORDER BY 1 LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, pageSize, (page-1)*pageSize]);
    return { items: records.rows.map(map), page, pageSize, total: count.rows[0].total };
  }

  // Account authentication precedes request validation for protected operations.
  router.use(async (req, res, next) => {
    if (req.method === 'POST' && ['/auth/register', '/auth/login'].includes(req.path)) return authLimit(req, res, next);
    try {
      res.locals.principal = await decodeToken(req.get('authorization'), config);
      await current(pool, res.locals.principal);
      const executionWrite=['POST','PUT','PATCH','DELETE'].includes(req.method)&&/^\/(testruns|testexecutions|defects|schedules)(\/|$)/.test(req.path);
      const analyticsRead=req.method==='GET'&&(req.path==='/analytics'||/^\/testsuites\/[^/]+\/report$/.test(req.path));
      return (req.path === '/testcases' || req.path.startsWith('/testcases/') ? caseLimit : executionWrite ? executionLimit : analyticsRead ? analyticsLimit : generalLimit)(req, res, next);
    } catch (error) { next(error); }
  });
  router.use((req, _res, next) => {
    if (req.body && typeof req.body === 'object') {
      for (const key of ['name', 'email', 'description', 'version']) if (typeof req.body[key] === 'string') req.body[key] = req.body[key].trim();
      if (typeof req.body.email === 'string') req.body.email = req.body.email.toLowerCase();
    }
    next();
  });
  router.post('/testruns/:id/items/:itemId/attachments',async(req,res,next)=>{
    const p=res.locals.principal as Principal;if(p.role==='read-only')throw new ApiError(403,'FORBIDDEN','Execution permission is required.');
    for(const id of [req.params.id,req.params.itemId])if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id)))throw new ApiError(400,'INVALID_ID','Invalid run/item identifier.');
    const i=(await pool.query('SELECT project_id FROM test_run_items WHERE id=$1 AND run_id=$2',[req.params.itemId,req.params.id])).rows[0];if(!i)throw new ApiError(404,'NOT_FOUND','Run item not found.');
    const project=await scope(pool,p,i.project_id);if(project.status!=='active')throw new ApiError(409,'PROJECT_ARCHIVED','Reactivate the project before uploading.');next();
  });
  router.use(validateOpenApi({ apiSpec, validateRequests: { allowUnknownQueryParameters: false }, validateResponses: false,
    fileUploader:{storage:multer.memoryStorage(),limits:{fileSize:MAX_FILE_SIZE,files:1,fields:1,fieldSize:100,parts:3}}
  }));

  router.post('/auth/register', async (req, res) => {
    const hash = await hashPassword(req.body.password);
    const { rows } = await pool.query('INSERT INTO users(id,name,email,password_hash) VALUES($1,$2,$3,$4) RETURNING *', [randomUUID(), req.body.name, req.body.email, hash]);
    res.status(201).json(safeUser(rows[0]));
  });
  router.post('/auth/login', async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM users WHERE email=$1', [req.body.email]);
    const u = rows[0];
    const valid = await verifyPassword(req.body.password, u?.password_hash ?? await dummyHashPromise);
    if (!valid || !u?.active) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    const accessToken = await issueToken({ id: u.id, role: u.role, authVersion: u.auth_version }, config);
    res.json({ accessToken, expiresIn: 900, user: safeUser(u) });
  });
  router.get('/auth/me', async (_req, res) => res.json(safeUser(await current(pool, res.locals.principal))));
  router.post('/auth/logout', async (req, res) => {
    await transaction(req, res, async (db, p) => {
      await db.query('UPDATE users SET auth_version=auth_version+1 WHERE id=$1', [p.id]);
      await audit(db, res, 'session.logout', 'user', p.id, null);
    });
    res.sendStatus(204);
  });

  router.get('/users', async (req, res) => {
    admin(res.locals.principal);
    res.json(await list(pool, req, 'users', 'true', [], '*', safeUser));
  });
  router.patch('/users/:id', async (req, res) => {
    const updated = await transaction(req, res, async (db, p) => {
      admin(p);
      const { rows } = await db.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [req.params.id]);
      const target = rows[0];
      if (!target) throw new ApiError(404, 'NOT_FOUND', 'User not found.');
      if (target.revision !== req.body.revision) throw conflict();
      const role = req.body.role ?? target.role, active = req.body.active ?? target.active;
      if (target.role === 'admin' && target.active && (role !== 'admin' || !active)) {
        const count = await db.query("SELECT count(*)::int AS count FROM users WHERE active AND role='admin'");
        if (count.rows[0].count <= 1) throw new ApiError(409, 'LAST_ADMIN', 'Keep at least one active administrator.');
      }
      const result = await db.query('UPDATE users SET role=$2,active=$3,auth_version=auth_version+1,revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *', [target.id, role, active]);
      if (!active || role === 'read-only') await cleanupAssignments(db, res, target.id);
      await audit(db, res, 'user.update', 'user', target.id, null, { before: { role: target.role, active: target.active }, after: { role, active } });
      return safeUser(result.rows[0]);
    });
    res.json(updated);
  });
  router.get('/projects', async (req, res) => {
    const p = res.locals.principal as Principal;
    res.json(await list(pool, req, 'projects p', p.role === 'admin' ? 'true' : 'EXISTS (SELECT 1 FROM project_members m WHERE m.project_id=p.id AND m.user_id=$1)', p.role === 'admin' ? [] : [p.id], 'p.*', projectJson));
  });
  router.post('/projects', async (req, res) => {
    const result = await transaction(req, res, async (db, p) => {
      manager(p);
      const { rows } = await db.query('INSERT INTO projects(id,name,description,version,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *', [randomUUID(), req.body.name, req.body.description, req.body.version, p.id]);
      await db.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2)', [rows[0].id, p.id]);
      await audit(db, res, 'project.create', 'project', rows[0].id, rows[0].id);
      return projectJson(rows[0]);
    });
    res.status(201).json(result);
  });
  router.get('/projects/:id', async (req, res) => {
    const db = await pool.connect();
    try {
      await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await current(db, res.locals.principal);
      const p = await scope(db, res.locals.principal, String(req.params.id));
      const key = `${cachePrefix}:metadata:v1:${p.id}:${p.metadata_generation}`;
      let result;
      try { const cached = await redis.get(key); if (cached) result = JSON.parse(cached); } catch(error){report('cache.failed','project',error,res.locals.requestId);}
      if (!result) { result = projectJson(p); try { await redis.set(key, JSON.stringify(result), { EX: 3600 }); } catch(error){report('cache.failed','project',error,res.locals.requestId);} }
      await db.query('COMMIT'); res.json(result);
    } catch (error) { await db.query('ROLLBACK'); throw error; } finally { db.release(); }
  });
  router.patch('/projects/:id', async (req, res) => {
    const result = await transaction(req, res, async (db, p) => {
      const old = await scope(db, p, String(req.params.id), true); manager(p);
      if (old.revision !== req.body.revision) throw conflict();
      const b = req.body;
      const { rows } = await db.query('UPDATE projects SET name=$2,description=$3,version=$4,status=$5,revision=revision+1,metadata_generation=metadata_generation+1,updated_at=now() WHERE id=$1 RETURNING *', [old.id,b.name??old.name,b.description??old.description,b.version??old.version,b.status??old.status]);
      await audit(db, res, 'project.update', 'project', old.id, old.id, { before: projectJson(old), after: projectJson(rows[0]) });
      return projectJson(rows[0]);
    }); res.json(result);
  });
  router.delete('/projects/:id', async (req, res) => {
    await transaction(req, res, async (db, p) => {
      const old = await scope(db, p, String(req.params.id), true); manager(p);
      if (old.revision !== Number(req.query.revision)) throw conflict();
      await db.query("UPDATE projects SET status='archived',revision=revision+1,metadata_generation=metadata_generation+1,updated_at=now() WHERE id=$1", [old.id]);
      await audit(db, res, 'project.archive', 'project', old.id, old.id);
    }); res.sendStatus(204);
  });
  router.get('/projects/:id/members', async (req, res) => {
    await scope(pool, res.locals.principal, String(req.params.id));
    res.json(await list(pool, req, 'project_members m JOIN users u ON u.id=m.user_id', 'm.project_id=$1', [req.params.id], 'u.*,m.joined_at', r => ({ user: safeUser(r), joinedAt: r.joined_at })));
  });
  router.get('/projects/:id/member-candidates', async (req, res) => {
    await scope(pool, res.locals.principal, String(req.params.id)); manager(res.locals.principal);
    const search = String(req.query.q).replace(/[\\%_]/g, '\\$&');
    res.json(await list(pool, req, 'users u', "u.active AND (u.name ILIKE $1 OR u.email ILIKE $1) AND NOT EXISTS (SELECT 1 FROM project_members m WHERE m.user_id=u.id AND m.project_id=$2)", [`%${search}%`,req.params.id], 'u.id,u.name,u.email', r => r));
  });
  router.post('/projects/:id/members', async (req, res) => {
    const result = await transaction(req, res, async (db, p) => {
      const project = await scope(db, p, String(req.params.id), true); manager(p);
      const target = await db.query('SELECT * FROM users WHERE id=$1 AND active', [req.body.userId]);
      if (!target.rows[0]) throw new ApiError(404, 'NOT_FOUND', 'Active user not found.');
      const added = await db.query('INSERT INTO project_members(project_id,user_id) VALUES($1,$2) RETURNING joined_at', [project.id,req.body.userId]);
      await db.query('UPDATE projects SET metadata_generation=metadata_generation+1 WHERE id=$1', [project.id]);
      await audit(db, res, 'member.add', 'user', req.body.userId, project.id);
      return { user: safeUser(target.rows[0]), joinedAt: added.rows[0].joined_at };
    }); res.status(201).json(result);
  });
  router.delete('/projects/:id/members/:userId', async (req, res) => {
    await transaction(req, res, async (db, p) => {
      const project = await scope(db, p, String(req.params.id), true); manager(p);
      const deleted = await db.query('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2 RETURNING user_id', [project.id,req.params.userId]);
      if (!deleted.rowCount) throw new ApiError(404, 'NOT_FOUND', 'Member not found.');
      await cleanupAssignments(db, res, String(req.params.userId), project.id);
      await db.query('UPDATE projects SET metadata_generation=metadata_generation+1 WHERE id=$1', [project.id]);
      await audit(db, res, 'member.remove', 'user', String(req.params.userId), project.id);
    }); res.sendStatus(204);
  });
  router.get('/projects/:id/audit-events', async (req, res) => {
    await scope(pool, res.locals.principal, String(req.params.id)); manager(res.locals.principal);
    res.json(await list(pool, req, 'audit_events', 'project_id=$1', [req.params.id], '*', r => ({ id:r.id,projectId:r.project_id,actorId:r.actor_id,action:r.action,targetType:r.target_type,targetId:r.target_id,changes:r.changes,requestId:r.request_id,createdAt:r.created_at })));
  });
  router.use(testManagement({pool,redis,config,ratePrefix,cachePrefix},{scope,transaction,audit}));
  router.use(executionRoutes({pool,redis,config,ratePrefix,cachePrefix},{scope,transaction,audit}));
  router.use(scheduleRoutes(pool,{scope,transaction,audit}));
  router.use(analyticsRoutes({pool,redis,config,ratePrefix,cachePrefix}));
  return router;
}
