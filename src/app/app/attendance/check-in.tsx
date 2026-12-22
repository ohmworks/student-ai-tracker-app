
'use client';

import { useState, type FormEvent } from 'react';
import type { Course, Lecture } from '../../../server/workspace';
import type { Outcome } from '../../../contracts/schedule';
import { ClassBadge, classTime, prettyDate } from '../ui';
import { useScheduleWrite } from '../schedule-client';

const labels: Record<Outcome,string> = {
  present:'Present', absent:'Absent', cancelled:'Cancelled', unrecorded:'Unrecorded', held_unknown:'Held, attendance unrecorded',
};

function baseline(lecture: Lecture): Outcome {
  if (lecture.status==='cancelled') return 'cancelled';
  if (lecture.attendance==='present' || lecture.attendance==='absent') return lecture.attendance;
  return lecture.status==='held' ? 'held_unknown' : 'unrecorded';
}

export function CheckIn({ semesterId, now, dated, lectures, courses }: { semesterId:string; now:string; dated:boolean; lectures:Lecture[]; courses:Course[] }) {
  const [draft, setDraft] = useState<Record<string,{ outcome:Outcome; version:number }>>({});
  const { save,busy,feedback } = useScheduleWrite();
  const canConfirm = (lecture: Lecture) => lecture.policy_id && Date.parse(lecture.starts_at)<=Date.parse(now);
  const needsOutcome = lectures.filter(lecture => canConfirm(lecture) &&
    ['unrecorded','held_unknown'].includes(baseline(lecture)) && lecture.status!=='rescheduled');
  const changed = lectures.filter(lecture => draft[lecture.id] && baseline(lecture)!==draft[lecture.id].outcome);
  const correction = changed.some(lecture=>lecture.status==='held' || lecture.status==='cancelled');
  function bulk(outcome: 'present'|'absent') {
    setDraft(state=>({ ...state, ...Object.fromEntries(needsOutcome.map(lecture =>
      [lecture.id,{ outcome, version:lecture.version }])) }));
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const reason = String(new FormData(form).get('reason') ?? '').trim() || 'Attendance check-in';
    void save({ operation:'mark',semester_id:semesterId,entries:changed.map(lecture => ({
      lecture_id:lecture.id,...draft[lecture.id],reason,
    })) },'Attendance saved.',()=>{setDraft({});form.reset();});
  }
  return <form onSubmit={submit}>
    <fieldset disabled={busy}>
      <legend className="sr-only">Lecture outcomes</legend>
      {!!needsOutcome.length && <div className="check-bulk">
        <p><strong>{needsOutcome.length} {needsOutcome.length===1?'class needs':'classes need'} an outcome</strong> Mark them together, then adjust any class before saving.</p>
        <div className="inline-actions"><button type="button" onClick={()=>bulk('present')}>Mark all present</button><button type="button" onClick={()=>bulk('absent')}>Mark all absent</button></div>
      </div>}
      <ul className="rows check-list">{lectures.map(lecture=>{
        const subject = courses.find(course=>course.id===lecture.course_id);
        const text = subject?.name ?? 'Class';
        const starts = classTime(lecture.starts_at,lecture.timezone), ends = classTime(lecture.ends_at,lecture.timezone);
        const old = baseline(lecture);
        const allowed: Outcome[] = canConfirm(lecture) ? ['present','absent','cancelled','unrecorded','held_unknown'] : ['cancelled','unrecorded'];
        // An imported outcome stays visible until enough evidence exists to verify it.
        if (!allowed.includes(old)) allowed.push(old);
        return <li key={lecture.id} id={'class-'+lecture.id}>
          <div className="check-time">{dated && <small>{prettyDate(lecture.academic_date)}</small>}<span>{starts}–{ends}</span></div>
          <div><strong>{text}</strong>
            <small className="class-meta">{[lecture.lecture_type,lecture.room].filter(Boolean).join(' · ')}</small>
            {!lecture.policy_id && <small>Recorded before attendance rules were set</small>}</div>
          <ClassBadge lecture={lecture} now={now} />
          {lecture.status!=='rescheduled' && <select aria-label={text+' outcome at '+starts} value={draft[lecture.id]?.outcome ?? old}
            onChange={event=>setDraft(state=>({...state,[lecture.id]:{version:lecture.version,outcome:event.target.value as Outcome}}))}>
            {allowed.map(outcome=><option value={outcome} key={outcome}>{labels[outcome]}</option>)}
          </select>}
        </li>;
      })}</ul>
      <div className="check-footer">
        {changed.length>0 && <label>{correction?'Reason for correction':'Note (optional)'}<input name="reason"
          required={correction} maxLength={500} pattern=".*\S.*" /></label>}
        <button className="primary" disabled={busy || !changed.length}>{busy?'Saving…':changed.length>0?'Save '+changed.length+' '+(changed.length===1?'outcome':'outcomes'):'Save attendance'}</button>
        {changed.length>0 && <button type="button" className="plain" onClick={()=>setDraft({})}>Clear changes</button>}
      </div>
    </fieldset>
    {feedback && <p className={'notice'+(feedback.error?'':' success')} role={feedback.error?'alert':'status'}>{feedback.text}</p>}
  </form>;
}
