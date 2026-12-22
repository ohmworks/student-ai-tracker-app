
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { access } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { academicDate, computing, createDatabase, extra, identity, migrate, owner, rpc,
  seedSchedule, statistics, weekly } from '../tests/fixtures/schedule-db.mjs';
import { localSupabase, samplePassword } from '../tests/fixtures/schedule-supabase.mjs';

const args = process.argv.slice(2);
const study = args.includes('--study');
const dev = args.includes('--dev');
const port = Number(args.find(arg => !arg.startsWith('--')) ?? (study ? 3441 : 3440));
const workerKey = randomBytes(32).toString('hex');
const cronSecret = randomBytes(32).toString('hex');
const origin = 'http://localhost:'+port;
if (!dev) await access('.next/BUILD_ID').catch(() => { throw new Error('Run the production build before starting the preview, or pass --dev.'); });
const db = await createDatabase();
let backend, app, workerTimer;

function close() {
  clearInterval(workerTimer);
  app?.kill();
  backend?.close();
}

try {
  if (study) await db.exec('create role service_role nologin');
  await migrate(db, study ? 12 : 6);
  await seedSchedule(db);
  await db.query("insert into public.assignments(owner_id,course_id,title,due_at) values ($1,$2,'Complexity worksheet',now()+interval '3 days')",[owner,computing]);
  await identity(db,owner);
  const plan = async body => {
    const result = await rpc(db,'academic_schedule_write',body);
    if (result.status!==200) throw new Error('Could not seed the preview timetable.');
  };
  const localHour = Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  const classDate = localHour>=11 ? academicDate() : academicDate(-1);
  await plan(extra(classDate));
  await plan(extra(classDate,{ course_id:statistics,local_start:'10:30',local_end:'11:30',room:'A-103',periods:1 }));
  await plan(weekly(academicDate(1)));
  await plan(weekly(academicDate(2),{course_id:statistics,local_start:'11:00',local_end:'12:00',room:'A-103',periods:1,teacher:''}));
  await db.exec('reset role');

  backend=await localSupabase(db, study ? { workerKey } : undefined);
  app=spawn(process.execPath,['node_modules/next/dist/bin/next',dev ? 'dev' : 'start','--hostname','localhost','--port',String(port)],{
    windowsHide:true,stdio:'inherit',env:{...process.env,APP_URL:origin,NEXT_TELEMETRY_DISABLED:'1',
      TRACKER_OPEN_AUTH:'false',TRACKER_SIGN_UP:study ? 'true' : 'false',TRACKER_ACCOUNT_DELETION_ENABLED:'false',
      TRACKER_WORKER_SERVICE_KEY:study ? workerKey : '', TRACKER_CRON_SECRET:study ? cronSecret : '',
      ANTHROPIC_API_KEY:'',ANTHROPIC_MODEL:'',AI_PROVIDER:'',AI_API_KEY:'',GEMINI_API_KEY:'',GROQ_API_KEY:'',OPENROUTER_API_KEY:'',TRACKER_GOOGLE_CLIENT_ID:'',TRACKER_GOOGLE_CLIENT_SECRET:'',
      TRACKER_VAPID_PUBLIC_KEY:'',TRACKER_VAPID_PRIVATE_KEY:'',TRACKER_VAPID_SUBJECT:'',
      NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+backend.address().port,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'local-preview'},
  });
  process.once('SIGINT',close);
  process.once('SIGTERM',close);
  const stopped = new Promise(resolve=>app.once('exit',resolve));
  let ready=false;
  for (let n=0;n<(dev ? 600 : 60) && app.exitCode===null && !ready;n++) {
    try { ready=(await fetch(origin+'/auth/login',{signal:AbortSignal.timeout(1000)})).ok; } catch {}
    if (!ready) await setTimeout(200);
  }
  if (!ready) throw new Error('The local preview did not start at '+origin);
  if (study) {
    let running = false;
    async function processJobs() {
      if (running) return;
      running = true;
      try {
        await fetch(origin+'/api/internal/study-worker', {
          method:'POST',headers:{ Authorization:'Bearer '+cronSecret },signal:AbortSignal.timeout(30000),
        });
      } catch { /* The preview can close between ticks. */ }
      finally { running = false; }
    }
    workerTimer = setInterval(processJobs,5000);
    void processJobs();
  }
  console.log('Local demo login: '+origin+'/auth/login');
  console.log('Demo accounts: student-a@example.test and student-b@example.test');
  console.log('Demo password: '+samplePassword);
  process.exitCode=(await stopped) ?? 0;
} finally {
  close();
  await db.close();
}
