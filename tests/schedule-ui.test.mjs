
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { academicDate, computing, createDatabase, migrate, owner, seedSchedule,
  semester, weekday } from './fixtures/schedule-db.mjs';

import { localSupabase, samplePassword } from './fixtures/schedule-supabase.mjs';

test('Chrome demo sign-in, weekly planning, bulk attendance, dashboard and leave at desktop and mobile sizes',{timeout:90000},async()=>{
  const db = await createDatabase();
  let backend, child, browser;
  const screenshots = process.env.BLOCK_A_SCREENSHOTS;
  const snap = async (page,name)=>{
    if (!screenshots) return;
    await mkdir(screenshots,{recursive:true});
    await page.screenshot({path:join(screenshots,name+'.png'),fullPage:true});
  };
  const viewportFits = async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  const nav = page=>page.getByRole('navigation',{name:'Workspace',exact:true});
  const tomorrow = academicDate(1);
  const yesterday = academicDate(-1);
  const log = [];
  try {
    await migrate(db);
    await seedSchedule(db);
    const alternate = crypto.randomUUID();
    await db.query(`insert into public.semesters(id,owner_id,name,starts_on,ends_on) values($1,$2,'Bridge semester',$3,$4)`,
      [alternate,owner,academicDate(-15),academicDate(15)]);
    await db.query(`insert into public.assignments(owner_id,course_id,title,due_at) values ($1,$2,'Complexity worksheet',now()+interval '3 days')`,
      [owner,computing]);
    backend = await localSupabase(db);
    const port = 3421;
    const origin = 'http://localhost:'+port;
    child = spawn(process.execPath,['node_modules/next/dist/bin/next','start','--port',String(port)],{
      windowsHide:true,stdio:['ignore','ignore','pipe'],env:{...process.env,APP_URL:origin,TRACKER_OPEN_AUTH:'false',TRACKER_SIGN_UP:'false',
        TRACKER_ACCOUNT_DELETION_ENABLED:'false',NEXT_TELEMETRY_DISABLED:'1',
        NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+backend.address().port,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'browser-fixture'},
    });
    child.stderr.on('data',chunk=>log.push(String(chunk)));
    let ready=false;
    for (let n=0;n<60&&!ready;n++) {
      try { ready=(await fetch(origin,{ signal:AbortSignal.timeout(1000) })).ok; } catch {}
      if (!ready) await setTimeout(200);
    }
    assert.ok(ready,log.join(''));
    browser = await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE ??
      (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined)});
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(8000);

    async function login(target,email) {
      // The root is a cover page; its "Sign in" link transitions to the sign-in form.
      await target.goto(origin);
      if (target===page) await snap(target,'desktop-cover');
      await target.getByRole('link',{name:'Sign in',exact:true}).click();
      await target.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
      assert.equal(await target.getByRole('link',{name:/create an account|forgot password/i}).count(),0);
      if (target===page) await snap(target,'desktop-login');
      await target.getByRole('textbox',{name:'Email'}).fill(email);
      await target.getByLabel('Password').fill(samplePassword);
      await target.getByRole('button',{name:'Sign in',exact:true}).click();
      await target.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    }
    // A sign-in submitted before the page's scripts load is a plain form post. It must still reach the workspace.
    const early = await browser.newContext({javaScriptEnabled:false});
    const plain = await early.newPage();
    await plain.goto(origin);
    await plain.getByRole('link',{name:'Sign in',exact:true}).click();
    await plain.getByRole('textbox',{name:'Email'}).fill('student-a@example.test');
    await plain.getByLabel('Password').fill(samplePassword);
    await plain.getByRole('button',{name:'Sign in',exact:true}).click();
    await plain.waitForURL(url=>url.pathname==='/app',{timeout:8000});
    await early.close();
    await login(page,'student-a@example.test');
    await page.getByText('Complexity worksheet').waitFor();
    await page.getByLabel('Semester',{exact:true}).selectOption(alternate);
    await page.getByRole('link',{name:'Finish semester setup',exact:true}).waitFor();
    await page.getByLabel('Semester',{exact:true}).selectOption(semester);
    await page.getByRole('link',{name:'Finish semester setup',exact:true}).waitFor({state:'detached'});
    await page.getByRole('link',{name:'Open timetable'}).click();
    await page.getByRole('heading',{name:'Timetable',exact:true}).waitFor();
    await page.getByRole('button',{name:'Add weekly class',exact:true}).focus();
    await page.keyboard.press('Enter');
    let dialog = page.getByRole('dialog',{name:'Add weekly class'});
    await dialog.waitFor();
    await snap(page,'desktop-class-dialog');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Add weekly class');

    await page.getByRole('button',{name:'Add weekly class',exact:true}).click();
    dialog=page.getByRole('dialog',{name:'Add weekly class'});
    await dialog.getByLabel('Subject',{exact:true}).selectOption(computing);
    await dialog.getByLabel('Day of week').selectOption(String(weekday(tomorrow)));
    await dialog.getByLabel('Effective date').fill(tomorrow);
    await dialog.getByLabel('Lecture type').selectOption('theory');
    await dialog.getByLabel('Periods').fill('2');
    await dialog.getByLabel('Room').fill('B-204');
    await dialog.getByLabel('Teacher (optional)').fill('Dr. Rao');
    await dialog.getByRole('button',{name:'Save class'}).click();
    await page.getByRole('button',{name:'Edit weekly class'}).waitFor();
    await viewportFits(page);
    await snap(page,'desktop-timetable');

    await page.getByRole('button',{name:'Add extra class'}).click();
    dialog = page.getByRole('dialog',{name:'Add extra class'});
    await dialog.getByLabel('Subject',{exact:true}).selectOption(computing);
    await dialog.getByLabel('Class date').fill(yesterday);
    await dialog.getByLabel('Periods').fill('2');
    await dialog.getByRole('button',{name:'Save class'}).click();
    await dialog.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Add extra class'}).click();
    dialog = page.getByRole('dialog',{name:'Add extra class'});
    await dialog.getByLabel('Subject',{exact:true}).selectOption(computing);
    await dialog.getByLabel('Class date').fill(yesterday);
    await dialog.getByLabel('Start time').fill('10:30');
    await dialog.getByLabel('End time').fill('11:30');
    await dialog.getByLabel('Lecture type').selectOption('practical');
    await dialog.getByRole('button',{name:'Save class'}).click();
    await dialog.waitFor({state:'hidden'});
    await page.getByLabel('Jump to date').fill(yesterday);
    await page.getByRole('button',{name:'Go',exact:true}).click();
    await page.getByRole('link',{name:'Agenda',exact:true}).click();
    await page.getByRole('link',{name:'Update outcome',exact:true}).first().click();
    await page.getByRole('heading',{name:'Attendance',exact:true}).waitFor();

    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:'Mark all present'}).click();
    await page.getByRole('combobox',{name:'Data Structures outcome at 09:00'}).selectOption('absent');
    await viewportFits(page);
    await snap(page,'mobile-check-in');
    await page.getByRole('button',{name:'Save 2 outcomes'}).click();
    await page.getByRole('status').filter({hasText:'Attendance saved.'}).waitFor();
    await page.getByText('Absent',{exact:true}).filter({visible:true}).waitFor();
    await nav(page).getByRole('link',{name:'Overview',exact:true}).click();
    await page.getByText('64.29%',{exact:true}).waitFor();
    assert.equal(await page.locator('.check-count').textContent(),'0');
    await page.setViewportSize({width:1440,height:1000});
    await snap(page,'desktop-overview');
    await page.setViewportSize({width:390,height:844});

    await nav(page).getByRole('link',{name:'Leave planner'}).click();
    await page.getByLabel('First date').fill(tomorrow);
    await page.getByLabel('Last date').fill(tomorrow);
    await page.getByRole('button',{name:'Simulate leave'}).click();
    await page.getByRole('heading',{name:'Impact by subject'}).waitFor();
    await page.getByText('theory · 1 class · 2 periods missed',{exact:true}).waitFor();
    await viewportFits(page);
    await snap(page,'mobile-leave');
    await page.getByRole('link',{name:'Account security',exact:true}).click();
    await page.getByText(/Account deletion requires verified email delivery/).waitFor();
    assert.equal(await page.getByRole('button',{name:'Email me a deletion code'}).count(),0);
    const deletion = await page.evaluate(async()=>fetch('/api/v1/account/deletion',{
      method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:'{}',
    }).then(response=>response.status));
    assert.equal(deletion,503);

    await nav(page).getByRole('link',{name:'Subjects',exact:true}).click();
    await page.getByRole('heading',{name:'Theory attendance'}).waitFor();
    await viewportFits(page);
    await snap(page,'mobile-subjects');
    await page.setViewportSize({width:1440,height:1000});
    await nav(page).getByRole('link',{name:'Settings',exact:true}).click();
    await page.getByRole('heading',{name:'Complete your student profile'}).waitFor();
    await viewportFits(page);
    await snap(page,'desktop-settings');
    const another = await browser.newPage({viewport:{width:390,height:844}});
    another.setDefaultTimeout(8000);
    await login(another,'student-b@example.test');
    await another.getByText('PV001 — Private subject').waitFor();
    assert.equal(await another.getByText(/CS301/).count(),0);
    await another.goto(origin+'/app?semester_id='+semester);
    await another.getByText('Choose a semester',{exact:true}).last().waitFor();
    assert.deepEqual(errors,[]);
  } catch (error) {
    if (log.length) console.error(log.join(''));
    throw error;
  } finally {
    if (browser) await browser.close();
    if (child) child.kill();
    if (backend) await new Promise(resolve=>backend.close(resolve));
    await db.close();
  }
});
