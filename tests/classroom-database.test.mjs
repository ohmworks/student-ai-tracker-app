import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { academicDate, computing, createDatabase, identity, migrate, other, owner, rpc, seedSchedule, semester, statistics }
  from './fixtures/schedule-db.mjs';

const args = values => values.map((_,index)=>'$'+(index+1)).join(',');
async function call(db,name,...values) {
  const query = await db.query('select public.'+name+'('+args(values)+') as result',
    values.map(value => value && typeof value==='object' ? JSON.stringify(value) : value));
  return query.rows[0].result;
}

test('Classroom completion: inline claim, imports, removal, provider edits and read model',async t=>{
  const db=await createDatabase();
  t.after(()=>db.close());
  await db.exec('create role service_role nologin');
  await migrate(db,9);
  await db.exec(await readFile(new URL('../supabase/migrations/202612180011_classroom_completion.sql',import.meta.url),'utf8'));
  await seedSchedule(db);
  const future=academicDate(5);
  const service=()=>db.exec('reset role; set role service_role');
  const asOwner=()=>identity(db,owner);
  const tasks=async()=>{ await asOwner(); return (await call(db,'block_b_workspace',semester,'work')).tasks; };
  const finish=async(job,result,code=null,retry=null)=>{
    await service();
    const payload=await call(db,'block_b_classroom_payload',job.id,job.lease);
    return call(db,'block_b_finish_integration',job.id,job.lease,{generation:payload.generation,...result},code,retry);
  };
  const catalog=[{id:'100',name:'Data Structures',section:'A'},{id:'200',name:'Statistics'}];
  const work=(id,overrides={})=>({course:'100',id,title:'Task '+id,due:future+'T10:00:00Z',link:'https://classroom.google.com/c/1/a/'+id,
    submission:'CREATED',...overrides});

  await t.test('only the service role can claim, and only for a live connection',async()=>{
    await asOwner();
    await assert.rejects(()=>call(db,'block_b_claim_classroom',owner,false),{code:'42501'});
    await service();
    assert.equal(await call(db,'block_b_claim_classroom',owner,false),null);
    await call(db,'block_b_classroom_connect',owner,'google-subject','encrypted-fixture');
    assert.equal(await call(db,'block_b_claim_classroom',other,false),null);
  });

  await t.test('inline claim runs the queued connect job once, then the catalog appears',async()=>{
    await service();
    const job=await call(db,'block_b_claim_classroom',owner,false);
    assert.equal(job.kind,'classroom');
    assert.equal(job.owner_id,owner);
    assert.equal(await call(db,'block_b_claim_classroom',owner,false),null,'no second job while fresh');
    assert.equal(await finish(job,{catalog,courses:[],work:[]}),true);
    await asOwner();
    const view=await call(db,'block_b_classroom_view');
    assert.equal(view.sync_status,'ready');
    assert.deepEqual(view.catalog,catalog);
    assert.deepEqual(view.upcoming,[]);
    assert.deepEqual(view.imported,{});
  });

  await t.test('mapping imports work, turned-in work completes, provider edits follow unless edited locally',async()=>{
    await asOwner();
    assert.equal(await call(db,'block_b_classroom_manage','map','100',computing),true);
    await service();
    let job=await call(db,'block_b_claim_classroom',owner,false);
    await finish(job,{catalog,courses:['100'],work:[work('w1'),work('w2',{submission:'TURNED_IN'}),work('w3',{due:null})]});
    let rows=await tasks();
    const byWork=id=>rows.find(row=>row.external_work===id);
    assert.equal(rows.filter(row=>row.external_work).length,3);
    assert.equal(byWork('w1').status,'todo');
    assert.equal(byWork('w2').status,'done');
    assert.equal(byWork('w3').due_at,null);
    assert.equal(byWork('w1').external_title,'Task w1');
    // Local title edit on w3 and reopening w2 must survive the next sync.
    await rpc(db,'block_b_mutate',{operation:'task',semester_id:semester,course_id:computing,id:byWork('w3').id,title:'My own name',
      kind:'assignment',priority:2,effort_minutes:60,status:'todo',due:null,link:byWork('w3').link,reminder_minutes:null});
    await rpc(db,'block_b_mutate',{operation:'task',semester_id:semester,course_id:computing,id:byWork('w2').id,title:'Task w2',
      kind:'assignment',priority:2,effort_minutes:60,status:'todo',due:null,keep_due:true,link:byWork('w2').link,reminder_minutes:null});
    await service();
    job=await call(db,'block_b_claim_classroom',owner,true);
    assert.ok(job,'forced refresh claims even while fresh');
    await finish(job,{catalog,courses:['100'],work:[work('w1',{title:'Task w1 (updated)',submission:'TURNED_IN'}),
      work('w2',{submission:'TURNED_IN'}),work('w3',{due:null,title:'Teacher renamed'})]});
    rows=await tasks();
    assert.equal(byWork('w1').title,'Task w1 (updated)');
    assert.equal(byWork('w1').status,'done','turning in completes the task');
    assert.equal(byWork('w2').status,'todo','a local reopen after turn-in is respected');
    assert.equal(byWork('w3').title,'My own name');
    assert.equal(byWork('w3').external_title,'Teacher renamed');
  });

  await t.test('deleted coursework is archived, restored when republished, and other courses are untouched',async()=>{
    await service();
    let job=await call(db,'block_b_claim_classroom',owner,true);
    await finish(job,{catalog,courses:['100'],work:[work('w1'),work('w3',{due:null,title:'Teacher renamed'})]});
    let rows=await tasks();
    assert.equal(rows.find(row=>row.external_work==='w2'),undefined,'removed work leaves the active list');
    await asOwner();
    let view=await call(db,'block_b_classroom_view');
    assert.equal(view.imported['100'],2);
    assert.ok(view.upcoming.every(item=>item.external_course==='100' && item.link?.startsWith('https://classroom.google.com/')));
    // A course that failed to read completely (absent from courses) never archives its work.
    await service();
    job=await call(db,'block_b_claim_classroom',owner,true);
    await finish(job,{catalog,courses:[],work:[]});
    assert.equal((await tasks()).filter(row=>row.external_work).length,2);
    await service();
    job=await call(db,'block_b_claim_classroom',owner,true);
    await finish(job,{catalog,courses:['100'],work:[work('w1'),work('w2'),work('w3',{due:null,title:'Teacher renamed'})]});
    rows=await tasks();
    assert.ok(rows.find(row=>row.external_work==='w2'),'republished work returns');
    assert.equal(rows.filter(row=>row.external_work).length,3);
  });

  await t.test('retry backoff is pulled forward only by a forced refresh; orphaned queued status is surfaced',async()=>{
    await service();
    let job=await call(db,'block_b_claim_classroom',owner,true);
    assert.equal(await finish(job,{},'google_unavailable',600),true);
    assert.equal(await call(db,'block_b_claim_classroom',owner,false),null,'backoff respected');
    job=await call(db,'block_b_claim_classroom',owner,true);
    assert.ok(job,'Sync now runs the retry immediately');
    await finish(job,{catalog,courses:[],work:[]});
    await db.exec("reset role; update private.block_b_classroom set sync_status='queued'; delete from private.block_b_jobs where kind='classroom';");
    await service();
    assert.equal(await call(db,'block_b_claim_classroom',owner,false),null);
    await asOwner();
    assert.equal((await call(db,'block_b_classroom_view')).sync_status,'failed');
    await service();
    await db.exec("reset role; update private.block_b_classroom set next_poll=now()-interval '1 minute';");
    await service();
    assert.ok(await call(db,'block_b_claim_classroom',owner,false),'a stale connection syncs on page load');
  });

  await t.test('a second subject can be mapped while the first keeps its imports',async()=>{
    await db.exec("reset role; update private.block_b_jobs set state='failed' where kind='classroom' and state='running';");
    await asOwner();
    assert.equal(await call(db,'block_b_classroom_manage','map','200',statistics),true);
    const view=await call(db,'block_b_classroom_view');
    assert.equal(view.mappings.length,2);
    assert.equal(view.sync_status,'queued');
  });
});
