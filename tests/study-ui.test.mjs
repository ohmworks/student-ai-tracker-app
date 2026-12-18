import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import webpush from 'web-push';
import { chromium } from 'playwright-core';
import { academicDate, computing, createDatabase, migrate, seedSchedule, semester, weekday } from './fixtures/schedule-db.mjs';
import { localSupabase, samplePassword } from './fixtures/schedule-supabase.mjs';

function pdf(lines, pageCount=1) {
  const escape = text => text.replace(/[()\\]/g,'\\$&');
  const stream='BT /F1 12 Tf 50 760 Td '+lines.map(line=>'('+escape(line)+') Tj 0 -20 Td').join(' ')+' ET';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids ['+Array.from({length:pageCount},(_,index)=>(5+index)+' 0 R').join(' ')+'] /Count '+pageCount+' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream',
    ...Array.from({length:pageCount},()=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>'),
  ];
  let content='%PDF-1.4\n';
  const offsets=[0];
  for(const [index,object] of objects.entries()){
    offsets.push(Buffer.byteLength(content));
    content+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
  }
  const xref=Buffer.byteLength(content);
  content+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(offset=>
    String(offset).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(content);
}

test('Chrome walkthrough with real local PDF extraction and an explicitly stubbed tutor transport',{timeout:90000},async()=>{
  const db=await createDatabase();
  let backend, child, browser, page, second;
  const logs=[];
  const future=academicDate(4);
  const tomorrow=academicDate(1);
  const workerKey='study-browser-worker';
  const cron='study-browser-cron';
  const origin='http://localhost:3426';
  const vapid=webpush.generateVAPIDKeys();
  const snap=async(page,name)=>{
    if(!process.env.BLOCK_B_SCREENSHOTS)return;
    await mkdir(process.env.BLOCK_B_SCREENSHOTS,{recursive:true});
    await page.screenshot({path:join(process.env.BLOCK_B_SCREENSHOTS,name+'.png'),fullPage:true});
  };
  try{
    await db.exec('create role service_role nologin');
    await migrate(db,9);
    await seedSchedule(db);
    backend=await localSupabase(db,{workerKey});
    child=spawn(process.execPath,['--import','./tests/fixtures/study-provider.mjs','node_modules/next/dist/bin/next','start','--port','3426'],{
      windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,APP_URL:origin,NEXT_TELEMETRY_DISABLED:'1',
        TRACKER_OPEN_AUTH:'false',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+backend.address().port,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'browser-fixture',TRACKER_WORKER_SERVICE_KEY:workerKey,TRACKER_CRON_SECRET:cron,
        ANTHROPIC_API_KEY:'browser-test-transport',ANTHROPIC_MODEL:'test-only',AI_PROVIDER:'anthropic',AI_API_KEY:'',AI_MODEL:'',AI_BASE_URL:'',
        TRACKER_GOOGLE_CLIENT_ID:'',TRACKER_GOOGLE_CLIENT_SECRET:'',
        TRACKER_VAPID_PUBLIC_KEY:vapid.publicKey,TRACKER_VAPID_PRIVATE_KEY:vapid.privateKey,TRACKER_VAPID_SUBJECT:'mailto:test@example.test'},
    });
    child.stdout.on('data',data=>logs.push(String(data)));
    child.stderr.on('data',data=>logs.push(String(data)));
    let ready=false;
    for(let attempt=0;attempt<60&&!ready;attempt++){
      try{ready=(await fetch(origin,{signal:AbortSignal.timeout(1000)})).ok;}catch{}
      if(!ready)await setTimeout(200);
    }
    assert.ok(ready);
    const tick=async()=>{
      const result=await fetch(origin+'/api/internal/study-worker',{method:'POST',headers:{Authorization:'Bearer '+cron}});
      assert.equal(result.status,200,await result.text());
    };
    const denied=await fetch(origin+'/api/internal/study-worker',{method:'POST'});
    assert.equal(denied.status,404);
    browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE ??
      (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined)});
    page=await browser.newPage({viewport:{width:1280,height:900}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(8000);
    async function signIn(tab,email){
      await tab.goto(origin+'/auth/login');
      await tab.getByLabel('Email').fill(email);
      await tab.getByLabel('Password').fill(samplePassword);
      await tab.getByRole('button',{name:'Sign in',exact:true}).click();
      await tab.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    }
    async function upload(tab,name,buffer,button){
      await tab.locator('input[name=document]').setInputFiles({name,buffer,mimeType:'application/pdf'});
      await tab.getByRole('button',{name:button,exact:true}).click();
    }
    await signIn(page,'student-a@example.test');
    await page.getByRole('link',{name:'Open timetable'}).click();
    await page.getByRole('link',{name:'Import timetable'}).click();
    await upload(page,'wrong.pdf',Buffer.from('wrong content'),'Upload timetable');
    await page.getByText(/Choose a PDF, JPG or PNG/).waitFor();
    await upload(page,'large.pdf',Buffer.alloc(3*1024*1024+1),'Upload timetable');
    await page.getByText('Choose a file of 3 MiB or less.',{exact:true}).waitFor();
    await upload(page,'too many pages.pdf',pdf(['A sample page'],16),'Upload timetable');
    await page.getByText('Choose a PDF with at most 15 pages.',{exact:true}).waitFor();
    const day=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][weekday(tomorrow)-1];
    await upload(page,'Weekly classes.pdf',pdf([day+' 17:30-18:10 CS 03 | Lecture | Batch B2']),'Upload timetable');
    await page.getByText('File uploaded. Processing is queued.').waitFor();
    await tick();
    await page.getByRole('button',{name:'Refresh processing status'}).click();
    await page.getByRole('heading',{name:'Review extracted classes'}).waitFor();
    await page.getByRole('button',{name:'Preview original'}).click();
    const original=page.getByRole('img',{name:'Original: Weekly classes.pdf · page 1'});
    const inline=await page.request.get(origin+await page.getByRole('link',{name:'Download original'}).getAttribute('href')+'?preview=1&page=1');
    assert.equal(inline.status(),200,inline.ok()?'':await inline.text());
    await original.waitFor();
    await original.evaluate(image=>image.decode());
    assert.match(inline.headers()['content-disposition'],/^inline/);
    assert.equal(inline.headers()['content-type'],'image/png');
    const row=page.locator('fieldset').first();
    assert.equal(await row.locator('select[name$="-course"]').inputValue(),'');
    await row.locator('select[name$="-course"]').selectOption(computing);
    await row.getByLabel('End',{exact:true}).fill('18:15');
    await page.getByLabel('Effective from').fill(tomorrow);
    await page.getByRole('checkbox',{name:/I reviewed/}).check();
    await snap(page,'01-timetable-review');
    const invalid=await page.getByRole('button',{name:'Activate timetable',exact:true}).evaluate(button=>
      [...button.form.elements].filter(field=>field.validity&&!field.validity.valid).map(field=>[field.name,field.validationMessage]));
    assert.deepEqual(invalid,[]);
    const activated=page.waitForResponse(response=>response.url().endsWith('/api/v1/study')&&response.request().method()==='POST');
    await page.getByRole('button',{name:'Activate timetable',exact:true}).click();
    const activationResponse=await activated;
    assert.equal(activationResponse.status(),200,activationResponse.ok()?'':await activationResponse.text());
    await page.getByText('Reviewed classes were added to your timetable.').waitFor();
    await page.getByText(/17:30–18:15/).first().waitFor();
    await snap(page,'activated-timetable');

    await page.getByRole('navigation',{name:'Workspace'}).getByRole('link',{name:'Deadlines',exact:true}).click();
    await page.getByLabel('Title',{exact:true}).fill('Stack algorithms exam');
    await page.locator('select[name=course]').selectOption(computing);
    await page.getByLabel('Category').selectOption('exam');
    await page.getByLabel(/Deadline \(/).fill(future+'T23:00');
    await page.getByLabel('Estimated effort (minutes)').fill('90');
    await page.getByRole('button',{name:'Add deadline',exact:true}).click();
    await page.getByText('Stack algorithms exam',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Google Classroom'}).click();
    await page.getByText(/Classroom access is unavailable/).waitFor();
    await page.getByRole('link',{name:'Overview',exact:true}).click();
    await page.getByText('Stack algorithms exam',{exact:true}).waitFor();
    await snap(page,'deadline-overview');

    await page.getByRole('link',{name:'AI tutor',exact:true}).click();
    const tutorSubject=page.getByRole('link',{name:/CS301.*Data Structures/});
    await tutorSubject.click();
    await page.waitForURL(url=>url.searchParams.get('course')===computing);
    await page.locator('nav[aria-label="Tutor subjects"] a[aria-current=page]').filter({hasText:'CS301'}).waitFor();
    await upload(page,'Stack notes.pdf',pdf(['A stack uses last-in first-out order.']),'Upload notes');
    await page.getByText('File uploaded. Processing is queued.').waitFor();
    await tick();
    await page.getByRole('button',{name:'Refresh processing status'}).click();
    await page.getByText(/1 pages indexed/).waitFor();
    const privateUrl=await page.getByRole('link',{name:'Download original'}).getAttribute('href');
    await page.getByLabel('Your question').fill('How does a stack remove data?');
    await page.getByRole('button',{name:'Ask tutor',exact:true}).click();
    await page.getByText('From your notes',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Stack notes.pdf · page 1'}).waitFor();
    await snap(page,'02-tutor-test-transport');
    await page.getByLabel('Your question').fill('Does the stack image question contain an invalid citation?');
    await page.locator('input[name=image]').setInputFiles({name:'question.png',mimeType:'image/png',buffer:
      Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j22cAAAAASUVORK5CYII=','base64')});
    await page.getByRole('button',{name:'Ask tutor',exact:true}).click();
    await page.getByText('Notes didn’t contain enough evidence',{exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Stack notes.pdf · page 1'}).count(),1);
    const exported=await page.request.get(origin+'/api/v1/account/export?include=documents');
    assert.equal(exported.status(),200);
    const archive=await exported.json();
    const stack=archive.original_documents.find(row=>row.original.filename==='Stack notes.pdf');
    assert.match(Buffer.from(stack.original.base64,'base64').toString(),/last-in first-out/);

    await page.getByRole('link',{name:'Study planner',exact:true}).click();
    await page.getByRole('heading',{name:'Study planner',exact:true}).waitFor();
    await page.getByRole('button',{name:'Generate plan',exact:true}).click();
    const first=page.getByRole('group',{name:'Proposed session 1'});
    await first.waitFor();
    const planned=await first.getByLabel('End',{exact:true}).inputValue();
    assert.ok(planned<=tomorrow+'T17:30');
    await first.getByLabel('Title',{exact:true}).fill('Review stack operations');
    await snap(page,'03-study-plan');
    await page.getByRole('button',{name:'Accept study plan'}).click();
    await page.getByText('Study plan accepted.',{exact:true}).waitFor();
    await page.getByText('Review stack operations',{exact:true}).waitFor();
    await page.reload();
    await page.getByText('Review stack operations',{exact:true}).waitFor();

    second=await browser.newPage({viewport:{width:390,height:844}});
    second.setDefaultTimeout(8000);
    await signIn(second,'student-b@example.test');
    const foreign=await second.request.get(origin+privateUrl);
    assert.equal(foreign.status(),404);
    await second.getByRole('link',{name:'AI tutor',exact:true}).click();
    assert.equal(await second.getByText('Stack notes.pdf',{exact:true}).count(),0);
    const cdp=await second.context().newCDPSession(second);
    const {targetInfo}=await cdp.send('Target.getTargetInfo');
    await cdp.send('Browser.setPermission',{permission:{name:'notifications'},setting:'denied',origin,
      browserContextId:targetInfo.browserContextId});
    await second.goto(origin+'/app/inbox');
    await second.getByRole('heading',{name:'Notifications',exact:true}).waitFor();
    assert.equal(await second.evaluate(()=>Notification.permission),'denied');
    await second.getByText('Browser permission is blocked.',{exact:false}).waitFor();
    await snap(second,'04-notifications-denied');
    assert.ok(await second.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]);
  }catch(error){
    if (second ?? page) logs.push(await (second ?? page).locator('main').ariaSnapshot().catch(()=>'No page snapshot'));
    throw new Error(logs.join(''),{cause:error});
  }
  finally{
    await browser?.close();
    child?.kill();
    if(backend)await new Promise(resolve=>backend.close(resolve));
    await db.close();
  }
});
