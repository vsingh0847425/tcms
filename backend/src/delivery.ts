import express,{type Express} from 'express';
import {readFileSync,existsSync} from 'node:fs';
import {dirname,extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const swaggerDirectory=dirname(require.resolve('swagger-ui-dist/package.json'));
const docsDirectory=fileURLToPath(new URL('../static/',import.meta.url));
const frontendDirectory=fileURLToPath(new URL('../../frontend/dist/',import.meta.url));
const document=JSON.parse(readFileSync(new URL('../../docs/models/openapi.json',import.meta.url),'utf8'));

export function mountDocumentation(app:Express){
  app.get('/openapi.json',(_req,res)=>{res.setHeader('Cache-Control','no-store');res.json({...document,servers:[{url:'/api',description:'This application'}]});});
  app.get(['/api-docs','/api-docs/','/api-docs/index.html'],(_req,res)=>{res.setHeader('Cache-Control','no-store');res.sendFile('api-docs.html',{root:docsDirectory});});
  app.get('/api-docs/initializer.js',(_req,res)=>{res.setHeader('Cache-Control','no-store');res.sendFile('initializer.js',{root:docsDirectory});});
  app.use('/api-docs',express.static(swaggerDirectory,{index:false,dotfiles:'deny',maxAge:3600000}));
}
export function mountFrontend(app:Express){
  const index=join(frontendDirectory,'index.html');
  if(!existsSync(index))throw new Error('Frontend build missing; run npm run build before SERVE_FRONTEND=true');
  app.use('/assets',express.static(join(frontendDirectory,'assets'),{dotfiles:'deny',immutable:true,maxAge:'1y'}));
  app.get(/.*/, (req,res,next)=>{
    if(req.path==='/api'||req.path.startsWith('/api/')||req.path.split('/').some(part=>part.startsWith('.'))||extname(req.path))return next();
    res.setHeader('Cache-Control','no-store');res.sendFile('index.html',{root:frontendDirectory});
  });
}
