'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback,useEffect,useMemo,useRef,useState,type FormEvent } from 'react';
import { classroomMappingLimit,matchClassroomCourse,type Classroom,type Inbox } from '../../../contracts/study';
import { Badge, Empty } from '../ui';
import { formText,studyFetch } from '../study-client';
import type { SubjectChoice } from './tasks';

const connectionMessages:Record<string,string> = {
  connected:'Google Classroom connected. Loading your courses…',
  failed:'Google could not connect. Check app access and try again.',
  denied:'Google access was declined. You can try again when ready.',
  expired:'The connection request expired. Start a new connection.',
  scope:'Google did not grant every Classroom permission. Reconnect and keep all Classroom boxes ticked.',
  api_disabled:'The Google Classroom API is not enabled for this app’s Google Cloud project.',
};
const syncMessages:Record<string,{label:string;tone:'neutral'|'positive'|'negative'|'warning'|'accent'}> = {
  queued:{label:'Syncing',tone:'accent'}, ready:{label:'Up to date',tone:'positive'}, failed:{label:'Sync failed',tone:'negative'},
  reconnect:{label:'Reconnect required',tone:'warning'},
};
const googleErrors:Record<string,string> = {
  google_permission:'Google or your school has restricted access to Classroom for this account.',
  google_submission_permission:'Coursework was imported, but Google restricted submission status access.',
  google_unavailable:'Google was unavailable. Sync again in a moment.',
  google_rate_limited:'Google is rate limiting requests. The next sync will retry automatically.',
  google_limit:'The course list or coursework exceeded the sync limit.',
  google_api_disabled:'The Google Classroom API is disabled in the app’s Google Cloud project. Enable it, then sync again.',
  google_scope:'Classroom permissions are incomplete. Reconnect and allow every requested Classroom permission.',
  reconnect:'Google access expired or was revoked. Reconnect to continue importing.',
  lease_expired:'The last sync was interrupted. Sync again.',
};
const stale = 30*60*1000;
const ago = (value:string) => {
  const minutes = Math.round((Date.now()-Date.parse(value))/60000);
  return minutes<1 ? 'just now' : minutes<60 ? minutes+' min ago' : minutes<1440 ? Math.round(minutes/60)+' h ago'
    : new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',hourCycle:'h23'}).format(new Date(value));
};
const due = (value:string|null) => value ? new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)) : 'No due date';
const sentence = (value:string) => { const words = value.replaceAll('_',' ').toLowerCase(); return words[0].toUpperCase()+words.slice(1); };
type SyncResult = { sync_status:string|null; error_code:string|null; ran:boolean };
const syncDue = (connection:Classroom|null) => !!connection && connection.sync_status!=='reconnect' &&
  (connection.sync_status==='queued' || !connection.last_sync || Date.now()-Date.parse(connection.last_sync)>stale);

/** Mount on any page to keep Classroom deadlines fresh without a scheduler; it runs at most every ten minutes per tab. */
export function ClassroomAutoSync() {
  const router = useRouter();
  useEffect(()=>{
    const last = Number(sessionStorage.getItem('classroom-sync') ?? 0);
    if (Date.now()-last<10*60*1000) return;
    sessionStorage.setItem('classroom-sync',String(Date.now()));
    studyFetch<SyncResult>('classroom',{operation:'sync'}).then(result=>{ if(result.ran) router.refresh(); }).catch(()=>{});
  },[router]);
  return null;
}

