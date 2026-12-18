import { test } from 'node:test';
import assert from 'node:assert/strict';
import { academicDate, computing, createDatabase, identity, migrate, other, otherCourse, owner, rpc,
  secondSemester, seedSchedule, semester, weekly } from './fixtures/schedule-db.mjs';

const args = values => values.map((_,index)=>'$'+(index+1)).join(',');
async function call(db,name,...values) {
  const query = await db.query('select public.'+name+'('+args(values)+') as result',
    values.map(value => value && typeof value==='object' ? JSON.stringify(value) : value));
  return query.rows[0].result;
}
const write = (db,input,key=crypto.randomUUID()) => rpc(db,'block_b_mutate',{semester_id:semester,...input},key);
const original = (db,id) => call(db,'block_b_original',id);
const document = (id,kind='notes',overrides={}) => ({
  id,semester_id:semester,course_id:kind==='timetable'?null:computing,kind,filename:'Course material.pdf',
  mime:'application/pdf',pages:1,base64:Buffer.from('fixture-storage-bytes').toString('base64'),...overrides,
});
const claim = db => call(db,'block_b_claim');
const finishDoc = (db,job,result,code=null,delay=null) => call(db,'block_b_finish_document',job.id,job.lease,result,code,delay);

test('Block B ownership, fenced retries, atomic activation, civil deadlines, sync and reminder lifecycle',async t=>{
  const db=await createDatabase();
  t.after(()=>db.close());
  await db.exec('create role service_role nologin');
  await migrate(db,9);
  await seedSchedule(db);
  const docId=crypto.randomUUID();
  const importId=crypto.randomUUID();
  const today=academicDate();
  const future=academicDate(7);
  const setService=()=>db.exec('reset role; set role service_role');
  const setOwner=()=>identity(db,owner);
  const setOther=()=>identity(db,other);
  async function expire() {
    await db.exec("reset role; update private.block_b_jobs set lease_until=now()-interval '1 second' where state='running';");
  }
  async function dueJobs() {
    await db.exec("reset role; update private.block_b_jobs set run_after=now()-interval '1 second' where state='queued';");
    await setService();
  }

  await t.test('private raw bytes, stale lease fencing, retries and filtered page retrieval',async()=>{
    await setOther();
    assert.equal(await original(db,docId),null);
    await assert.rejects(()=>claim(db),{code:'42501'});
    await setService();
    await assert.rejects(()=>call(db,'block_b_upload',owner,document(docId,'notes',{course_id:otherCourse})),{code:'42501'});
    await assert.rejects(()=>call(db,'block_b_upload',owner,document(docId,'notes',{pages:16})),{code:'23514'});
    assert.equal((await call(db,'block_b_upload',owner,document(docId))).state,'queued');
    await call(db,'block_b_upload',owner,document(docId));
    const expired=await claim(db);
    assert.equal(expired.document_id,docId);
    await expire();
    await setService();
    assert.equal(await finishDoc(db,expired,{pages:[]}),false);
    assert.equal(await claim(db),null);
    await dueJobs();
    const retried=await claim(db);
    assert.equal(retried.attempts,2);
    assert.equal(await finishDoc(db,retried,null,'provider_unavailable',45),true);
    assert.equal(await claim(db),null);
    await dueJobs();
    const final=await claim(db);
    const notes={pages:[{page:1,text:'A stack handles data in last-in first-out order.'}],warning:null};
    assert.equal(await finishDoc(db,final,notes),true);
    assert.equal(await finishDoc(db,final,notes),false);
    await setOther();
    assert.equal(await original(db,docId),null);
    const foreign = await call(db,'block_b_ask',otherCourse,'What is a stack?','short',true,null,crypto.randomUUID());
    assert.equal(foreign.no_sources,true);
    await assert.rejects(()=>call(db,'block_b_ask',computing,'stack','short',true,null,crypto.randomUUID()),{code:'42501'});
    await setOwner();
    assert.equal((await original(db,docId)).filename,'Course material.pdf');
    const turn=crypto.randomUUID();
    const evidence=await call(db,'block_b_ask',computing,'How does a stack order data?','short',true,null,turn);
    assert.equal(evidence.sources[0].id,docId);
    assert.equal(evidence.sources[0].page,1);
    await setService();
    assert.equal(await call(db,'block_b_answer',owner,turn,'Invalid reference',[{id:docId,page:2}]),false);
    assert.equal(await call(db,'block_b_answer',other,turn,'Foreign answer',[]),false);
    assert.equal(await call(db,'block_b_answer',owner,turn,'Last in, first out.',[{id:docId,page:1,name:'Course material.pdf'}]),true);
  });

  await t.test('confirmation inserts only into canonical timetable and replays atomically',async()=>{
    await setService();
    await call(db,'block_b_upload',owner,document(importId,'timetable'));
    const job=await claim(db);
    await finishDoc(db,job,{rows:[],warning:null});
    await setOwner();
    const blank=weekly(future);
    const {operation,semester_id,...row}=blank;
    const duplicate={operation:'activate',document:importId,rows:[row,row]};
    await assert.rejects(()=>write(db,duplicate),{code:'23514'});
    assert.equal((await db.query('select count(*)::int as count from public.timetable_rules')).rows[0].count,0);
    await assert.rejects(()=>write(db,{operation:'activate',document:importId,rows:[{...row,course_id:otherCourse}]}),{code:'23514'});
    const key=crypto.randomUUID();
    const valid={...duplicate,rows:[row]};
    assert.equal((await write(db,valid,key)).status,200);
    assert.equal((await write(db,valid,key)).status,200);
    assert.equal((await write(db,valid)).status,409);
    const dataset=await call(db,'block_b_workspace',semester,'documents');
    assert.ok(dataset.documents[0].activated_at);
  });

  let task;
  await t.test('deadlines preserve UTC, reject gaps, and generated sessions are atomically conflict-checked',async()=>{
    await setOwner();
    const input={operation:'task',course_id:computing,title:'Stack practice',kind:'exam',priority:3,effort_minutes:90,
      due:future+'T00:15',status:'todo',link:null,reminder_minutes:60};
    const key=crypto.randomUUID();
    assert.equal((await write(db,input,key)).status,200);
    assert.equal((await write(db,input,key)).status,200);
    const work=await call(db,'block_b_workspace',semester,'work');
    assert.equal(work.tasks.length,1);
    task=work.tasks[0];
    assert.equal(new Date(task.due_at).toISOString(),new Date(future+'T00:15+05:30').toISOString());
    const study={course_id:computing,title:'Review stack',kind:'revision',assignment_id:task.id,reminder_minutes:10,done:false};
    const free={...study,start:future+'T18:00',end:future+'T18:30'};
    const conflict={...study,start:future+'T09:15',end:future+'T10:00'};
    await assert.rejects(()=>write(db,{operation:'sessions',rows:[free,conflict]}),{code:'23514'});
    assert.equal((await call(db,'block_b_workspace',semester,'work')).sessions.length,0);
    assert.equal((await write(db,{operation:'sessions',rows:[free]})).status,200);
    await assert.rejects(()=>write(db,{operation:'sessions',rows:[free]}),{code:'23514'});
    await db.exec("reset role; update public.student_profiles set timezone='America/New_York' where id='"+owner+"';");
    await setOwner();
    await assert.rejects(()=>write(db,{...input,due:'2027-03-14T02:30'}),{code:'23514'});
    await write(db,{...input,title:'Fold',due:'2027-11-07T01:30'});
    const fold=(await call(db,'block_b_workspace',semester,'work')).tasks.find(item=>item.title==='Fold');
    assert.equal(new Date(fold.due_at).toISOString(),'2027-11-07T05:30:00.000Z');
    await db.exec("reset role; update public.student_profiles set timezone='Asia/Kolkata',reminders_enabled=true where id='"+owner+"';");
  });

  await t.test('Google state is session-bound and one-use; duplicate sync preserves local status and manual work',async()=>{
    const digest='a'.repeat(64), verifier='a'.repeat(48);
    await setOwner();
    assert.equal(await call(db,'block_b_oauth',digest,verifier),'ok');
    await setOther();
    assert.equal(await call(db,'block_b_oauth',digest),null);
    await setOwner();
    assert.equal(await call(db,'block_b_oauth',digest),verifier);
    assert.equal(await call(db,'block_b_oauth',digest),null);
    await setService();
    await call(db,'block_b_classroom_connect',owner,'google-subject','encrypted-fixture');
    const run=async(work)=>{
      await setService();
      const job=await claim(db);
      const payload=await call(db,'block_b_classroom_payload',job.id,job.lease);
      assert.equal(await call(db,'block_b_classroom_rotate',job.id,job.lease,payload.generation,'rotated-fixture'),true);
      assert.equal(await call(db,'block_b_finish_integration',job.id,job.lease,
        {generation:payload.generation,catalog:[{id:'100',name:'Computer Science'}],work},null,null),true);
    };
    await run([]);
    await setOwner();
    await assert.rejects(()=>call(db,'block_b_classroom_manage','map','100',otherCourse),{code:'42501'});
    assert.equal(await call(db,'block_b_classroom_manage','map','100',computing),true);
    const synced={course:'100',id:'wk1',title:'External practice',due:future+'T13:00:00Z',link:null,submission:'CREATED'};
    await run([synced]);
    await setOwner();
    const imported=(await call(db,'block_b_workspace',semester,'work')).tasks.find(item=>item.external_work==='wk1');
    await write(db,{operation:'task',id:imported.id,course_id:computing,title:imported.title,due:future+'T18:30',keep_due:true,
      status:'done',kind:'assignment',priority:2,effort_minutes:60,link:null,reminder_minutes:30});
    await call(db,'block_b_classroom_manage','refresh',null,null);
    await run([{...synced,due:future+'T14:00:00Z',submission:'TURNED_IN'}]);
    await setOwner();
    const work=(await call(db,'block_b_workspace',semester,'work')).tasks;
    assert.equal(work.filter(item=>item.external_work==='wk1').length,1);
    assert.ok(work.find(item=>item.id===task.id));
    const updated=work.find(item=>item.id===imported.id);
    assert.equal(updated.status,'done');
    assert.equal(updated.submission_state,'TURNED_IN');
    assert.equal(new Date(updated.due_at).toISOString(),future+'T14:00:00.000Z');
    const connection=await call(db,'block_b_classroom_view');
    assert.ok(connection.last_sync);
    assert.equal(connection.credential,undefined);
  });

  await t.test('notifications deduplicate, snooze, enforce ownership and validate push destinations',async()=>{
    await setOwner();
    const nowText = (await db.query("select to_char((now() at time zone 'Asia/Kolkata')-interval '2 minutes','YYYY-MM-DD\"T\"HH24:MI') as x")).rows[0].x;
    await write(db,{operation:'task',course_id:computing,title:'Due now',kind:'exam',priority:1,effort_minutes:30,
      due:nowText,status:'todo',link:null,reminder_minutes:0});
    await assert.rejects(()=>call(db,'block_b_inbox_manage',{operation:'subscribe',endpoint:'https://127.0.0.1/push',
      public_key:'a'.repeat(87),auth_key:'b'.repeat(22)}),{code:'23514'});
    await setService();
    await call(db,'block_b_tick',false);
    await call(db,'block_b_tick',false);
    await setOwner();
    const notices=(await call(db,'block_b_inbox_view')).items.filter(item=>item.title.includes('Due now'));
    assert.equal(notices.length,1);
    const endpoint='https://fcm.googleapis.com/fcm/send/test-subscription';
    assert.equal(await call(db,'block_b_inbox_manage',{operation:'subscribe',endpoint,
      public_key:'a'.repeat(87),auth_key:'b'.repeat(22)}),true);
    await setService();
    await call(db,'block_b_tick',true);
    await call(db,'block_b_tick',true);
    const queuedPush=await claim(db);
    assert.equal(queuedPush.kind,'push');
    assert.equal((await call(db,'block_b_push_payload',queuedPush.id,queuedPush.lease)).endpoint,endpoint);
    assert.equal(await claim(db),null);
    assert.equal(await call(db,'block_b_finish_integration',queuedPush.id,queuedPush.lease,null,'push_unavailable',30),true);
    await dueJobs();
    const retriedPush=await claim(db);
    assert.equal(retriedPush.id,queuedPush.id);
    assert.equal(retriedPush.attempts,2);
    await call(db,'block_b_finish_integration',retriedPush.id,retriedPush.lease,null,'expired_subscription',null);
    await setOwner();
    assert.equal((await call(db,'block_b_inbox_view')).subscriptions,0);
    const clock=(await db.query("select to_char(now() at time zone 'Asia/Kolkata','HH24:MI') as x")).rows[0].x;
    await call(db,'block_b_inbox_manage',{operation:'preferences',attendance_time:clock,quiet_start:null,quiet_end:null});
    assert.equal((await call(db,'block_b_inbox_view')).items.filter(item=>item.category==='attendance').length,1);
    await setOther();
    assert.equal(await call(db,'block_b_inbox_manage',{operation:'read',id:notices[0].id}),false);
    await setOwner();
    assert.equal(await call(db,'block_b_inbox_manage',{operation:'snooze',id:notices[0].id,minutes:30}),true);
    assert.equal((await call(db,'block_b_inbox_view')).items.some(item=>item.id===notices[0].id),false);
    await db.exec('reset role');
    const quiet=await db.query("select private.block_b_quiet('2026-11-16 18:00Z','Asia/Kolkata','22:00','07:00') as x");
    assert.equal(new Date(quiet.rows[0].x).toISOString(),'2026-11-17T01:30:00.000Z');
  });

  await t.test('export covers owned state and account erasure cascades all private resources',async()=>{
    await setOwner();
    const exported=await call(db,'account_export');
    assert.ok(exported.block_b.documents.some(item=>item.id===docId));
    assert.ok(exported.block_b.tutor_turns.some(item=>item.sources.some(ref=>ref.id===docId)));
    assert.ok(exported.block_b.study_sessions.length);
    assert.equal(exported.block_b.classroom.credential,undefined);
    await setOther();
    const foreign=await call(db,'account_export');
    assert.equal(foreign.block_b.documents.length,0);
    assert.equal(foreign.block_b.tutor_turns.length,0);
    await setOwner();
    assert.equal(await call(db,'block_b_document_action',docId,'delete',crypto.randomUUID()),true);
    assert.equal((await call(db,'block_b_workspace',semester,'tutor',computing)).turns.length,0);
    await db.exec('reset role');
    await db.query('delete from auth.users where id=$1',[owner]);
    for(const table of ['documents','jobs','usage','turns','sessions','topics','classroom','classroom_map','oauth_state','inbox','preferences','subscriptions']){
      assert.equal((await db.query('select count(*)::int as n from private.block_b_'+table+' where owner_id=$1',[owner])).rows[0].n,0);
    }
    await setOther();
    assert.deepEqual((await call(db,'block_b_workspace',secondSemester,'work')).tasks,[]);
  });
});
