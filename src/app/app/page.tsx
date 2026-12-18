
import Link from 'next/link';
import { getWorkspace, localDate } from '../../server/workspace';
import { academicLink, Badge, ClassBadge, classTime, Empty, MissingSemester, PageHeader, percentage, prettyDate, ScheduleUnavailable } from './ui';

export default async function Workspace({ searchParams }: { searchParams: Promise<{ semester_id?: string }> }) {
  const workspace = await getWorkspace((await searchParams).semester_id);
  if (!workspace) return null;
  if (!workspace.semester) return <MissingSemester title="Overview" semesters={workspace.semesters} />;
  const { semester, semesters, now, zone, lectures, subjects, deadlines, profile } = workspace;
  const here = (path: string) => academicLink(path, semester.id);
  const displayZone = profile?.timezone ?? zone;
  const displayToday = localDate(now,displayZone);
  const todaysClasses = lectures.filter(lecture => localDate(lecture.starts_at,displayZone)===displayToday);
  const unresolved = lectures.filter(lecture => {
    const scope = subjects.find(item=>item.course.id===lecture.course_id)?.scopes.find(item=>item.category===lecture.attendance_category);
    if (scope?.cutoff && lecture.academic_date<=scope.cutoff) return false;
    return Date.parse(lecture.starts_at)<=Date.parse(now) &&
    (lecture.status==='planned' || lecture.status==='unknown' || (lecture.status==='held' && (!lecture.attendance || lecture.attendance==='unknown')));
  });
  const attention = subjects.flatMap(({ course, scopes }) => scopes.filter(scope =>
    (scope.facts?.known && scope.facts.present*10000<scope.thresholdBps*scope.facts.known) ||
    scope.incomplete || scope.unreachable).map(scope => ({ course, scope })));
  return <>
    <PageHeader title="Overview" description={prettyDate(displayToday,{ weekday: 'long', month: 'long', day: 'numeric' })+' · '+displayZone}
      semesters={semesters} active={semester.id} />
    <section className="hero">
      <div><p className="eyebrow">{semester.name}</p><h2>{profile?.display_name ? 'Welcome, '+profile.display_name.trim().split(/\s+/)[0] : 'Your semester at a glance'}</h2>
        <p>{prettyDate(semester.starts_on)} – {prettyDate(semester.ends_on,{ month: 'short', day: 'numeric', year: 'numeric' })}</p></div>
      <Link className="button primary" href={here(semester.onboarding_completed_at ? '/app/timetable' : '/app/onboarding')}>
        {semester.onboarding_completed_at ? 'Open timetable' : 'Finish semester setup'} <span aria-hidden="true">↗</span>
      </Link>
    </section>
    {!workspace.scheduleReady && <ScheduleUnavailable />}
    {workspace.scheduleReady && <div className="dashboard-grid">
      <section className="card">
        <div className="section-heading"><h2>Today’s classes</h2><Link href={here('/app/timetable')}>View timetable</Link></div>
        {todaysClasses.length ? <ul className="rows">{todaysClasses.map(lecture => {
          const subject = subjects.find(item => item.course.id===lecture.course_id);
          return <li key={lecture.id}><div><strong>{subject?.course.name ?? 'Class'}</strong>
            <small>{classTime(lecture.starts_at,displayZone)}–{classTime(lecture.ends_at,displayZone)}{lecture.room ? ' · '+lecture.room : ''}</small>
          </div><ClassBadge lecture={lecture} now={now} /></li>;
        })}</ul> : <Empty title="No classes on the agenda">Scheduled classes for today will appear here.</Empty>}
      </section>
      <section className="card check-card">
        <div className="section-heading"><h2>Attendance check-in</h2><Badge tone={unresolved.length ? 'warning' : 'neutral'}>{unresolved.length ? 'Action needed' : 'Up to date'}</Badge></div>
        <div className="check-count">{unresolved.length}</div>
        <p>{unresolved.length===1 ? 'Class needs an outcome' : 'Unresolved classes'}</p>
        <Link href={academicLink('/app/attendance',semester.id,unresolved.length ? { view: 'pending' } : {})} className="button secondary">Open check-in</Link>
      </section>
      <section className="card">
        <div className="section-heading"><h2>Subjects needing attention</h2><Link href={here('/app/subjects')}>View subjects</Link></div>
        {attention.length ? <ul className="rows">{attention.slice(0,5).map(({ course, scope }) =>
          <li key={course.id+scope.category}><div><strong>{course.code} — {course.name}</strong>
            <small>{scope.category==='combined' ? '' : scope.category+' · '}{scope.incomplete ? 'Incomplete attendance' : percentage(scope.thresholdBps/100)+' target'}</small></div>
            <Badge tone={scope.incomplete ? 'warning' : 'negative'}>{percentage(scope.facts?.percentage ?? null)}</Badge></li>
        )}</ul> : <Empty title={subjects.length ? 'No subjects flagged' : 'No published subjects'}>{subjects.length ? 'Subjects below target or with incomplete records will appear here.' : 'Publish subjects in semester setup to track their attendance.'}</Empty>}
      </section>
      <section className="card">
        <div className="section-heading"><h2>Upcoming deadlines</h2><Link href={here('/app/deadlines')}>View deadlines</Link></div>
        {deadlines.length ? <ul className="rows">{deadlines.map(task => <li key={task.id}><div><strong>{task.title}</strong><small>{subjects.find(item => item.course.id===task.course_id)?.course.code}</small></div>
          <span>{new Intl.DateTimeFormat('en',{ timeZone:displayZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit' }).format(new Date(task.due_at!))}</span></li>)}</ul>
          : <Empty title="No upcoming deadlines">Open assignments with due dates will appear here.</Empty>}
      </section>
    </div>}
    <section className="card">
      <div className="section-heading"><h2>Your subjects</h2><Link href={here('/app/onboarding')}>Edit semester setup</Link></div>
      {subjects.length ? <ul className="subject-preview">{subjects.map(({ course }) =>
        <li key={course.id}><Link href={here('/app/subjects')+'#subject-'+course.id}><strong>{course.code} — {course.name}</strong><small>{percentage(course.threshold_bps/100)} target</small></Link></li>
      )}</ul> : <Empty title="No subjects yet">Add subjects in semester setup.</Empty>}
    </section>
  </>;
}
