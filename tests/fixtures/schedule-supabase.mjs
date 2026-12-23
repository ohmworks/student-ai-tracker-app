import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { identity, other, owner, rpc, sessionFor } from './schedule-db.mjs';

const fixtureUsers = {
  'student-a@example.test': owner,
  'student-b@example.test': other,
};
export const samplePassword = 'browser-fixture-only';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const clock = () => Math.floor(Date.now()/1000);
const user = (id,email) => ({ id,email,
  email_confirmed_at:new Date().toISOString(),aud:'authenticated',role:'authenticated',
  app_metadata:{provider:'email'},user_metadata:{} });
const access = id => [encode({alg:'HS256'}),encode({sub:id,session_id:sessionFor(id),exp:clock()+3600}),'fixture'].join('.');
const allowedTables = {
  student_profiles:'order by id',
  semesters:'where archived_at is null order by starts_on desc,id',
  courses:'where archived_at is null and semester_id=$1 order by name',
  timetable_rules:'where course_id=any($1::uuid[]) and retired_at is null order by weekday,local_start,id',
  attendance_policies:'where course_id=any($1::uuid[]) order by effective_from,id',
  opening_attendance_balances:'where course_id=any($1::uuid[]) order by id',
  assignments:"where course_id=any($1::uuid[]) and archived_at is null and status='todo' and due_at>=now() order by due_at limit 5",
  onboarding_drafts:"where status='draft' order by updated_at desc limit 1",
  academic_exceptions:'where semester_id=$1 and archived_at is null order by starts_on,id',
};

