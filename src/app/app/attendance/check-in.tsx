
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

export function CheckIn({ semesterId, now, lectures, courses }: { semesterId:string; now:string; lectures:Lecture[]; courses:Course[] }) {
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
  return <form onSubmit={submit} className="check-in-form">
    <fieldset disabled={busy}>
      <legend className="sr-only">Lecture outcomes</legend>
      {!!needsOutcome.length && <div className="bulk-actions">
        <div><strong>{needsOutcome.length} available for quick check-in</strong><p>Apply one outcome, then adjust individual classes before saving.</p></div>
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
          <div><strong>{text}</strong><small>{prettyDate(lecture.academic_date)} · {starts}–{ends}{lecture.lecture_type?' · '+lecture.lecture_type:''}{lecture.room?' · '+lecture.room:''}</small>
            {!lecture.policy_id && <small>Historical class without policy evidence</small>}</div>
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
