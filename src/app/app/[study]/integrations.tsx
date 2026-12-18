'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect,useState,type FormEvent } from 'react';
import type { Classroom,Inbox } from '../../../contracts/study';
import { Badge } from '../ui';
import { formText,studyFetch } from '../study-client';
import type { SubjectChoice } from './tasks';

const connectionMessages:Record<string,string> = {
  connected:'Google Classroom connected. Your course list will appear after the next sync.',
  failed:'Google could not connect. Check app access and try again.',
  denied:'Google access was declined. You can try again when ready.',
  expired:'The connection request expired. Start a new connection.',
};
const syncMessages:Record<string,string> = {
  queued:'Sync queued or in progress', ready:'Sync complete', failed:'Sync failed', reconnect:'Reconnect required',
};
const googleErrors:Record<string,string> = {
  google_permission:'Google or your school has restricted access to Classroom.',
  google_submission_permission:'Coursework was imported. Google restricted submission status access.',
  google_unavailable:'Google was unavailable. Try refreshing again.',
  google_limit:'The course list or coursework exceeded the sync limit.',
};
export function ClassroomPanel({ configured,connection,result,courses }: {
  configured:boolean; connection:Classroom|null; result?:string; courses:SubjectChoice[];
}) {
  const router = useRouter();
  const [pending,setPending] = useState(false);
  const [status,setStatus] = useState(result && (result!=='connected' || connection) ? connectionMessages[result] ?? '' : '');
  useEffect(()=>{
    if(connection?.sync_status!=='queued'||!configured) return;
    const interval=setInterval(()=>router.refresh(),8000);
    return ()=>clearInterval(interval);
  },[connection?.sync_status,configured,router]);
  async function change(operation:string, data:Record<string,unknown>={}) {
    if(operation==='disconnect'&&!window.confirm('Disconnect Google Classroom? Imported deadlines will stay in your tracker.')) return;
    setPending(true);setStatus('');
    try {
      const response=await studyFetch<{url?:string}>('classroom',{operation,...data});
      if(response.url) {window.location.assign(response.url);return;}
      setStatus(operation==='disconnect'?'Disconnected. Imported deadlines are still available.':'Sync queued.');
      router.refresh();
    } catch(error) {setStatus((error as Error).message);}
    finally{setPending(false);}
  }
  function map(event:FormEvent<HTMLFormElement>,id:string) {
    event.preventDefault();
    void change('map',{external_course:id,course_id:formText(new FormData(event.currentTarget),'course')||null});
  }
  return <section className="card study-stack">
    <h2>Classroom connection</h2>
    {!configured&&<p>Classroom access is unavailable until Google credentials and the worker are configured.</p>}
    {!connection&&<p>Connecting grants read-only access. Choose which Classroom courses to import by mapping them to subjects.</p>}
    <div className="study-actions">
      {configured&&(!connection||connection.sync_status==='reconnect')&&<button className="primary" disabled={pending}
        onClick={()=>change('connect')}>{connection?'Reconnect Google Classroom':'Connect Google Classroom'}</button>}
      {connection&&<><Badge>{syncMessages[connection.sync_status] ?? connection.sync_status}</Badge>
        <button disabled={pending||!configured||connection.sync_status==='reconnect'} onClick={()=>change('refresh')}>Refresh Classroom</button>
        <button disabled={pending} onClick={()=>change('disconnect')}>Disconnect</button></>}
      <Link href="/app/deadlines">Open manual deadlines</Link>
    </div>
    {connection?.last_sync&&<p>Last successful sync <time dateTime={connection.last_sync}>
      {new Date(connection.last_sync).toISOString().slice(0,16).replace('T',' ')} UTC</time></p>}
    {connection?.error_code&&<p>{googleErrors[connection.error_code] ?? 'Classroom needs attention.'}</p>}
    {connection&&connection.catalog.length>0&&<div className="study-stack">
      <h3>Course mapping</h3>
      {!courses.length&&<p>Publish subjects or choose a semester with subjects to map a course.</p>}
      {connection.catalog.map(item=>{
        const mapped=connection.mappings.find(mapping=>mapping.external_course===item.id)?.course_id;
        const elsewhere= mapped && !courses.some(course=>course.id===mapped);
        return <form className="study-form" key={item.id+':'+mapped} onSubmit={event=>map(event,item.id)}>
          <label>{item.name}<select name="course" defaultValue={elsewhere?'elsewhere':mapped ?? ''}>
            {elsewhere&&<option value="elsewhere" disabled>Mapped in another semester</option>}
            <option value="">Skip this course</option>
            {courses.map(course=><option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}</select></label>
          <div className="study-actions"><button disabled={pending||!configured||connection.sync_status==='reconnect'}>Save mapping</button></div>
        </form>;
      })}
      <p>Mapping changes apply to future imports. Classroom submission status and your tracker completion are separate.</p>
    </div>}
    <p role="status">{status}</p>
  </section>;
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
  const format=new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short',timeZone:zone});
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
  return <div className="study-stack">
    <section className="card study-stack">
      <h2>Inbox</h2>
      {!configured&&<p>Open the inbox to check reminders. Background delivery needs the scheduled worker.</p>}
      {data.items.length ? <ul className="rows">{data.items.map(item=><li key={item.id}>
        <div><strong>{item.title}</strong><small>{format.format(new Date(item.due_at))}</small>
          <Link href={item.category==='attendance'?'/app/attendance':item.category==='task'?'/app/deadlines':'/app/planner'}>Open {item.category}</Link></div>
        <div className="study-actions">{!item.read_at&&<><button disabled={working}
          onClick={()=>manage({id:item.id,operation:'read'},'Marked as read.')}>Mark as read</button>
          <button disabled={working} onClick={()=>manage({id:item.id,operation:'snooze',minutes:30},'Snoozed for 30 minutes.')}>Snooze 30 min</button></>}
          {item.read_at&&<Badge>Read</Badge>}</div>
      </li>)}</ul> : <p>You’re caught up.</p>}
    </section>
    <section className="card study-stack">
      <div className="section-heading"><h2>Reminder settings</h2><Badge>{zone}</Badge></div>
      <form className="study-form" onSubmit={save} key={JSON.stringify(prefs)}>
        <label>Daily attendance time (optional)<input name="attendance" type="time" defaultValue={time(prefs?.attendance_time)} /></label>
        <label>Quiet hours start<input name="quietStart" type="time" defaultValue={time(prefs?.quiet_start)} /></label>
        <label>Quiet hours end<input name="quietEnd" type="time" defaultValue={time(prefs?.quiet_end)} /></label>
        <div className="study-actions study-wide"><button className="primary" disabled={working}>Save reminders</button></div>
      </form>
      {!attendanceEnabled&&<p>Enable attendance reminders in <Link href="/app/settings">your profile settings</Link> to use the daily reminder.</p>}
      <h3>Browser push</h3>
      {!publicKey&&<p>Push delivery is unavailable. Check the inbox for reminders.</p>}
      {publicKey&&browser==='unsupported'&&<p>This browser or connection does not support push. Your inbox is available.</p>}
      {publicKey&&browser==='denied'&&<p>Browser permission is blocked. You can manage permission in your browser settings.</p>}
      {publicKey&&browser==='loading'&&<p role="status">Checking browser support…</p>}
      {publicKey&&(browser==='ready'||browser==='subscribed')&&<div className="study-actions">
        <button disabled={working} onClick={push}>{browser==='subscribed'?'Turn off push':'Enable browser push'}</button>
      </div>}
      <p role="status">{status}</p>
    </section>
  </div>;
}
