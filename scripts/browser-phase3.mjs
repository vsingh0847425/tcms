import assert from 'node:assert/strict';
import { resolve } from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.local/playwright');
const { chromium } = await import('playwright-core');
if (!process.env.DEMO_PASSWORD || process.env.NODE_ENV === 'production') throw new Error('Local demo credentials are required');
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), headless: true });
try {
  for (const role of ['admin','test-lead','tester','read-only']) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:5173/login');
    await page.getByLabel('Email address').fill(`${role}@tcms.demo`);
    await page.getByLabel('Password', {exact:true}).fill(process.env.DEMO_PASSWORD);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('heading',{name:'Projects',exact:true}).waitFor();
    const manages = ['admin','test-lead'].includes(role);
    assert.equal(await page.getByRole('button',{name:'Create project',exact:true}).count(),manages?1:0);
    assert.equal(await page.getByRole('link',{name:'Users',exact:true}).count(),role==='admin'?1:0);
    if (role==='admin') {
      await page.getByRole('link',{name:'Users',exact:true}).click();
      await page.getByRole('heading',{name:'Users & access'}).waitFor();
      await page.getByLabel('Role for Demo tester').waitFor();
      await page.getByRole('link',{name:'Projects',exact:true}).click();
    }
    await page.getByRole('link',{name:'Customer Portal',exact:true}).click();
    await page.getByRole('heading',{name:'Customer Portal',exact:true}).waitFor();
    await page.getByRole('cell',{name:'tester@tcms.demo',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Save settings',exact:true}).count(),manages?1:0);
    assert.equal(await page.getByRole('button',{name:'Search accounts',exact:true}).count(),manages?1:0);
    if (!manages) assert.equal(await page.getByRole('button',{name:/^Remove /}).count(),0);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(key => key !== 'tcms.theme')),[]);
    assert.deepEqual(errors,[]);
    await page.getByRole('button',{name:'Sign out',exact:true}).click();
    await page.getByRole('heading',{name:'Welcome back'}).waitFor();
    await page.goto('http://127.0.0.1:5173/admin/users');
    await page.getByRole('heading',{name:'Welcome back'}).waitFor();
    console.log(`Browser flow passed: ${role}`);
    await context.close();
  }
} finally { await browser.close(); }
