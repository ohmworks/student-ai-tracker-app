import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { createDatabase, migrate, seedSchedule } from './fixtures/schedule-db.mjs';
import { localSupabase, samplePassword } from './fixtures/schedule-supabase.mjs';

test('students create an account and sign in with either their username or their email', { timeout: 90000 }, async () => {
  await access('.next/BUILD_ID');
  const db = await createDatabase();
  let backend, child, browser;
  try {
    await db.exec('create role service_role nologin');
    await migrate(db, 12);
    await seedSchedule(db);
    const workerKey = 'local-worker-key';
    backend = await localSupabase(db, { workerKey });
    const origin = 'http://localhost:3423';
    child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', 'localhost', '--port', '3423'], {
      windowsHide: true, stdio: 'ignore', env: { ...process.env, APP_URL: origin, NEXT_TELEMETRY_DISABLED: '1',
        TRACKER_OPEN_AUTH: 'false', TRACKER_SIGN_UP: 'true', TRACKER_WORKER_SERVICE_KEY: workerKey, TRACKER_CRON_SECRET: '',
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:' + backend.address().port, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'local-test' } });
    let ready = false;
    for (let n = 0; n < 60 && !ready; n++) {
      try { ready = (await fetch(origin)).ok; } catch { await setTimeout(250); }
    }
    assert.ok(ready);
    browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE ??
      (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined) });

    const people = [['om.singh', 'om@gmail.test'], ['riya_22', 'riya@college.test'], ['Dev7', 'dev+notes@outlook.test']];
    for (const [username, email] of people) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(origin);
      await page.getByRole('link', { name: 'Create an account' }).click();
      await page.waitForURL(/\/auth\/register/);
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await page.getByRole('textbox', { name: 'Email' }).fill(email);
      await page.getByLabel('Password').fill('a long password ' + username);
      await page.getByRole('button', { name: 'Create account' }).click();
      await page.waitForURL(url => url.pathname === '/app');
      assert.ok(await page.getByText(username.toLowerCase(), { exact: true }).first().isVisible());
      await context.close();
    }

    const signIn = async (identifier, password) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(origin + '/auth/login');
      await page.getByRole('textbox', { name: 'Email or username' }).fill(identifier);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      return { context, page };
    };
    for (const [username, email] of people) {
      for (const identifier of [username.toUpperCase(), email]) {
        const { context, page } = await signIn(identifier, 'a long password ' + username);
        await page.waitForURL(url => url.pathname === '/app');
        await context.close();
      }
    }
    // Accounts without a username, such as ones added in the dashboard, keep working.
    const existing = await signIn('student-a@example.test', samplePassword);
    await existing.page.waitForURL(url => url.pathname === '/app');
    await existing.context.close();

    // A wrong password and an unknown username look the same.
    for (const [identifier, password] of [['om.singh', 'wrong password here'], ['nobody.here', 'wrong password here']]) {
      const { context, page } = await signIn(identifier, password);
      await page.getByText('Unable to sign in with those details.').waitFor();
      assert.equal(await page.getByRole('textbox', { name: 'Email or username' }).inputValue(), identifier);
      await context.close();
    }

    const page = await browser.newPage();
    await page.goto(origin + '/auth/register');
    const attempt = async (username, email, message) => {
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await page.getByRole('textbox', { name: 'Email' }).fill(email);
      await page.getByLabel('Password').fill('another long password');
      await page.getByRole('button', { name: 'Create account' }).click();
      await page.getByText(message).waitFor();
    };
    await attempt('OM.Singh', 'new@example.test', 'That username is taken. Choose another.');
    await attempt('new.person', 'om@gmail.test', 'An account with this email already exists. Sign in instead.');
    await attempt('new person', 'new@example.test', /Choose a username of 3 to 30/);
    assert.equal(await page.getByRole('link', { name: 'Forgot password?' }).count(), 0);
  } finally {
    await browser?.close();
    child?.kill();
    backend?.close();
    await db.close();
  }
});
