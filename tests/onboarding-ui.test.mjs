import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { chromium } from 'playwright-core';

// Isolated production-app browser test. No hosted user or data is touched.
test('mobile wizard saves, resumes, reviews and retries Finish into the subject workspace',{timeout:60000},async()=>{
 const owner='10000000-0000-4000-8000-000000000001',sid='20000000-0000-4000-8000-000000000001',now=new Date().toISOString();
 let draft=null,published=false,finishCalls=0;const finishKeys=[];
 const profile={id:owner,display_name:'Fictional browser student',timezone:'Asia/Kolkata',created_at:now,updated_at:now,college:null,university:null,course_branch:null,academic_year:null,enrollment_number:null,attendance_target_bps:7500,reminders_enabled:false,active_semester_id:null};
 const backend=createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');const path=new URL(req.url,'http://localhost').pathname;
  const send=value=>res.end(JSON.stringify(value));
  if(path==='/auth/v1/user')return send({id:owner,email:'browser@example.test',email_confirmed_at:now});
  if(path==='/rest/v1/rpc/account_session_live')return send(true);
  if(path==='/rest/v1/student_profiles'){if(req.method==='POST'){res.statusCode=201;return send(null);}return send({...profile,active_semester_id:published?sid:null});}
  if(path==='/rest/v1/semesters')return send(published?[{id:sid,name:draft.payload.semester.name,...draft.payload.semester,archived_at:null,created_at:now,updated_at:now,onboarding_completed_at:now}]:[]);
  if(path==='/rest/v1/courses')return send(published?draft.payload.courses:[]);
  if(['/rest/v1/lecture_occurrences','/rest/v1/attendance_policies','/rest/v1/opening_attendance_balances','/rest/v1/assignments'].includes(path))return send([]);
  if(path==='/rest/v1/onboarding_drafts')return send(draft&&!published?[draft]:[]);
  if(path==='/rest/v1/rpc/onboarding_save'){
   let text='';for await(const chunk of req)text+=chunk;const {body}=JSON.parse(text);
   if(body.expected_version!==(draft?.version??0))return send({status:409});
   draft={...body,version:body.expected_version+1,status:'draft',updated_at:now};return send({status:200,data:draft});
  }
  if(path==='/rest/v1/rpc/onboarding_finish'){
   let text='';for await(const chunk of req)text+=chunk;const body=JSON.parse(text);finishKeys.push(body.request_key);finishCalls++;
   if(finishCalls===1){res.statusCode=400;return send({code:'23514',message:'Simulated validation failure'});}
   published=true;return send({status:200,data:{semester_id:sid,completed:true}});
  }
  res.statusCode=500;return send({error:'Unexpected stub path'});
 });
 await new Promise(resolve=>backend.listen(0,'127.0.0.1',resolve));
 const port=3420,origin=`http://localhost:${port}`;
 const child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--port',String(port)],{windowsHide:true,stdio:'ignore',env:{...process.env,APP_URL:origin,NEXT_PUBLIC_SUPABASE_URL:`http://127.0.0.1:${backend.address().port}`,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'local-stub'}});
 let browser;
 try{
  let ready=false;for(let i=0;i<60;i++){try{ready=(await fetch(origin)).ok;}catch{}if(ready)break;await setTimeout(200);}assert.ok(ready);
  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE??(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined)});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');const exp=Math.floor(Date.now()/1000)+3600;
  await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode({access_token:[encode({alg:'HS256'}),encode({sub:owner,exp}),'stub'].join('.'),refresh_token:'stub',expires_at:exp}),domain:'localhost',path:'/',httpOnly:true,sameSite:'Lax'}]);
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/app/onboarding');await page.getByLabel('Semester name (required)').fill('Fictional browser autumn');
  await page.getByLabel('Academic year (required)').fill('2026–27');await page.getByLabel('Teaching start (required)').fill('2026-07-01');await page.getByLabel('Teaching end (required)').fill('2026-12-01');
  if(process.env.BLOCK_A_SCREENSHOTS){
   await mkdir(process.env.BLOCK_A_SCREENSHOTS,{recursive:true});
   await page.screenshot({path:join(process.env.BLOCK_A_SCREENSHOTS,'mobile-onboarding.png'),fullPage:true});
  }
  await page.getByRole('button',{name:'Save draft',exact:true}).click();await page.getByRole('status').filter({hasText:'Draft saved'}).waitFor();
  await page.reload();await page.getByRole('status').filter({hasText:'Saved draft restored'}).waitFor();assert.equal(await page.getByLabel('Semester name (required)').inputValue(),'Fictional browser autumn');
  const next=async()=>{await page.getByRole('button',{name:'Next',exact:true}).click();};
  await next();await page.getByRole('heading',{name:'Step 2 of 7: Holidays and exceptions'}).waitFor();
  await page.getByRole('button',{name:'Add exception',exact:true}).click();await page.getByLabel('name',{exact:true}).fill('Fictional break');await page.getByLabel('starts on',{exact:true}).fill('2026-08-01');await page.getByLabel('ends on',{exact:true}).fill('2026-08-02');
  await next();await page.getByLabel('branch (optional)',{exact:true}).fill('Computing');await next();
  await page.getByRole('button',{name:'Add course',exact:true}).click();await page.getByLabel('name (required)',{exact:true}).fill('Computing');await page.getByLabel('code (required)',{exact:true}).fill('CS101');
  await next();await page.getByRole('heading',{name:'Step 5 of 7: Attendance rules'}).waitFor();await next();
  await page.getByRole('button',{name:'Add opening balance',exact:true}).click();await page.getByRole('combobox').first().selectOption({label:'CS101 — Computing'});
  await page.getByLabel('conducted',{exact:true}).fill('20');await page.getByLabel('attended',{exact:true}).fill('15');await page.getByLabel('excused',{exact:true}).fill('1');await page.getByLabel('cutoff on',{exact:true}).fill('2026-09-01');
  await next();await page.getByRole('heading',{name:'Step 7 of 7: Review'}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.getByRole('button',{name:'Finish setup',exact:true}).click();await page.getByRole('alert').filter({hasText:'Your draft is safe'}).waitFor();
  await page.getByRole('button',{name:'Finish setup',exact:true}).click();await page.waitForURL('**/app?semester_id=*');await page.getByRole('heading',{name:'Your subjects',exact:true}).waitFor();
  assert.match(await page.locator('main').innerText(),/CS101 — Computing/);assert.equal(finishCalls,2);assert.equal(finishKeys[0],finishKeys[1]);assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();child.kill();await new Promise(resolve=>backend.close(resolve));}
});

