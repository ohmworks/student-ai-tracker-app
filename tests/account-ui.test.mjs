import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { createDatabase, migrate, seedSchedule } from './fixtures/schedule-db.mjs';
import { localSupabase, samplePassword } from './fixtures/schedule-supabase.mjs';

async function run(options, port, check) {
  await access('.next/BUILD_ID');
  const db = await createDatabase();
  let backend, child, browser;
  try {
    await db.exec('create role service_role nologin');
    await migrate(db, 13);
    await seedSchedule(db);
    const workerKey = 'local-worker-key';
    backend = await localSupabase(db, { workerKey, confirmEmail: options.confirmEmail });
    const origin = 'http://localhost:' + port;
    child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', 'localhost', '--port', String(port)], {
      windowsHide: true, stdio: 'ignore', env: { ...process.env, APP_URL: origin, NEXT_TELEMETRY_DISABLED: '1',
        TRACKER_OPEN_AUTH: 'false', TRACKER_SIGN_UP: 'true', TRACKER_EMAIL_LINKS: String(!!options.confirmEmail),
        TRACKER_WORKER_SERVICE_KEY: workerKey, TRACKER_CRON_SECRET: '',
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:' + backend.address().port, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'local-test' } });
    let ready = false;
    for (let n = 0; n < 60 && !ready; n++) {
      try { ready = (await fetch(origin)).ok; } catch { await setTimeout(250); }
    }
    assert.ok(ready);
    browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE ??
      (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined) });
    await check({ origin, db, browser, mail: backend.mail });
  } finally {
    await browser?.close();
    child?.kill();
    backend?.close();
    await db.close();
  }
}

test('students create an account and sign in with either their username or their email', { timeout: 150000 }, () =>
  run({}, 3423, async ({ origin, db, browser }) => {
    const people = [['om.singh', 'om@gmail.com', 'Blue7river!'],
      ['riya_22', 'riya@college.test', 'k9#mTz2!vQ'], ['Dev7', 'dev+notes@outlook.test', '12-34-56-7a']];
    for (const [username, email, password] of people) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(origin);
      await page.getByRole('link', { name: 'Create an account' }).click();
      await page.waitForURL(/\/auth\/register/);
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await page.getByRole('textbox', { name: 'Email' }).fill(email);
      await page.getByLabel('Password').fill(password);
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
    for (const [username, email, password] of people) {
      for (const identifier of [username.toUpperCase(), email]) {
        const { context, page } = await signIn(identifier, password);
        await page.waitForURL(url => url.pathname === '/app');
        await context.close();
      }
    }
    // Accounts without a username, such as ones added in the dashboard, keep working.
    const existing = await signIn('student-a@example.test', samplePassword);
    await existing.page.waitForURL(url => url.pathname === '/app');
    await existing.context.close();

    // A wrong password and an unknown username look the same.
    for (const [identifier, password] of [['om.singh', 'Wrong7guess!'], ['nobody.here', 'Wrong7guess!']]) {
      const { context, page } = await signIn(identifier, password);
      await page.getByText('Unable to sign in with those details.').waitFor();
      assert.equal(await page.getByRole('textbox', { name: 'Email or username' }).inputValue(), identifier);
      await context.close();
    }

    const page = await browser.newPage();
    await page.goto(origin + '/auth/register');
    const attempt = async (username, email, message, password = 'Green8leaf?') => {
      await page.getByRole('textbox', { name: 'Username' }).fill(username);
      await page.getByRole('textbox', { name: 'Email' }).fill(email);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Create account' }).click();
      await page.getByText(message).waitFor();
    };
    await attempt('OM.Singh', 'new@example.test', 'That username is taken. Choose another.');
    await attempt('new.person', 'om@gmail.com', 'An account with this email already exists. Sign in instead.');
    await attempt('new person', 'new@example.test', /Choose a username of 3 to 30/);
    // An alias that reaches the same inbox is the same address.
    await attempt('new.person', 'O.M+second@gmail.com', 'An account with this email already exists. Sign in instead.');
    await attempt('new.person', 'new@example.test', /easy to guess/, 'New.person1');
    const tooLong = 'Toolong7river!'.repeat(5);
    // The browser itself stops a password that breaks the rule, without cutting a longer one short.
    await page.getByLabel('Password').fill(tooLong);
    const field = page.getByLabel('Password');
    assert.equal(await field.inputValue(), tooLong);
    assert.equal(await field.evaluate(input => input.checkValidity()), false);
    assert.equal(await page.getByRole('link', { name: 'Forgot password?' }).count(), 0);

    const users = async () => (await db.query('select count(*)::int as n from auth.users')).rows[0].n;
    const before = await users();
    // The server applies the same rule when a program skips the browser's check.
    await page.locator('form').evaluate(form => { form.noValidate = true; });
    await attempt('new.person', 'new@example.test', 'Use at most 64 characters.', tooLong);
    // A program that fills in the hidden field gets no account.
    await page.locator('input[name=website]').evaluate(input => { input.value = 'https://spam.example'; });
    await attempt('new.person', 'new@example.test', 'The account could not be created. Check your details and try again.');

    // Another website cannot submit the form, even with a copy of it.
    const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
    await plain.goto(origin + '/auth/register');
    const copy = await plain.locator('form').evaluate(form => Object.fromEntries(new FormData(form)));
    const body = { ...copy, username: 'new.person', email: 'new@example.test', password: 'Green8leaf?' };
    const submit = site => {
      const form = new FormData();
      for (const [name, value] of Object.entries(body)) form.set(name, value);
      return fetch(origin + '/auth/register', { method: 'POST', redirect: 'manual', headers: { Origin: site }, body: form });
    };
    for (const site of ['https://spam.example', 'null']) {
      const response = await submit(site);
      assert.notEqual(response.status, 303);
      assert.equal(response.headers.get('set-cookie')?.includes('auth-token') ?? false, false);
    }
    assert.equal(await users(), before);
    // The same request from the app's own address works, so the checks above are what stopped it.
    assert.equal((await submit(origin)).status, 303);
    assert.equal(await users(), before + 1);
    const headers = (await fetch(origin)).headers;
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.match(headers.get('content-security-policy'), /frame-ancestors 'none'/);

    // Guessing is cut off after ten tries, and then even the right password has to wait.
    const guesser = await browser.newPage();
    await guesser.goto(origin + '/auth/login');
    const guess = async password => {
      await guesser.getByRole('textbox', { name: 'Email or username' }).fill('riya_22');
      await guesser.getByLabel('Password').fill(password);
      const answered = guesser.waitForResponse(response => response.request().method() === 'POST');
      await guesser.getByRole('button', { name: 'Sign in', exact: true }).click();
      await answered;
      await guesser.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    };
    for (let n = 0; n < 10; n++) await guess('Wrong7guess' + n);
    await guesser.getByText('Unable to sign in with those details.').waitFor();
    await guess('k9#mTz2!vQ');
    await guesser.getByText('Too many attempts. Wait 15 minutes and try again.').waitFor();
    // Other students on the same network are not affected.
    const neighbour = await signIn('om.singh', 'Blue7river!');
    await neighbour.page.waitForURL(url => url.pathname === '/app');
  }));

