import {test} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
test('public documentation uses local assets, relative API and no persisted tokens',async()=>{
 const app=createApp('http://127.0.0.1:5173');const docs=await request(app).get('/api-docs');assert.equal(docs.status,200);assert.match(docs.text,/swagger-ui-bundle.js/);assert.match(docs.headers['content-security-policy'],/script-src 'self'/);
 const init=await request(app).get('/api-docs/initializer.js');assert.equal(init.status,200);assert.match(init.text,/persistAuthorization: false/);assert.match(init.text,/validatorUrl: null/);
 const specification=await request(app).get('/openapi.json');assert.equal(specification.status,200);assert.equal(specification.body.servers[0].url,'/api');assert.equal(Object.values(specification.body.paths).flatMap(path=>Object.values(path as object)).length,50);
 assert.equal((await request(app).get('/.env')).status,404);
});
test('proxy trust is explicit and namespace/config flags are validated',()=>{
 const env={JWT_SECRET:'x'.repeat(48),JWT_ISSUER:'api',JWT_AUDIENCE:'web',CORS_ORIGIN:'http://127.0.0.1:5173',DATABASE_URL:'postgres://example',REDIS_URL:'redis://example',UPLOAD_DIR:'/tmp/example'};
 assert.equal(readConfig(env).trustProxy,false);assert.equal(readConfig({...env,TRUST_PROXY:'loopback'}).trustProxy,true);assert.throws(()=>readConfig({...env,TRUST_PROXY:'true'}),/TRUST_PROXY/);assert.throws(()=>readConfig({...env,CACHE_NAMESPACE:'*'}),/CACHE_NAMESPACE/);assert.throws(()=>readConfig({...env,SERVE_FRONTEND:'yes'}),/SERVE_FRONTEND/);
});