const studyProcedures = {
  account_sign_in_email:['name'], account_email_taken:['address'], account_attempt:['kind','subject','succeeded'], block_b_allow_upload:[], block_b_upload:['student','input'], block_b_claim:[], block_b_tick:['schedule_push'],
  block_b_prune:[], block_b_finish_document:['job_id','token','result','code','retry_seconds'],
  block_b_original:['document'], block_b_document_action:['document','action','request_key'],
  block_b_mutate:['request_key','input'], block_b_workspace:['semester','view_name','selected_course'],
  block_b_ask:['course','question','mode','grounded','image','request_key'],
  block_b_answer:['student','turn','answer_text','references_used'], block_b_inbox_view:[],
  block_b_inbox_manage:['input'], block_b_classroom_view:[],
};
export async function localSupabase(db, { workerKey, confirmEmail = false } = {}) {
  let waitForDb = Promise.resolve();
  const activeTokens = new Map();
  const accounts = new Map(Object.entries(fixtureUsers).map(([email,id])=>[email,{id,password:samplePassword}]));
  // With confirmEmail on, the links and codes that Supabase would email are collected here instead.
  const mail = [];
  const sendLink = (email,type) => mail.push({ email,type,token:randomUUID().replaceAll('-',''),
    code:String(Math.floor(Math.random()*1e6)).padStart(6,'0') });
  const emailFor = id => [...accounts].find(([,account])=>account.id===id)?.[0];
  const issue = id => {
    const issued = access(id);
    activeTokens.set('Bearer '+issued,id);
    return { access_token:issued,refresh_token:'browser-fixture',token_type:'bearer',expires_in:3600,expires_at:clock()+3600,user:user(id,emailFor(id)) };
  };
  const backend = createServer(async (request,response)=>{
    const url = new URL(request.url,'http://localhost');
    const send = (value,status=200)=>{
      response.writeHead(status,{'Content-Type':'application/json'});
      response.end(JSON.stringify(value));
    };
    const body = async ()=>{
      let text='';
      for await (const part of request) text+=part;
      return JSON.parse(text);
    };
    if (url.pathname==='/auth/v1/token') {
      const input = await body();
      const account = accounts.get(input.email);
      if (!account || input.password!==account.password) return send({code:'invalid_credentials',message:'Invalid credentials'},400);
      if (account.unconfirmed) return send({code:400,error_code:'email_not_confirmed',msg:'Email not confirmed'},400);
      return send(issue(account.id));
    }
    if (url.pathname==='/auth/v1/recover' || url.pathname==='/auth/v1/resend') {
      const input = await body();
      if (accounts.has(input.email)) sendLink(input.email,url.pathname.endsWith('recover') ? 'recovery' : 'email');
      return send({});
    }
    if (url.pathname==='/auth/v1/verify') {
      const input = await body();
      // An email holds a link (token_hash) and a code (email + token). Either one uses it up.
      const index = mail.findIndex(item=>item.type===input.type &&
        (input.token_hash ? item.token===input.token_hash : item.email===input.email && item.code===input.token));
      if (index<0) return send({code:403,error_code:'otp_expired',msg:'Email link is invalid or has expired'},403);
      const account = accounts.get(mail.splice(index,1)[0].email);
      account.unconfirmed = false;
      return send(issue(account.id));
    }
    if (url.pathname==='/auth/v1/signup') {
      // As in Supabase, the new account gets a session at once unless its email must be confirmed.
      const input = await body();
      if (accounts.has(input.email)) return send({code:422,error_code:'user_already_exists',msg:'User already registered'},422);
      const id = randomUUID();
      const created = waitForDb.then(()=>db.transaction(async tx=>{
        await tx.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)',[id,input.email,JSON.stringify(input.data ?? {})]);
        await tx.query('insert into auth.sessions(id,user_id) values ($1,$2)',[sessionFor(id),id]);
      }));
      waitForDb = created.catch(()=>{});
      try { await created; } catch { return send({code:'unexpected_failure',message:'Database error saving new user'},500); }
      accounts.set(input.email,{id,password:input.password,unconfirmed:confirmEmail});
      if (!confirmEmail) return send(issue(id));
      sendLink(input.email,'email');
      return send({ ...user(id,input.email),email_confirmed_at:null });
    }
    const actor = activeTokens.get(request.headers.authorization);
    const worker = workerKey && request.headers.authorization === 'Bearer '+workerKey;
    if (!actor && !worker) return send({code:'bad_jwt',message:'No browser fixture session'},401);
    if (url.pathname==='/auth/v1/user' && request.method==='PUT') accounts.get(emailFor(actor)).password = (await body()).password;
    if (url.pathname==='/auth/v1/user') return send(user(actor,emailFor(actor)));
    if (url.pathname==='/auth/v1/logout') { activeTokens.delete(request.headers.authorization); response.writeHead(204); return response.end(); }
    const [kind, name] = url.pathname.slice('/rest/v1/'.length).split('/');
    const result = waitForDb.then(async ()=>{
      if (worker) await db.exec('set role service_role');
      else await identity(db,actor);
      try {
        if (workerKey && kind==='rpc' && Object.hasOwn(studyProcedures,name)) {
          const params=request.method==='POST' ? await body() : {};
          const keys=studyProcedures[name];
          const values=keys.map(key=>params[key] ?? null).map(value=>value && typeof value==='object'?JSON.stringify(value):value);
          const {rows}=await db.query('select public.'+name+'('+keys.map((_,index)=>'$'+(index+1)).join(',')+') as result',values);
          return send(rows[0].result ?? null);
        }
        if (kind==='rpc' && name==='account_session_live') return send((await db.query('select public.account_session_live() as live')).rows[0].live);
        if (kind==='rpc' && name==='account_rate') {
          const {bucket} = await body();
          return send((await db.query('select public.account_rate($1) as result',[bucket])).rows[0].result);
        }
        if (kind==='rpc' && name==='account_export') {
          return send((await db.query('select public.account_export() as result')).rows[0].result);
        }
        if (kind==='rpc' && name==='onboarding_context') {
          const {semester} = await body();
          return send((await db.query('select public.onboarding_context($1) as result',[semester])).rows[0].result);
        }
        if (kind==='rpc' && name==='account_write') {
          const {operation,request_key,body:input} = await body();
          return send((await db.query('select public.account_write($1,$2::uuid,$3::jsonb) as result',
            [operation,request_key,JSON.stringify(input)])).rows[0].result);
        }
        if (kind==='rpc' && ['academic_schedule_write','onboarding_save','onboarding_finish'].includes(name)) {
          const {request_key,body:input} = await body();
          return send(await rpc(db,name,input,request_key));
        }
        if (kind==='student_profiles' && request.method==='POST') return send(null,201);
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? 500);
        const ids = url.searchParams.get('course_id')?.slice(4,-1).split(',') ?? [];
        if (kind==='lecture_occurrences') {
          const {rows} = await db.query(`select to_jsonb(class_row) as row from (select l.*,coalesce((select jsonb_agg(jsonb_build_object('status',a.status))
            from public.attendance_records a where a.lecture_id=l.id),'[]') as attendance_records
            from public.lecture_occurrences l where l.course_id=any($1::uuid[]) and not l.schedule_suppressed
            order by l.starts_at,l.id limit $2 offset $3) class_row`,[ids,limit,offset]);
          return send(rows.map(item=>item.row));
        }
        if (!Object.hasOwn(allowedTables,kind)) return send({message:'Unexpected fixture route '+url.pathname},500);
        const filter = url.searchParams.get('semester_id')?.slice(3);
        const params = filter ? [filter] : ids.length ? [ids] : [];
        const {rows} = await db.query('select to_jsonb(result) as row from (select * from public.'+kind+' '+allowedTables[kind]+') result',params);
        const values = rows.map(item=>item.row);
        return send(request.headers.accept?.includes('application/vnd.pgrst.object+json') ? values[0] : values);
      } catch (error) {
        return send({ code:error.code,message:error.message },400);
      } finally {
        await db.exec('reset role');
      }
    });
    waitForDb = result.catch(()=>{});
    await result;
  });
  await new Promise(resolve=>backend.listen(0,'127.0.0.1',resolve));
  backend.mail = mail;
  return backend;
}