test('with email confirmation on, a new account needs the code from its email', { timeout: 120000 }, () =>
  run({ confirmEmail: true }, 3424, async ({ origin, browser, mail }) => {
    const page = await (await browser.newContext()).newPage();
    const signIn = async password => {
      await page.goto(origin + '/auth/login');
      await page.getByRole('textbox', { name: 'Email or username' }).fill('riya_22');
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    };
    const enterCode = async (where, code) => {
      await where.getByRole('textbox', { name: 'Code' }).fill(code);
      await where.getByRole('button', { name: 'Confirm email' }).click();
    };
    await page.goto(origin + '/auth/register');
    await page.getByRole('textbox', { name: 'Username' }).fill('riya_22');
    await page.getByRole('textbox', { name: 'Email' }).fill('riya@college.test');
    await page.getByLabel('Password').fill('a much longer 7 word passphrase!');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL(/\/auth\/verify\?notice=sent/);
    await page.getByText(/We emailed you a code/).waitFor();
    assert.equal(mail.length, 1);
    assert.equal(await page.getByRole('textbox', { name: 'Email' }).inputValue(), 'riya@college.test');

    // Until the code is entered, signing in leads back to the code screen.
    await signIn('a much longer 7 word passphrase!');
    await page.waitForURL(/\/auth\/verify\?notice=unconfirmed/);
    await page.getByText(/Confirm your email to finish/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Continue with Google' }).count(), 0);

    await enterCode(page, mail[0].code === '000000' ? '111111' : '000000');
    await page.getByText(/That code is wrong or has expired/).waitFor();
    await enterCode(page, '12ab');
    assert.ok(page.url().includes('/auth/verify')); // The browser refuses letters before anything is sent.

    await page.getByRole('button', { name: 'Send a new code' }).click();
    await page.waitForURL(/notice=sent/);
    assert.equal(mail.length, 2);
    const code = mail[1].code, token = mail[1].token;
    await enterCode(page, code.slice(0, 3) + ' ' + code.slice(3));
    await page.waitForURL(url => url.pathname === '/app');

    // A code works once. On another device the student types the address too.
    const phone = await (await browser.newContext()).newPage();
    await phone.goto(origin + '/auth/verify');
    await phone.getByRole('link', { name: 'Send a new code' }).waitFor();
    await phone.getByRole('textbox', { name: 'Email' }).fill('riya@college.test');
    await enterCode(phone, code);
    await phone.getByText(/That code is wrong or has expired/).waitFor();
    await phone.goto(origin + '/auth/confirm?type=email&token_hash=' + token);
    await phone.getByRole('button', { name: 'Continue' }).click();
    await phone.getByText('This link is invalid or has expired. Request a new email.').waitFor();

    const locked = await (await browser.newContext()).newPage();
    await locked.goto(origin + '/auth/login');
    await locked.getByRole('link', { name: 'Forgot password?' }).click();
    await locked.waitForURL(/\/auth\/forgot/);
    await locked.getByRole('textbox', { name: 'Email' }).fill('riya@college.test');
    await locked.getByRole('button', { name: 'Send reset link' }).click();
    await locked.getByText(/an email will arrive shortly/).waitFor();
    await locked.goto(origin + '/auth/confirm?type=recovery&token_hash=' + mail.find(item => item.type === 'recovery').token);
    await locked.getByRole('button', { name: 'Continue' }).click();
    await locked.waitForURL(/\/auth\/reset/);
    await locked.getByLabel('Password', { exact: true }).fill('Fresh8start?');
    await locked.getByLabel('Confirm password').fill('Fresh8start?');
    await locked.getByRole('button', { name: 'Update password' }).click();
    await locked.waitForURL(/notice=reset/);
    await locked.getByRole('textbox', { name: 'Email or username' }).fill('riya_22');
    await locked.getByLabel('Password').fill('Fresh8start?');
    await locked.getByRole('button', { name: 'Sign in', exact: true }).click();
    await locked.waitForURL(url => url.pathname === '/app');
  }));
