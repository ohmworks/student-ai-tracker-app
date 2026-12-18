
import Link from 'next/link';
import { date } from '../../../contracts/schemas';
import { getWorkspace } from '../../../server/workspace';
import { academicLink, Badge, ClassBadge, classTime, days, Empty, MissingSemester, PageHeader, ScheduleUnavailable, prettyDate, shiftDate } from '../ui';
import { TimetableEditor, type ScheduleEdit } from './timetable-editor';

export default async function TimetablePage({ searchParams }: {
  searchParams: Promise<{ semester_id?: string; date?: string; view?: string; imported?: string }>;
}) {
  const query = await searchParams;
  const workspace = await getWorkspace(query.semester_id, true);
  if (!workspace) return null;
  if (!workspace.semester) return <MissingSemester title="Timetable" semesters={workspace.semesters} />;
  if (!workspace.scheduleReady) return <><PageHeader title="Timetable" semesters={workspace.semesters} active={workspace.semester.id} /><ScheduleUnavailable /></>;
  const { semester, semesters, courses, lectures, rules, exceptions, today, now, zone } = workspace;
  const parsed = date.safeParse(query.date);
  const fallback = today<semester.starts_on ? semester.starts_on : today>semester.ends_on ? semester.ends_on : today;
  const chosen = parsed.success && parsed.data>=semester.starts_on && parsed.data<=semester.ends_on ? parsed.data : fallback;
  const agenda = query.view==='agenda';
  const weekday = (new Date(chosen+'T12:00:00Z').getUTCDay()+6)%7;
  const monday = shiftDate(chosen,-weekday);
  const dates = agenda ? [chosen] : days.map((_,i) => shiftDate(monday,i));
  const viewLink = (day: string, daily = agenda) => academicLink('/app/timetable',semester.id,{ date:day, view:daily?'agenda':'week' });
  const minEffective = today<semester.starts_on ? semester.starts_on : today;
  const canPlan = !!semester.onboarding_completed_at && !!courses.length;
  const canCreateRule = canPlan && minEffective<=semester.ends_on;
  const effectiveRules = rules.filter(rule => rule.lecture_type && rule.valid_until>=minEffective && !rule.superseded_on);
  const editOptions: ScheduleEdit[] = [];
  if (canCreateRule) editOptions.push({ kind:'rule' });
  if (canPlan) editOptions.push({ kind:'extra' });

  return <>
    <PageHeader title="Timetable" description={'Weekly classes and dated agenda · '+zone} semesters={semesters} active={semester.id}
      action={<>{canCreateRule && <Link href={academicLink('/app/timetable-import',semester.id)} className="button secondary">Import timetable</Link>}
        <Link href={academicLink('/app/onboarding',semester.id,{step:'calendar'})} className="button secondary">Teaching calendar</Link></>} />
    {query.imported==='1'&&<p role="status" className="notice success">Reviewed classes were added to your timetable.</p>}
    {canPlan ? <TimetableEditor semester={semester} courses={courses} today={minEffective} selected={chosen} options={editOptions} />
      : <section className="card"><Empty title="Publish subjects before scheduling classes" art="calendar"
        action={<Link className="button primary" href={academicLink('/app/onboarding',semester.id)}>Finish semester setup</Link>}>
        Set your teaching days and attendance rules in semester setup.</Empty></section>}
    <section className="card calendar">
      <div className="calendar-toolbar">
        <div><h2>{agenda ? prettyDate(chosen,{ weekday:'long',month:'long',day:'numeric' })
          : prettyDate(monday)+' – '+prettyDate(shiftDate(monday,6),{month:'short',day:'numeric',year:'numeric'})}</h2>
          <div className="pager">
            {(agenda ? chosen>semester.starts_on : monday>semester.starts_on) &&
              <Link className="button plain" href={viewLink(shiftDate(chosen,agenda?-1:-7)<semester.starts_on?semester.starts_on:shiftDate(chosen,agenda?-1:-7))}>{agenda?'Previous day':'Previous week'}</Link>}
            <Link className="button plain" href={viewLink(fallback)}>{today===fallback?'Today':'Current semester'}</Link>
            {(agenda ? chosen<semester.ends_on : shiftDate(monday,6)<semester.ends_on) &&
              <Link className="button plain" href={viewLink(shiftDate(chosen,agenda?1:7)>semester.ends_on?semester.ends_on:shiftDate(chosen,agenda?1:7))}>{agenda?'Next day':'Next week'}</Link>}
          </div>
        </div>
        <nav className="segmented" aria-label="Timetable view">
          <Link href={viewLink(chosen,false)} aria-current={!agenda?'page':undefined}>Week</Link>
          <Link href={viewLink(chosen,true)} aria-current={agenda?'page':undefined}>Agenda</Link>
        </nav>
        <form className="date-form">
          <input type="hidden" name="semester_id" value={semester.id} /><input type="hidden" name="view" value={agenda?'agenda':'week'} />
          <label>Jump to date <input type="date" name="date" defaultValue={chosen} key={chosen} min={semester.starts_on} max={semester.ends_on} required /></label>
          <button>Go</button>
        </form>
      </div>
      <div className={agenda?'agenda':'week-grid'}>
        {dates.map(day => {
          const entries = lectures.filter(lecture=>lecture.academic_date===day);
          const within = day>=semester.starts_on && day<=semester.ends_on;
          const isoDay = (new Date(day+'T12:00:00Z').getUTCDay()+6)%7+1;
          const dayExceptions = exceptions.filter(item => day>=item.starts_on && day<=item.ends_on && (!item.weekdays || item.weekdays.includes(isoDay)));
          return <section className={'calendar-day'+(day===today?' current-day':'')} key={day}>
            {!agenda && <h3>{within ? <Link href={viewLink(day,true)}>{prettyDate(day,{weekday:'short',month:'short',day:'numeric'})}</Link> : prettyDate(day,{weekday:'short',month:'short',day:'numeric'})}</h3>}
            {dayExceptions.map(item => <p className="calendar-note" key={item.id}>{item.name}{item.course_id ? ' · '+(courses.find(course=>course.id===item.course_id)?.code ?? 'Subject') : ''}{item.batch ? ' · '+item.batch : ''}</p>)}
            {entries.length ? <ul className="calendar-classes">{entries.map(lecture => {
              const course = courses.find(row=>row.id===lecture.course_id);
              return <li className="calendar-class" key={lecture.id}>
                <small>{classTime(lecture.starts_at,lecture.timezone)}–{classTime(lecture.ends_at,lecture.timezone)}</small>
                <strong>{agenda ? course?.name : course?.code}</strong>
                <small>{[lecture.lecture_type,lecture.batch,lecture.room,agenda?lecture.teacher:null].filter(Boolean).join(' · ')}</small>
                <ClassBadge lecture={lecture} now={now} />
                {agenda && lecture.status!=='rescheduled' && <Link href={academicLink('/app/attendance',semester.id,{date:day})+'#class-'+lecture.id}>Update outcome</Link>}
                {agenda && lecture.policy_id && ['planned','unknown'].includes(lecture.status) &&
                  !lectures.some(original=>original.replacement_id===lecture.id) &&
                  <TimetableEditor semester={semester} courses={courses} today={minEffective} selected={day} options={[{ kind:'reschedule',lecture }]} />}
                {agenda && lecture.replacement_id && <p>Moved to {prettyDate(lectures.find(item=>item.id===lecture.replacement_id)?.academic_date ?? day)}.</p>}
              </li>;
            })}</ul> : <p className="calendar-note">{within?'No classes scheduled':'Outside semester'}</p>}
          </section>;
        })}
      </div>
    </section>
    {canPlan && <section className="card">
      <div className="section-heading"><h2>Weekly classes</h2><Badge>{effectiveRules.length} {effectiveRules.length===1?'weekly class':'weekly classes'}</Badge></div>
      {effectiveRules.length ? <ul className="rows rule-list">{effectiveRules.map(rule => <li key={rule.id}>
        <div><strong>{courses.find(course=>course.id===rule.course_id)?.name}</strong>
          <small>{days[rule.weekday-1]} · {rule.local_start.slice(0,5)}–{rule.local_end.slice(0,5)} · {rule.cadence===2?'Alternating weeks':'Every week'}</small>
          <small>{rule.lecture_type}{rule.room ? ' · '+rule.room : ''}{rule.batch ? ' · '+rule.batch : ''}{rule.teacher ? ' · '+rule.teacher : ''} · From {prettyDate(rule.valid_from)}</small></div>
        <TimetableEditor semester={semester} courses={courses} today={minEffective} selected={chosen}
          options={[{ kind:'rule',rule },{ kind:'retire',rule }]} />
      </li>)}</ul> : <Empty title="No weekly classes yet" art="calendar">Add a weekly class to generate its dates through the semester end.</Empty>}
    </section>}
  </>;
}
