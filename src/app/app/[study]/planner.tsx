'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { sessionKinds, type SessionDraft, type StudySession, type Topic, type Work } from '../../../contracts/study';
import { civilTime, proposePlan } from '../../../domain/study-plan';
import { studyFetch, formText, formNumber } from '../study-client';
import { Empty, shiftDate } from '../ui';
import type { SubjectChoice } from './tasks';

const kinds = { study:'Study', revision:'Revision', practice:'Practice' };

function SessionFields({ row, courses, label, onChange, onRemove }: {
  row:SessionDraft; courses:SubjectChoice[]; label:string; onChange:(changes:Partial<SessionDraft>)=>void; onRemove?:()=>void;
}) {
  return <fieldset className="study-form study-fieldset thirds"><legend>{label}</legend>
    <label>Title<input value={row.title} required maxLength={120} onChange={event=>onChange({title:event.target.value})} /></label>
    <label>Subject<select value={row.course_id} disabled={!!row.assignment_id || !!row.id}
      onChange={event=>onChange({course_id:event.target.value})}>{courses.map(course=>
        <option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}</select></label>
    <label>Session type<select value={row.kind} onChange={event=>onChange({kind:event.target.value as SessionDraft['kind']})}>
      {sessionKinds.map(kind=><option key={kind} value={kind}>{kinds[kind]}</option>)}</select></label>
    <label>Start<input type="datetime-local" value={row.start} required onChange={event=>onChange({start:event.target.value})} /></label>
    <label>End<input type="datetime-local" value={row.end} required onChange={event=>onChange({end:event.target.value})} /></label>
    <label>Reminder minutes before (optional)<input type="number" value={row.reminder_minutes ?? ''} min="0" max="10080"
      onChange={event=>onChange({reminder_minutes:event.target.value===''?null:Number(event.target.value)})} /></label>
    {row.id&&<label className="study-check"><input type="checkbox" checked={row.done} onChange={event=>onChange({done:event.target.checked})} /> Completed</label>}
    {onRemove&&<div className="study-wide study-actions"><button type="button" className="plain" onClick={onRemove}>Remove this proposal</button></div>}
  </fieldset>;
}

export function Planner({ semester,courses,zone,work,today }: {
  semester:string; courses:SubjectChoice[]; zone:string; work:Work; today:string;
}) {
  const router = useRouter();
  const [draft,setDraft] = useState<SessionDraft[]>([]);
  const [unscheduled,setUnscheduled] = useState<{ title:string; minutes:number }[]>([]);
  const [editing,setEditing] = useState<SessionDraft | null>(null);
  const [topic,setTopic] = useState<Topic | null>(null);
  const [topicKey,setTopicKey] = useState(0);
  const [status,setStatus] = useState('');
  const [pending,setPending] = useState(false);
  const tomorrow = shiftDate(today,1);
  const proposalLimit = shiftDate(today,17);
  const format = new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short',hourCycle:'h23',timeZone:zone});

  function propose(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const from = formText(data,'from');
    const to = formText(data,'to');
    if (from>=to) { setStatus('Choose an end time after the start time.'); return; }
    const plan = proposePlan(work,{first:formText(data,'first'),from,to,days:formNumber(data,'days') ?? 1,zone,now:Date.now()});
    setDraft(plan.sessions); setUnscheduled(plan.unscheduled); setEditing(null);
    setStatus((plan.sessions.length ? plan.sessions.length+' proposed sessions. Review the times before accepting.' :
      'No sessions fit the selected window or there is no open work.') +
      (plan.skippedDays ? ' A day was skipped because a selected time does not exist in this timezone.' : ''));
  }
  async function submit(body:Record<string,unknown>, success:string, after:()=>void) {
    setPending(true); setStatus('');
    try {
      await studyFetch('study',{semester_id:semester,...body});
      setStatus(success); after(); router.refresh();
    } catch(error) { setStatus((error as Error).message); }
    finally { setPending(false); }
  }
  function edit(session:StudySession) {
    const { starts_at,ends_at,...row } = session;
    setEditing({...row,start:civilTime(starts_at,zone),end:civilTime(ends_at,zone)});
  }
  function saveTopic(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void submit({operation:'topic',...(topic?{id:topic.id}:{}),course_id:formText(data,'course'),title:formText(data,'title'),
      progress:formNumber(data,'progress'),practice:formText(data,'practice')},'Topic saved.',()=>{setTopic(null);setTopicKey(key=>key+1);});
  }

  return <div className="study-stack">
    <section className="card study-stack">
      <div className="section-heading"><h2>Build a study plan</h2><span className="hint">Times in {zone}</span></div>
      <form className="study-form quarters" onSubmit={propose}>
        <label>Start date<input name="first" type="date" min={today} max={proposalLimit} defaultValue={tomorrow} required /></label>
        <label>Days<input name="days" type="number" min="1" max="14" defaultValue="5" required /></label>
        <label>Available from<input name="from" type="time" defaultValue="17:00" required /></label>
        <label>Available until<input name="to" type="time" defaultValue="21:00" required /></label>
        <div className="study-wide study-actions"><button className={draft.length?undefined:'primary'} disabled={pending}>Generate plan</button>
          <button type="button" onClick={()=>setEditing({course_id:courses[0].id,title:'',kind:'revision',assignment_id:null,
            start:tomorrow+'T17:00',end:tomorrow+'T17:30',reminder_minutes:10,done:false})}>Add a session</button></div>
      </form>
      {unscheduled.length>0&&<div className="notice study-notice">
        <strong>Work exceeds the available time</strong><ul>{unscheduled.map((item,index)=>
          <li key={item.title+index}>{item.title} · {item.minutes} min still to schedule</li>)}</ul></div>}
      {draft.length>0&&<form className="study-stack" onSubmit={event=>{
        event.preventDefault();
        void submit({operation:'sessions',rows:draft},'Study plan accepted.',()=>{setDraft([]);setUnscheduled([]);});
      }}>
        {draft.map((row,index)=><SessionFields key={index} row={row} courses={courses} label={'Proposed session '+(index+1)}
            onChange={changes=>setDraft(items=>items.map((item,position)=>position===index?{...item,...changes}:item))}
            onRemove={()=>setDraft(items=>items.filter((_,position)=>position!==index))} />)}
        <div className="study-actions"><button className="primary" disabled={pending}>Accept study plan</button>
          <button type="button" onClick={()=>{setDraft([]);setUnscheduled([]);}}>Discard proposal</button></div>
      </form>}
      <p className="study-status" role="status">{status}</p>
    </section>
    <section className="card study-stack">
      <div className="section-heading"><h2>Saved study sessions</h2></div>
      {editing&&<form className="study-stack" onSubmit={event=>{
        event.preventDefault(); void submit({operation:'sessions',rows:[editing]},'Study session saved.',()=>setEditing(null));
      }}>
        <SessionFields row={editing} courses={courses} label={editing.id?'Edit session':'New session'} onChange={changes=>setEditing({...editing,...changes})} />
        <div className="study-actions"><button className="primary" disabled={pending}>Save session</button>
          <button type="button" onClick={()=>setEditing(null)}>Cancel</button></div>
      </form>}
      {work.sessions.length ? <ul className="rows">{work.sessions.map(item=><li key={item.id}><div>
        <strong>{item.title}</strong><small>{format.format(new Date(item.starts_at))} – {format.format(new Date(item.ends_at))}</small>
        <small>{courses.find(course=>course.id===item.course_id)?.code} · {kinds[item.kind]}{item.done?' · Completed':''}</small></div>
        <div className="study-actions"><button type="button" className="plain" onClick={()=>edit(item)}>Edit</button>
          <button type="button" className="plain" disabled={pending} onClick={()=>{if(window.confirm('Remove “'+item.title+'”?'))
            void submit({operation:'remove_session',course_id:item.course_id,id:item.id},'Session removed.',()=>setEditing(null));}}>Remove</button></div>
      </li>)}</ul> : <Empty title="No study sessions yet">Your accepted plan and the sessions you add will appear here</Empty>}
    </section>
    <section className="card study-stack">
      <div className="section-heading"><h2>Syllabus and practice</h2></div>
      <form className="study-form thirds" onSubmit={saveTopic} key={topic?.id ?? topicKey}>
        <label>Topic<input name="title" required maxLength={120} defaultValue={topic?.title} /></label>
        <label>Subject<select name="course" defaultValue={topic?.course_id} aria-disabled={!!topic} onChange={event=>{
          if(topic) event.currentTarget.value=topic.course_id;
        }}>{courses.map(course=><option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}</select></label>
        <label>Progress (%)<input type="number" name="progress" min="0" max="100" defaultValue={topic?.progress ?? 0} required /></label>
        <label className="study-wide">Practice questions<textarea name="practice" maxLength={2000} defaultValue={topic?.practice} rows={3} /></label>
        <div className="study-actions study-wide"><button disabled={pending}>{topic?'Save topic':'Add topic'}</button>
          {topic&&<button type="button" onClick={()=>setTopic(null)}>Cancel</button>}</div>
      </form>
      {work.topics.length>0&&<ul className="rows">{work.topics.map(item=><li key={item.id}><div>
        <strong>{item.title}</strong><small>{courses.find(course=>course.id===item.course_id)?.code} · {item.progress}% complete</small>
        {item.practice&&<p className="study-answer">{item.practice}</p>}</div>
        <div className="study-actions"><button type="button" className="plain" onClick={()=>setTopic(item)}>Edit</button>
          <button type="button" className="plain" disabled={pending} onClick={()=>{if(window.confirm('Remove “'+item.title+'”?'))
            void submit({operation:'remove_topic',course_id:item.course_id,id:item.id},'Topic removed.',()=>setTopic(null));}}>Remove</button></div>
      </li>)}</ul>}
    </section>
  </div>;
}