export function ClassroomPanel({ configured,connection,result,courses }: {
  configured:boolean; connection:Classroom|null; result?:string; courses:SubjectChoice[];
}) {
  const router = useRouter();
  const [pending,setPending] = useState<string|null>(null);
  const [status,setStatus] = useState(result && (result!=='connected' || connection) ? connectionMessages[result] ?? '' : '');
  const mappingKey = JSON.stringify(connection?.mappings ?? []);
  const current = useMemo(()=>Object.fromEntries((JSON.parse(mappingKey) as Classroom['mappings'])
    .map(row=>[row.external_course,row.course_id])) as Record<string,string>,[mappingKey]);
  // Unsaved selections only; background refreshes never discard them.
  const [edits,setEdits] = useState<Record<string,string>>({});
  const [suggested,setSuggested] = useState<Record<string,string>>({});
  const auto = useRef(0);
  const choice = (id:string) => Object.hasOwn(edits,id) ? edits[id] : current[id] ?? '';
  const blocked = !configured || !connection || connection.sync_status==='reconnect';
  const sync = useCallback(async (operation:'sync'|'refresh',quiet:boolean) => {
    setPending(operation);
    if(!quiet) setStatus('');
    try {
      const outcome = await studyFetch<SyncResult>('classroom',{operation});
      if(!quiet || outcome.ran) setStatus(outcome.sync_status==='ready' ? 'Classroom is up to date.' :
        outcome.error_code ? googleErrors[outcome.error_code] ?? 'Classroom needs attention.' : 'Sync queued. It will finish shortly.');
      router.refresh();
    } catch(error) { if(!quiet) setStatus((error as Error).message); }
    finally { setPending(null); }
  },[router]);
  // Sync on open when queued or stale, then keep nudging a queued sync (retries, interrupted runs) a few times.
  useEffect(()=>{
    if(!configured || !syncDue(connection) || auto.current>=6) return;
    const timer = setTimeout(()=>{ auto.current++; void sync('sync',true); },auto.current ? 15000 : 0);
    return ()=>clearTimeout(timer);
  },[configured,connection,sync]);
  async function change(operation:string, data:Record<string,unknown>={}) {
    if(operation==='disconnect'&&!window.confirm('Disconnect Google Classroom? Imported deadlines will stay in your tracker.')) return;
    setPending(operation);setStatus('');
    try {
      const response=await studyFetch<{url?:string}&Partial<SyncResult>>('classroom',{operation,...data});
      if(response.url) {window.location.assign(response.url);return;}
      setStatus(operation==='disconnect'?'Disconnected. Imported deadlines are still available.':
        response.error_code ? googleErrors[response.error_code] ?? 'Saved. Classroom needs attention.' :
        response.sync_status==='ready' ? 'Mappings saved and coursework imported.' : 'Mappings saved. Import is queued.');
      setSuggested({});setEdits({});
      router.refresh();
    } catch(error) {setStatus((error as Error).message);}
    finally{setPending(null);}
  }
  const catalog = connection?.catalog ?? [];
  const elsewhere = (id:string) => !!current[id] && !courses.some(course=>course.id===current[id]);
  function autoMatch() {
    const next:Record<string,string> = {};
    for(const item of catalog) if(!current[item.id]) {
      const match = matchClassroomCourse(item,courses);
      if(match) next[item.id]=match;
    }
    setSuggested(next);
    setEdits(value=>({...value,...next}));
    const count = Object.keys(next).length;
    setStatus(count ? count+' course'+(count===1?'':'s')+' matched by name. Review, then save mappings.' :
      'No subject names matched. Choose subjects manually.');
  }
  const changed = catalog.filter(item=>!elsewhere(item.id) && choice(item.id)!==(current[item.id] ?? ''));
  const total = new Set([...Object.keys(current),...catalog.filter(item=>choice(item.id)).map(item=>item.id)]).size;
  async function save() {
    const set = changed.filter(item=>choice(item.id)).map(item=>({external_course:item.id,course_id:choice(item.id)}));
    const cleared = changed.filter(item=>!choice(item.id));
    if(total-cleared.length>classroomMappingLimit) {
      setStatus('Map at most '+classroomMappingLimit+' Classroom courses.');return;
    }
    for(const item of cleared) await change('map',{external_course:item.id,course_id:null});
    if(set.length) await change('map_many',{mappings:set});
  }
  function importAll() {
    const next:Record<string,string> = Object.fromEntries(catalog.map(item=>[item.id,choice(item.id)]));
    for(const item of catalog) if(!next[item.id]) {
      const match = matchClassroomCourse(item,courses);
      if(match) next[item.id]=match;
    }
    const rows = catalog.filter(item=>next[item.id] && !current[item.id] && !elsewhere(item.id))
      .slice(0,Math.max(0,classroomMappingLimit-Object.keys(current).length))
      .map(item=>({external_course:item.id,course_id:next[item.id]}));
    if(!rows.length) { setStatus('No unmapped courses could be matched to a subject. Choose subjects manually.'); return; }
    void change('map_many',{mappings:rows});
  }
  const state = connection ? syncMessages[connection.sync_status] ?? {label:connection.sync_status,tone:'neutral' as const} : null;
  const syncing = pending==='sync'||pending==='refresh'||connection?.sync_status==='queued';
  const subjectName = (id:string) => { const course = courses.find(item=>item.id===id); return course ? course.code+' · '+course.name : 'Another semester'; };
  const upcoming = connection?.upcoming ?? [];
  return <div className="study-stack">
    <section className="card study-stack">
      <div className="section-heading"><h2>Classroom connection</h2>{state&&<Badge tone={state.tone}>{syncing&&pending?'Syncing':state.label}</Badge>}</div>
      {!configured&&<>
        <p>Classroom access is unavailable until Google credentials are configured on the server.</p>
        <div className="classroom-setup">
          <p className="hint">Set these variables, then restart the app. The setup steps are in <code>.env.example</code>.</p>
          <ul>{['TRACKER_GOOGLE_CLIENT_ID','TRACKER_GOOGLE_CLIENT_SECRET','TRACKER_CLASSROOM_TOKEN_KEY','TRACKER_WORKER_SERVICE_KEY']
            .map(name=><li key={name}><code>{name}</code></li>)}</ul>
        </div>
      </>}
      {configured&&!connection&&<p className="study-measure">Connect your Google account to see your active Classroom courses. Access is read-only: the tracker reads
        courses, coursework and your own submission status, and never posts or changes anything in Classroom.</p>}
      {connection&&<dl className="classroom-facts">
        <div><dt>Last synced</dt><dd>{connection.last_sync ? <time dateTime={connection.last_sync} suppressHydrationWarning>
          {ago(connection.last_sync)}</time> : 'Not yet'}</dd></div>
        <div><dt>Deadlines imported</dt><dd>{Object.values(connection.imported ?? {}).reduce((sum,value)=>sum+value,0)}</dd></div>
        <div><dt>Courses imported</dt><dd>{Object.keys(current).length} of {classroomMappingLimit}</dd></div>
        <div><dt>Courses found</dt><dd>{catalog.length}</dd></div>
      </dl>}
      {connection?.error_code&&<p className="notice study-notice" role="alert">{googleErrors[connection.error_code] ?? 'Classroom needs attention.'}</p>}
      <div className="study-actions">
        {configured&&(!connection||connection.sync_status==='reconnect')&&<button className="primary" disabled={!!pending}
          onClick={()=>change('connect')}>{connection?'Reconnect Google Classroom':'Connect Google Classroom'}</button>}
        {connection&&<><button className={connection.sync_status==='reconnect'?undefined:'primary'} disabled={!!pending||blocked} onClick={()=>sync('refresh',false)}>
          {pending==='refresh'?'Syncing…':'Sync now'}</button>
          <button className="plain" disabled={!!pending} onClick={()=>change('disconnect')}>Disconnect</button></>}
        <Link href="/app/deadlines">Open deadlines</Link>
      </div>
      <p className="study-status" role="status">{status}</p>
      {connection&&<p className="hint study-measure">Classroom syncs automatically when you open this page and every 30 minutes when the background
        worker runs. Deadlines are imported in your timezone from Google’s UTC due times.</p>}
    </section>
    {connection&&<section className="card study-stack">
      <div className="section-heading"><h2>Your Classroom courses</h2>
        {catalog.length>0&&courses.length>0&&<div className="study-actions">
          <button disabled={!!pending||blocked} onClick={autoMatch}>Auto-match by name</button>
          <button disabled={!!pending||blocked} onClick={importAll}>Import all matched</button></div>}</div>
      {!catalog.length&&<p className="study-measure">{connection.last_sync ? 'Google returned no active courses where this account is a student. Join a class in Google Classroom, then sync again.'
        : 'Your courses will appear after the first sync finishes.'}</p>}
      {catalog.length>0&&!courses.length&&<p>Publish subjects for this semester to choose where Classroom coursework is imported.</p>}
      {catalog.length>0&&<ul className="rows classroom-courses">{catalog.map(item=>{
        const away = elsewhere(item.id);
        const count = connection.imported?.[item.id] ?? 0;
        return <li key={item.id}>
          <div><strong>{item.name}</strong>
            <small>{[item.section, current[item.id] ? count+' deadline'+(count===1?'':'s')+' imported' : 'Not imported'].filter(Boolean).join(' · ')}</small>
            {item.link&&<a href={item.link} target="_blank" rel="noreferrer">Open in Classroom</a>}</div>
          <div className="classroom-target">{suggested[item.id]&&<Badge tone="accent">Suggested</Badge>}
            <label>Import into<span className="sr-only"> for {item.name}</span>
              <select value={away ? 'elsewhere' : choice(item.id)} disabled={away||!!pending||blocked}
                onChange={event=>setEdits(value=>({...value,[item.id]:event.target.value}))}>
                {away&&<option value="elsewhere" disabled>{subjectName(current[item.id])}</option>}
                <option value="">Don’t import</option>
                {courses.map(course=><option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}</select></label></div>
        </li>;
      })}</ul>}
      {catalog.length>0&&<div className="study-actions"><button className="primary" disabled={!!pending||blocked||!changed.length}
        onClick={()=>void save()}>{pending==='map'||pending==='map_many'?'Saving…':'Save mappings'}</button>
        {changed.length>0&&<button disabled={!!pending} onClick={()=>{setEdits({});setSuggested({});}}>Undo changes</button>}</div>}
      <p className="hint study-measure">Mapped courses import their published coursework as deadlines. Work you turn in is marked complete once; your own edits
        to titles, deadlines and completion are kept. Coursework deleted in Classroom is archived here.</p>
    </section>}
    {connection&&upcoming.length>0&&<section className="card study-stack">
      <div className="section-heading"><h2>Imported from Classroom</h2><Link href="/app/deadlines">All deadlines</Link></div>
      <ul className="rows">{upcoming.map(item=><li key={item.id}>
        <div><strong>{item.title}</strong>
          <small><time dateTime={item.due_at ?? undefined} suppressHydrationWarning>{due(item.due_at)}</time> · {subjectName(item.course_id)}</small>
          {item.link&&<a href={item.link} target="_blank" rel="noreferrer">Open in Classroom</a>}</div>
        <div className="study-actions">
          {item.submission_state&&<Badge tone={['TURNED_IN','RETURNED'].includes(item.submission_state)?'positive':'neutral'}>
            {sentence(item.submission_state)}</Badge>}
          {item.status==='done'&&<Badge tone="positive">Completed</Badge>}</div>
      </li>)}</ul>
    </section>}
  </div>;
}

export function InboxPanel({ data,zone,configured,publicKey,attendanceEnabled }: {
  data:Inbox; zone:string; configured:boolean; publicKey:string|null; attendanceEnabled:boolean;
}) {
  const router=useRouter();
  const [status,setStatus]=useState('');
  const [working,setWorking]=useState(false);
  const [browser,setBrowser]=useState<'loading'|'ready'|'unsupported'|'denied'|'subscribed'>('loading');
  const [registration,setRegistration]=useState<ServiceWorkerRegistration|null>(null);
  const prefs=data.preferences;
  const time=(value:string|null|undefined)=>value?.slice(0,5) ?? '';
  const format=new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short',hourCycle:'h23',timeZone:zone});
  useEffect(()=>{
    if(!publicKey) return;
    if(!window.isSecureContext||!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window)) {
      setBrowser('unsupported');return;
    }
    if(Notification.permission==='denied'){setBrowser('denied');return;}
    let active=true;
    navigator.serviceWorker.register('/study-push.js').then(()=>navigator.serviceWorker.ready).then(async reg=>{
      if(!active)return;
      setRegistration(reg);
      setBrowser(await reg.pushManager.getSubscription()?'subscribed':'ready');
    }).catch(()=>{if(active)setBrowser('unsupported');});
    return()=>{active=false;};
  },[publicKey]);
  async function manage(body:Record<string,unknown>,message:string) {
    setWorking(true);setStatus('');
    try{await studyFetch('study/inbox',body);setStatus(message);router.refresh();}
    catch(error){setStatus((error as Error).message);}
    finally{setWorking(false);}
  }
  function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    void manage({operation:'preferences',attendance_time:formText(form,'attendance')||null,
      quiet_start:formText(form,'quietStart')||null,quiet_end:formText(form,'quietEnd')||null},'Reminder settings saved.');
  }
  async function push(){
    if(!publicKey||!registration) return;
    setWorking(true);setStatus('');
    try{
      if(browser==='subscribed'){
        const current=await registration.pushManager.getSubscription();
        if(current){
          await studyFetch('study/inbox',{operation:'unsubscribe',endpoint:current.endpoint}).catch(()=>{});
          await current.unsubscribe();
        }
        setBrowser('ready');setStatus('Push turned off for this browser.');
      }else{
        const permission=await Notification.requestPermission();
        if(permission!=='granted'){
          setBrowser(permission==='denied'?'denied':'ready');setStatus('Push permission was declined. Your inbox is available.');return;
        }
        const existing=await registration.pushManager.getSubscription();
        const sub=existing ?? await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
        const keys=sub.toJSON().keys ?? {};
        try{await studyFetch('study/inbox',{operation:'subscribe',endpoint:sub.endpoint,public_key:keys.p256dh,auth_key:keys.auth});}
        catch(error){if(!existing)await sub.unsubscribe().catch(()=>{});throw error;}
        setBrowser('subscribed');setStatus('Push enabled for this browser.');
      }
      router.refresh();
    }catch(error){setStatus((error as Error).message);}
    finally{setWorking(false);}
  }
  return <div className="study-split">
    <section className="card study-stack">
      <div className="section-heading"><h2>Inbox</h2></div>
      {!configured&&<p className="hint study-measure">Open the inbox to check reminders. Background delivery needs the scheduled worker.</p>}
      {data.items.length ? <ul className="rows">{data.items.map(item=><li key={item.id}>
        <div><strong>{item.title}</strong><small>{format.format(new Date(item.due_at))}</small>
          <Link href={item.category==='attendance'?'/app/attendance':item.category==='task'?'/app/deadlines':'/app/planner'}>Open {item.category}</Link></div>
        <div className="study-actions">{!item.read_at&&<><button className="plain" disabled={working}
          onClick={()=>manage({id:item.id,operation:'read'},'Marked as read.')}>Mark as read</button>
          <button className="plain" disabled={working} onClick={()=>manage({id:item.id,operation:'snooze',minutes:30},'Snoozed for 30 minutes.')}>Snooze 30 min</button></>}
          {item.read_at&&<Badge>Read</Badge>}</div>
      </li>)}</ul> : <Empty title="You’re caught up">Attendance, deadline and study reminders will appear here</Empty>}
    </section>
    <section className="card study-stack">
      <div className="section-heading"><h2>Reminder settings</h2><span className="hint">Times in {zone}</span></div>
      <form className="study-form" onSubmit={save} key={JSON.stringify(prefs)}>
        <label className="study-wide">Daily attendance time (optional)<input name="attendance" type="time" defaultValue={time(prefs?.attendance_time)} /></label>
        <label>Quiet hours start<input name="quietStart" type="time" defaultValue={time(prefs?.quiet_start)} /></label>
        <label>Quiet hours end<input name="quietEnd" type="time" defaultValue={time(prefs?.quiet_end)} /></label>
        <div className="study-actions study-wide"><button className="primary" disabled={working}>Save reminders</button></div>
      </form>
      {!attendanceEnabled&&<p className="hint">Enable attendance reminders in <Link href="/app/settings">your profile settings</Link> to use the daily reminder.</p>}
      <div className="study-part">
      <h3>Browser push</h3>
      {!publicKey&&<p>Push delivery is unavailable. Check the inbox for reminders.</p>}
      {publicKey&&browser==='unsupported'&&<p>This browser or connection does not support push. Your inbox is available.</p>}
      {publicKey&&browser==='denied'&&<p>Browser permission is blocked. You can manage permission in your browser settings.</p>}
      {publicKey&&browser==='loading'&&<p role="status">Checking browser support…</p>}
      {publicKey&&(browser==='ready'||browser==='subscribed')&&<div className="study-actions">
        <button disabled={working} onClick={push}>{browser==='subscribed'?'Turn off push':'Enable browser push'}</button>
      </div>}
      </div>
      <p className="study-status" role="status">{status}</p>
    </section>
  </div>;
}
