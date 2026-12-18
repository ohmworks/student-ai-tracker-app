import assert from 'node:assert/strict';
import { onboardingFixtures } from './fixtures/onboarding.ts';
export async function verifyPublication(db) {
 const a='11000000-0000-4000-8000-000000000001', b='11000000-0000-4000-8000-000000000002';
 await db.exec(`insert into auth.users(id) values('${a}'),('${b}');
 insert into auth.sessions(id,user_id) values('91000000-0000-4000-8000-000000000001','${a}'),('91000000-0000-4000-8000-000000000002','${b}');
 insert into public.student_profiles(id) values('${a}'),('${b}'); set role authenticated;`);
 const identity=async(owner,session)=>{await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[owner,JSON.stringify({sub:owner,session_id:session})]);};
 const rpc=async(fn,body,key=crypto.randomUUID())=>(await db.query(`select public.${fn}($1::uuid,$2::jsonb) as result`,[key,JSON.stringify(body)])).rows[0].result;
 await identity(a,'91000000-0000-4000-8000-000000000001');
 const payload=onboardingFixtures().midsemester,id=crypto.randomUUID();
 let saved=await rpc('onboarding_save',{id,semester_id:null,step:7,payload,expected_version:0});assert.equal(saved.status,200);
 const finish={id,expected_version:1,set_active:true},key=crypto.randomUUID();
 const first=await rpc('onboarding_finish',finish,key);assert.equal(first.status,200);const sid=first.data.semester_id;
 assert.deepEqual(await rpc('onboarding_finish',finish,key),first);
 assert.deepEqual(await rpc('onboarding_finish',finish),first);
 assert.equal((await rpc('onboarding_finish',{...finish,set_active:false},key)).status,409);
 assert.equal((await db.query('select count(*)::int n from public.courses')).rows[0].n,2);
 assert.equal((await db.query('select active_semester_id from public.student_profiles')).rows[0].active_semester_id,sid);
 assert.equal((await db.query('select status from public.onboarding_drafts')).rows[0].status,'completed');
 assert.equal((await db.query('select count(*)::int n from public.opening_attendance_balances')).rows[0].n,2);
 const exported=(await db.query('select public.account_export() result')).rows[0].result;assert.equal(exported.attendance_policies.length,2);
 // Editing published subjects retains IDs, course membership and historical policies.
 const stamp=(await db.query('select updated_at::text stamp from public.semesters')).rows[0].stamp;
 const edit=structuredClone(payload);edit.courses[0].name='Reviewed computing';edit.courses[0].threshold_bps=8000;
 const editId=crypto.randomUUID();saved=await rpc('onboarding_save',{id:editId,semester_id:sid,semester_updated_at:stamp,step:7,payload:edit,expected_version:0});assert.equal(saved.status,200);
 const edited=await rpc('onboarding_finish',{id:editId,expected_version:1,set_active:false});assert.equal(edited.status,200);
 assert.equal((await db.query('select count(*)::int n from public.courses')).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from public.attendance_policies')).rows[0].n,2);
 // Changing an exception scope is explicit replacement, never an ignored update.
 const scoped=structuredClone(edit);scoped.exceptions[0].course_id=scoped.courses[0].id;
 const scopeId=crypto.randomUUID(),scopeStamp=(await db.query('select updated_at::text stamp from public.semesters')).rows[0].stamp;
 await rpc('onboarding_save',{id:scopeId,semester_id:sid,semester_updated_at:scopeStamp,step:7,payload:scoped,expected_version:0});
 await assert.rejects(()=>rpc('onboarding_finish',{id:scopeId,expected_version:1,set_active:false}),e=>e.code==='23514');
 await rpc('onboarding_save',{id:scopeId,semester_id:sid,semester_updated_at:scopeStamp,step:7,payload:scoped,expected_version:1,discard:true});
 // A late constraint failure must roll back the semester, courses and completion.
 const invalid=structuredClone(payload);invalid.courses.forEach(c=>{const old=c.id;c.id=crypto.randomUUID();invalid.balances.filter(b=>b.course_id===old).forEach(b=>{b.course_id=c.id;b.id=crypto.randomUUID();});invalid.exceptions.filter(e=>e.course_id===old).forEach(e=>e.course_id=c.id);});invalid.exceptions.forEach(e=>e.id=crypto.randomUUID());invalid.balances[0].attended='999';
 const badId=crypto.randomUUID();await rpc('onboarding_save',{id:badId,semester_id:null,step:7,payload:invalid,expected_version:0});
 await assert.rejects(()=>rpc('onboarding_finish',{id:badId,expected_version:1,set_active:true}),e=>e.code==='23514');
 assert.equal((await db.query('select count(*)::int n from public.semesters')).rows[0].n,1);
 assert.equal((await db.query('select status from public.onboarding_drafts where id=$1',[badId])).rows[0].status,'draft');
 await rpc('onboarding_save',{id:badId,semester_id:null,step:7,payload:invalid,expected_version:1,discard:true});
 const staleId=crypto.randomUUID(),stamp2=(await db.query('select updated_at::text stamp from public.semesters')).rows[0].stamp;
 await rpc('onboarding_save',{id:staleId,semester_id:sid,semester_updated_at:stamp2,step:7,payload:edit,expected_version:0});
 await db.query('update public.courses set name=$1 where id=$2',['Changed elsewhere',payload.courses[0].id]);
 assert.equal((await rpc('onboarding_finish',{id:staleId,expected_version:1,set_active:false})).status,409);
 await identity(b,'91000000-0000-4000-8000-000000000002');
 assert.equal((await rpc('onboarding_finish',finish)).status,404);
 assert.equal((await db.query('select count(*)::int n from public.courses')).rows[0].n,0);
 await db.exec(`reset role; delete from auth.users where id in ('${a}','${b}');`);
 assert.equal((await db.query('select count(*)::int n from public.onboarding_drafts')).rows[0].n,0);
}

