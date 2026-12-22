'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { taskKinds, type Task } from '../../../contracts/study';
import { civilTime } from '../../../domain/study-plan';
import { studyFetch, formText, formNumber } from '../study-client';
import { academicLink, Badge, Empty } from '../ui';

export type SubjectChoice = { id:string; code:string; name:string; delivery_type:string | null };
export const categoryLabels = { assignment:'Assignment', project:'Project', practical:'Practical submission', exam:'Exam' };
const priorities = ['Low','Normal','High'];

export function Tasks({ semester, courses, zone, tasks }: { semester:string; courses:SubjectChoice[]; zone:string; tasks:Task[] }) {
  const router = useRouter();
  const [filter,setFilter] = useState<'upcoming'|'overdue'|'completed'|'undated'>('upcoming');
  const [editing,setEditing] = useState<Task | null>(null);
  const [message,setMessage] = useState('');
  const [pending,setPending] = useState(false);
  const [formVersion,setFormVersion] = useState(0);
  const now = Date.now();
  const matches = (view:typeof filter,task:Task) => view==='completed' ? task.status==='done' : task.status==='todo' &&
    (view==='undated' ? !task.due_at : !!task.due_at && (view==='upcoming' ? Date.parse(task.due_at)>=now : Date.parse(task.due_at)<now));
  const visible = tasks.filter(task => matches(filter,task));
  const counts = Object.fromEntries((['upcoming','overdue','completed','undated'] as const).map(view=>[view,tasks.filter(task=>matches(view,task)).length]));
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true); setMessage('');
    try {
      await studyFetch('study',{ operation:'task',semester_id:semester,course_id:formText(form,'course'),
        ...(editing?{id:editing.id}:{}),title:formText(form,'title'),kind:formText(form,'kind'),priority:formNumber(form,'priority'),
        status:formText(form,'status'),effort_minutes:formNumber(form,'effort'),due:formText(form,'due')||null,
        keep_due: !!editing?.due_at && formText(form,'due') === civilTime(editing.due_at,zone),
        link:formText(form,'link')||null,reminder_minutes:formNumber(form,'reminder') });
      setMessage(editing?'Deadline updated.':'Deadline added.'); setEditing(null); setFormVersion(value=>value+1); router.refresh();
    } catch (error) { setMessage((error as Error).message); }
    finally { setPending(false); }
  }
  async function archive() {
    if (!editing || !window.confirm('Archive “'+editing.title+'”?')) return;
    setPending(true);
    try {
      await studyFetch('study',{operation:'archive_task',semester_id:semester,course_id:editing.course_id,id:editing.id});
      setEditing(null); setMessage('Deadline archived.'); router.refresh();
    } catch (error) { setMessage((error as Error).message); }
    finally { setPending(false); }
  }
  return <div className="study-split form-first">
    <section className="card study-stack">
      <div className="section-heading"><h2>{editing?'Edit deadline':'Add deadline'}</h2>
        <Link href={academicLink('/app/classroom',semester)}>Google Classroom</Link></div>
      <form className="study-form" key={editing?.id ?? formVersion} onSubmit={save}>
        <label className="study-wide">Title<input name="title" required maxLength={120} defaultValue={editing?.title} /></label>
        <label className="study-wide">Subject{editing?<><input value={courses.find(item=>item.id===editing.course_id)?.name ?? ''} readOnly />
          <input type="hidden" name="course" value={editing.course_id} /></>:
          <select name="course">{courses.map(course=><option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}</select>}</label>
        <label className="study-wide">Deadline ({zone})<input name="due" type="datetime-local" defaultValue={editing?.due_at?civilTime(editing.due_at,zone):''} /></label>
        <label>Category<select name="kind" defaultValue={editing?.kind ?? 'assignment'}>{taskKinds.map(kind=>
          <option key={kind} value={kind}>{categoryLabels[kind]}</option>)}</select></label>
        <label>Priority<select name="priority" defaultValue={editing?.priority ?? 2}>{priorities.map((priority,index)=>
          <option key={priority} value={index+1}>{priority}</option>)}</select></label>
        <label className="study-wide">Estimated effort (minutes)<input name="effort" type="number" min="5" max="6000" required defaultValue={editing?.effort_minutes ?? 60} /></label>
        <label className="study-wide">Reminder minutes before (optional)<input name="reminder" type="number" min="0" max="10080"
          defaultValue={editing ? editing.reminder_minutes ?? '' : 60} /></label>
        <label className="study-wide">Status<select name="status" defaultValue={editing?.status ?? 'todo'}><option value="todo">Open</option><option value="done">Completed</option></select></label>
        <label className="study-wide">Link (optional)<input name="link" type="url" maxLength={800} defaultValue={editing?.link ?? ''} /></label>
        <div className="study-wide study-actions"><button className="primary" disabled={pending}>{editing?'Save deadline':'Add deadline'}</button>
          {editing&&<><button type="button" onClick={()=>setEditing(null)}>Cancel</button><button type="button" className="plain" onClick={archive} disabled={pending}>Archive</button></>}</div>
      </form>
      <p className="study-status" role="status">{message}</p>
    </section>
    <section className="card study-stack">
      <div className="section-heading"><h2>Your deadlines</h2><Link href={academicLink('/app/planner',semester)}>Open study planner</Link></div>
      <div className="segmented study-filter" role="group" aria-label="Filter deadlines">
        {(['upcoming','overdue','completed','undated'] as const).map(view=><button type="button" key={view}
          aria-pressed={filter===view} onClick={()=>setFilter(view)}>
          {view[0].toUpperCase()+view.slice(1)}{' '}<span className="count">{counts[view]}</span></button>)}
      </div>
      {visible.length ? <ul className="rows study-tasks">{visible.map(task=>{
        const late = !!task.due_at&&Date.parse(task.due_at)<now;
        return <li key={task.id}>
          <div><strong>{task.title}</strong>
            <small>{courses.find(item=>item.id===task.course_id)?.code} · {categoryLabels[task.kind]} · {task.effort_minutes} min</small>
            {task.external_work&&<small>Classroom submission · {task.submission_state?.replaceAll('_',' ').toLowerCase() ?? 'status unavailable'}
              {task.due_override&&' · Local deadline override'}</small>}
            {task.link&&/^https?:\/\//i.test(task.link)&&<a href={task.link} target="_blank" rel="noreferrer">Open task link</a>}</div>
          <span className="study-when">{task.due_at?new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short',hourCycle:'h23',timeZone:zone}).format(new Date(task.due_at)):'No deadline'}</span>
          <span className="study-state"><Badge tone={task.status==='done'?'positive':late?'negative':task.priority===3?'warning':'neutral'}>
            {task.status==='done'?'Completed':late?'Overdue':priorities[task.priority-1]+' priority'}</Badge></span>
          <button type="button" className="plain" onClick={()=>{setEditing(task);setMessage('');document.querySelector('input[name=title]')?.scrollIntoView({block:'center'});}}>Edit</button>
        </li>;
      })}</ul> : <Empty title={'No '+filter+' deadlines'}>{filter==='upcoming'?'Add a deadline here or import coursework from Google Classroom':'Deadlines that match this filter will appear here'}</Empty>}
    </section>
  </div>;
}
