
'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Course, Lecture, Rule, Semester } from '../../../server/workspace';
import type { ScheduleMutation } from '../../../contracts/schedule';
import { classTime, days } from '../ui';
import { useScheduleWrite } from '../schedule-client';

export type ScheduleEdit = { kind:'rule'; rule?:Rule } | { kind:'retire'; rule:Rule } | { kind:'extra' } | { kind:'reschedule'; lecture:Lecture };

function editLabel(edit: ScheduleEdit) {
  switch (edit.kind) {
    case 'rule': return edit.rule?'Edit weekly class':'Add weekly class';
    case 'retire': return 'End weekly class';
    case 'extra': return 'Add extra class';
    case 'reschedule': return 'Reschedule';
  }
}

export function TimetableEditor({ semester, courses, today, selected, options }: {
  semester: Semester; courses: Course[]; today: string; selected: string; options: ScheduleEdit[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [edit, setEdit] = useState<ScheduleEdit>();
  const [chosenCourse, setCourse] = useState('');
  const { save,busy,feedback,setFeedback } = useScheduleWrite();
  const rule = edit && 'rule' in edit ? edit.rule : undefined;
  const lecture = edit?.kind==='reschedule' ? edit.lecture : undefined;
  const course = courses.find(row=>row.id===chosenCourse);
  const types = course?.delivery_type==='theory' || course?.delivery_type==='practical' ? [course.delivery_type] : ['theory','practical'];
  const minEffective = rule && rule.valid_from>today ? rule.valid_from : today;
  const defaultEffective = selected>=minEffective && edit?.kind==='rule' && !rule ? selected : minEffective;

  useEffect(() => {
    if (edit && !dialog.current?.open) dialog.current?.showModal();
  }, [edit]);

  function open(next: ScheduleEdit) {
    setEdit(next);
    setCourse(next.kind==='rule' && next.rule ? next.rule.course_id : courses[0]?.id ?? '');
    setFeedback(undefined);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit) return;
    const fields = new FormData(event.currentTarget);
    const value = (key:string) => String(fields.get(key) ?? '');
    const common = { semester_id:semester.id };
    const times = { local_start:value('local_start'),local_end:value('local_end') };
    const details = { ...times, course_id:chosenCourse, lecture_type:value('lecture_type') as 'theory'|'practical',
      batch:value('batch'),room:value('room'),teacher:value('teacher'),periods:Number(value('periods')) };
    let body: ScheduleMutation;
    switch (edit.kind) {
      case 'rule': body={ ...common,...details,operation:'rule',rule_id:edit.rule?.id,weekday:Number(value('weekday')),
        cadence:Number(value('cadence')) as 1|2,effective_on:value('effective_on') }; break;
      case 'retire': body={ ...common,operation:'retire',rule_id:edit.rule.id,effective_on:value('effective_on') }; break;
      case 'extra': body={ ...common,...details,operation:'extra',date:value('date') }; break;
      case 'reschedule': body={ ...common,...times,operation:'reschedule',lecture_id:edit.lecture.id,
        version:edit.lecture.version,date:value('date'),reason:value('reason') }; break;
    }
    void save(body,edit.kind==='retire'?'Weekly class ended.':'Timetable updated.',()=>dialog.current?.close());
  }

  return <div className="editor">
    <div className="inline-actions">{options.map(option => <button key={editLabel(option)} type="button"
      className={option.kind==='rule' && !option.rule ? 'primary' : 'secondary'} onClick={()=>open(option)}>{editLabel(option)}</button>)}</div>
    {feedback && !feedback.error && <p className="notice success" role="status">{feedback.text}</p>}
    <dialog ref={dialog} onClose={()=>setEdit(undefined)} onCancel={event=>{if(busy)event.preventDefault();}}
      aria-labelledby={edit?'edit-title-'+(lecture?.id ?? rule?.id ?? 'new'):undefined}>
      {edit && <form className="dialog-form" onSubmit={submit}>
        <div className="section-heading"><h2 id={'edit-title-'+(lecture?.id ?? rule?.id ?? 'new')}>{editLabel(edit)}</h2>
          <button type="button" className="plain" disabled={busy} onClick={()=>dialog.current?.close()}>Close</button></div>
        <fieldset disabled={busy} className="form-grid">
          {(edit.kind==='rule' || edit.kind==='extra') && <>
            <label>Subject<select autoFocus aria-label="Subject" value={chosenCourse} onChange={event=>setCourse(event.target.value)} disabled={!!rule} required>
              {courses.map(course=><option key={course.id} value={course.id}>{course.code} — {course.name}</option>)}</select></label>
            <label>Lecture type<select name="lecture_type" key={chosenCourse} defaultValue={rule?.lecture_type ?? types[0]}>
              {types.map(kind=><option key={kind} value={kind}>{kind==='theory'?'Theory':'Practical'}</option>)}</select></label>
          </>}
          {edit.kind==='rule' && <>
            <label>Day of week<select name="weekday" defaultValue={rule?.weekday ?? ((new Date(defaultEffective+'T12:00:00Z').getUTCDay()+6)%7+1)}>
              {days.map((day,index)=><option key={day} value={index+1}>{day}</option>)}</select></label>
            <label>Repeats<select name="cadence" defaultValue={rule?.cadence ?? 1}><option value="1">Every week</option><option value="2">Alternating weeks</option></select></label>
          </>}
          {(edit.kind==='rule'||edit.kind==='retire') && <label>Effective date<input type="date" name="effective_on"
            min={minEffective} max={semester.ends_on} defaultValue={defaultEffective} required /></label>}
          {(edit.kind==='extra'||edit.kind==='reschedule') && <label>Class date<input type="date" name="date"
            min={semester.starts_on} max={semester.ends_on} defaultValue={selected} required /></label>}
          {edit.kind!=='retire' && <>
            <label>Start time<input type="time" name="local_start" defaultValue={rule?.local_start.slice(0,5) ?? (lecture?classTime(lecture.starts_at,lecture.timezone):'09:00')} required /></label>
            <label>End time<input type="time" name="local_end" defaultValue={rule?.local_end.slice(0,5) ?? (lecture?classTime(lecture.ends_at,lecture.timezone):'10:00')} required /></label>
          </>}
          {(edit.kind==='rule'||edit.kind==='extra') && <>
            <label>Periods<input type="number" name="periods" min={1} max={24} defaultValue={rule?.periods ?? 1} required /></label>
            <label>Room<input name="room" maxLength={120} defaultValue={rule?.room ?? ''} /></label>
            <label>Batch<input name="batch" maxLength={120} defaultValue={rule?.batch ?? ''} /></label>
            <label>Teacher (optional)<input name="teacher" maxLength={240} defaultValue={rule?.teacher ?? ''} /></label>
          </>}
          {edit.kind==='reschedule' && <label className="wide">Reason<input name="reason" maxLength={500} required /></label>}
        </fieldset>
        {(edit.kind==='retire' || rule) && <p>Changes start on the effective date. Recorded outcomes and past classes stay in the timetable.</p>}
        {edit.kind==='rule' && <p>Alternating weeks start in the week containing the effective date.</p>}
        {feedback?.error && <p role="alert" className="notice">{feedback.text}</p>}
        <button className="primary" disabled={busy}>{busy?'Saving…':edit.kind==='retire'?'Confirm end':'Save class'}</button>
      </form>}
    </dialog>
  </div>;
}
