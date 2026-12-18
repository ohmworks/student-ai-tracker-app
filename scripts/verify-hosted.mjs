import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { onboardingFixtures } from '../tests/fixtures/onboarding.ts';
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,token=process.env.SUPABASE_ACCESS_TOKEN;
if(!url||!key||!token||!process.env.TEST_EMAIL_A||!process.env.TEST_PASSWORD_A)throw new Error('Configure Supabase management access and TEST_EMAIL_A / TEST_PASSWORD_A.');
const ref=new URL(url).hostname.split('.')[0];if(!/^[a-z]{20}$/.test(ref))throw new Error('Unexpected project reference');
const options={auth:{persistSession:false,autoRefreshToken:false}};
async function management(path,body){const r=await fetch(`https://api.supabase.com/v1/projects/${ref}${path}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});if(!r.ok)throw new Error(`Management ${path}: ${r.status}`);return r.json();}
const apiKeys=await management('/api-keys');const serviceKey=apiKeys.find(k=>k.name==='service_role')?.api_key;if(!serviceKey)throw new Error('No server-side test administration key available');
const admin=createClient(url,serviceKey,options),a=createClient(url,key,options),b=createClient(url,key,options);
const checked=(r)=>{if(r.error)throw new Error(`Supabase operation failed: ${r.error.code??r.error.status}`);return r.data;};
let bId,aId,oldActive;const createdSemesters=[],createdDrafts=[];const report=[];
try{
 const signed=checked(await a.auth.signInWithPassword({email:process.env.TEST_EMAIL_A,password:process.env.TEST_PASSWORD_A}));aId=signed.user.id;assert.ok(signed.user.email_confirmed_at);assert.equal(checked(await a.rpc('account_session_live')),true);
 oldActive=checked(await a.from('student_profiles').select('active_semester_id').eq('id',aId).single()).active_semester_id;
 const password=crypto.randomUUID()+crypto.randomUUID(),email=`block3-isolation-${crypto.randomUUID()}@example.test`;
 bId=checked(await admin.auth.admin.createUser({email,password,email_confirm:true})).user.id;
 checked(await b.auth.signInWithPassword({email,password}));checked(await b.from('student_profiles').insert({id:bId}));
 report.push('Two real confirmed Auth users with live sessions');
 const payload=onboardingFixtures().midsemester;
 const mapping=new Map(payload.courses.map(c=>[c.id,crypto.randomUUID()]));payload.courses.forEach(c=>c.id=mapping.get(c.id));payload.exceptions.forEach(e=>{e.id=crypto.randomUUID();if(e.course_id)e.course_id=mapping.get(e.course_id);});payload.balances.forEach(v=>{v.id=crypto.randomUUID();v.course_id=mapping.get(v.course_id);});payload.semester.name='Disposable Block 3 verification '+new Date().toISOString();
 // Attach the draft to a disposable semester so an existing new-semester draft is untouched.
 const semester=checked(await a.rpc('account_write',{operation:'semester',request_key:crypto.randomUUID(),body:{id:crypto.randomUUID(),name:payload.semester.name,starts_on:payload.semester.starts_on,ends_on:payload.semester.ends_on}}));assert.equal(semester.status,201);const sid=semester.data.id;createdSemesters.push(sid);
 const stamp=checked(await a.rpc('onboarding_context',{semester:sid})).semester_updated_at;
 const id=crypto.randomUUID();createdDrafts.push(id);const save={id,semester_id:sid,semester_updated_at:stamp,step:7,payload,expected_version:0};const saveKey=crypto.randomUUID();
 const saved=checked(await a.rpc('onboarding_save',{request_key:saveKey,body:save}));assert.equal(saved.status,200);assert.deepEqual(checked(await a.rpc('onboarding_save',{request_key:saveKey,body:save})),saved);
 assert.equal(checked(await a.from('onboarding_drafts').select('payload').eq('id',id).single()).payload.courses.length,2);
 assert.deepEqual(checked(await b.from('onboarding_drafts').select('id').eq('id',id)),[]);
 assert.equal(checked(await b.rpc('onboarding_finish',{request_key:crypto.randomUUID(),body:{id,expected_version:1,set_active:false}})).status,404);
 assert.equal(checked(await b.rpc('onboarding_save',{request_key:crypto.randomUUID(),body:{...save,id:crypto.randomUUID()}})).status,404);
 const finish={id,expected_version:1,set_active:true},finishKey=crypto.randomUUID();
 // Distinct concurrent keys serialize on the profile/draft and return one result.
 const [one,two]=await Promise.all([a.rpc('onboarding_finish',{request_key:finishKey,body:finish}),a.rpc('onboarding_finish',{request_key:crypto.randomUUID(),body:finish})]);
 const published=checked(one);assert.equal(published.status,200);assert.deepEqual(checked(two),published);assert.deepEqual(checked(await a.rpc('onboarding_finish',{request_key:finishKey,body:finish})),published);
 assert.equal(checked(await a.from('courses').select('id').eq('semester_id',sid)).length,2);assert.equal(checked(await a.from('student_profiles').select('active_semester_id').eq('id',aId).single()).active_semester_id,sid);
 assert.deepEqual(checked(await b.from('courses').select('id').eq('semester_id',sid)),[]);
 const forbidden=await b.from('courses').insert({semester_id:sid,name:'Forbidden',code:'FORBIDDEN'});assert.ok(forbidden.error);
 const forbiddenUpdate=checked(await b.from('courses').update({name:'Forbidden'}).eq('id',payload.courses[0].id).select('id'));assert.deepEqual(forbiddenUpdate,[]);
 report.push('Hosted draft persistence, concurrent Finish, retry, active selection and subject publication');report.push('Cross-owner read, update, foreign-key and Finish rejection');
 const context=checked(await a.rpc('onboarding_context',{semester:sid}));context.payload.courses[0].name='Reviewed disposable subject';context.payload.balances[0].attended='1';
 const editId=crypto.randomUUID();createdDrafts.push(editId);assert.equal(checked(await a.rpc('onboarding_save',{request_key:crypto.randomUUID(),body:{id:editId,semester_id:sid,semester_updated_at:context.semester_updated_at,payload:context.payload,step:7,expected_version:0}})).status,200);
 assert.equal(checked(await a.rpc('onboarding_finish',{request_key:crypto.randomUUID(),body:{id:editId,expected_version:1,set_active:false}})).status,200);
 const after=checked(await a.rpc('onboarding_context',{semester:sid}));assert.equal(after.payload.courses[0].name,'Reviewed disposable subject');assert.equal(after.payload.balances[0].attended,'1');
 report.push('Hosted subject editing and opening-balance correction preserve canonical identities');
 const invalid=structuredClone(after.payload);invalid.balances[0].attended='1000000';const badId=crypto.randomUUID();createdDrafts.push(badId);
 assert.equal(checked(await a.rpc('onboarding_save',{request_key:crypto.randomUUID(),body:{id:badId,semester_id:sid,semester_updated_at:after.semester_updated_at,payload:invalid,step:7,expected_version:0}})).status,200);
 assert.ok((await a.rpc('onboarding_finish',{request_key:crypto.randomUUID(),body:{id:badId,expected_version:1,set_active:true}})).error);
 assert.equal(checked(await a.from('onboarding_drafts').select('status').eq('id',badId).single()).status,'draft');assert.deepEqual(checked(await a.rpc('onboarding_context',{semester:sid})),after);
 const exported=checked(await a.rpc('account_export'));assert.ok(exported.onboarding_drafts.some(d=>d.id===badId));assert.ok(exported.opening_attendance_balances.some(v=>v.id===payload.balances[0].id));
 assert.ok(!checked(await b.rpc('account_export')).semesters.some(s=>s.id===sid));report.push('Late validation rollback preserves draft and live data; owner-only exports include new entities');
 const access=checked(await b.auth.getSession()).session.access_token;checked(await b.auth.signOut({scope:'local'}));
 const revoked=createClient(url,key,{...options,global:{headers:{Authorization:`Bearer ${access}`}}});assert.equal(checked(await revoked.rpc('account_session_live')),false);assert.deepEqual(checked(await revoked.from('courses').select('id')),[]);report.push('Revoked real JWT is blocked by live-session RLS');
 console.log(JSON.stringify({passed:report},null,2));
} finally {
 if(aId&&oldActive!==undefined)checked(await admin.from('student_profiles').update({active_semester_id:oldActive}).eq('id',aId));
 // IDs below were created by this invocation; never delete all records of the preset account.
 if(createdSemesters.length)checked(await admin.from('semesters').delete().eq('owner_id',aId).in('id',createdSemesters));
 if(createdDrafts.length)checked(await admin.from('onboarding_drafts').delete().eq('owner_id',aId).in('id',createdDrafts));
 if(bId)checked(await admin.auth.admin.deleteUser(bId));
 await a.auth.signOut({scope:'local'});await b.auth.signOut({scope:'local'});
 console.log(JSON.stringify({cleanup:true,presetAccountPreserved:true}));
}
