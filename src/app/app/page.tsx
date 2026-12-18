import Link from 'next/link';
import type { Work } from '../../contracts/study';
import { studyDb } from '../../server/block-b';
import { getWorkspace, localDate } from '../../server/workspace';
import { Icon } from './icons';
import { academicLink, Badge, Bar, ClassBadge, classTime, Empty, MissingSemester, PageHeader, percentage, prettyDate, Ring, ScheduleUnavailable, type Tone } from './ui';

function dayCount(from: string, to: string) {
  return Math.round((Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000);
}
function relative(instant: string, now: string) {
  const hours = (Date.parse(instant)-Date.parse(now))/3600000;
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  return hours<24 ? format.format(Math.max(1, Math.round(hours)), 'hour') : format.format(Math.round(hours/24), 'day');
}

export default async function Workspace({ searchParams }: { searchParams: Promise<{ semester_id?: string }> }) {
  const workspace = await getWorkspace((await searchParams).semester_id);
  if (!workspace) return null;
  if (!workspace.semester) return <MissingSemester title="Overview" semesters={workspace.semesters} />;
  const { semester, semesters, now, zone, lectures, subjects, deadlines, profile, student } = workspace;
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

  // Attendance health: every tracked scope, most at-risk first.
  const health = subjects.flatMap(({ course, scopes }) => scopes.map(scope => {
    const value = scope.facts?.percentage ?? null;
    const below = !!scope.facts?.known && scope.facts.present*10000<scope.thresholdBps*scope.facts.known;
    const state: { label: string; tone: Tone; rank: number } = scope.incomplete ? { label: 'Provisional', tone: 'warning', rank: 1 }
      : below ? { label: scope.unreachable ? 'Unreachable' : 'Below target', tone: 'negative', rank: 0 }
      : scope.facts?.known ? { label: 'On target', tone: 'positive', rank: 2 } : { label: 'No records yet', tone: 'neutral', rank: 3 };
    return { course, scope, value, state };
  })).sort((a,b) => a.state.rank-b.state.rank || (a.value ?? 101)-(b.value ?? 101));
  const tracked = health.filter(item => item.scope.facts?.known);
  const onTarget = tracked.filter(item => item.state.tone==='positive').length;

  // Semester progress (calendar days, inclusive).
  const length = Math.max(1, dayCount(semester.starts_on, semester.ends_on)+1);
  const elapsed = Math.max(0, Math.min(length, dayCount(semester.starts_on, displayToday)+1));
  const progress = Math.round(elapsed/length*100);

  // Study snapshot from the existing study workspace view; hidden when that schema or data is unavailable.
  const work = semester.onboarding_completed_at && subjects.length
    ? await studyDb(student).rpc('block_b_workspace',{ semester: semester.id, view_name: 'work' })
      .then(result => result.error ? null : result.data as Work | null, () => null)
    : null;
  const sessions = (work?.sessions ?? []).filter(item => !item.done && Date.parse(item.ends_at)>=Date.parse(now))
    .sort((a,b) => Date.parse(a.starts_at)-Date.parse(b.starts_at)).slice(0,3);
  const topics = work?.topics ?? [];
  const topicProgress = topics.length ? Math.round(topics.reduce((sum,item) => sum+item.progress,0)/topics.length) : null;
  const dateTime = new Intl.DateTimeFormat('en',{ timeZone:displayZone,weekday:'short',hour:'numeric',minute:'2-digit' });
  const first = profile?.display_name?.trim().split(/\s+/)[0];
  const hour = Number(new Intl.DateTimeFormat('en-GB',{ timeZone: displayZone, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
  const greeting = hour<12 ? 'Good morning' : hour<17 ? 'Good afternoon' : 'Good evening';
  const nowMs = Date.parse(now);
  const nextClass = todaysClasses.find(lecture => Date.parse(lecture.ends_at)>nowMs && lecture.status!=='cancelled');

  return <>
    <PageHeader title="Overview" description={prettyDate(displayToday,{ weekday: 'long', month: 'long', day: 'numeric' })+' · '+displayZone}
      semesters={semesters} active={semester.id} />
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-main">
        <p className="eyebrow">{semester.name}</p>
        <h2 id="hero-title">{first ? greeting+', '+first : 'Your semester at a glance'}</h2>
        <p>{prettyDate(semester.starts_on)} – {prettyDate(semester.ends_on,{ month: 'short', day: 'numeric', year: 'numeric' })}
          {elapsed>0 && elapsed<length ? ' · Day '+elapsed+' of '+length : elapsed>=length ? ' · Semester ended' : ' · Starts soon'}</p>
        <div className="hero-progress"><Bar value={progress} /><small>{progress}% of the semester elapsed</small></div>
      </div>
      <div className="hero-side">
        <Link className="button primary" href={here(semester.onboarding_completed_at ? '/app/timetable' : '/app/onboarding')}>
          {semester.onboarding_completed_at ? 'Open timetable' : 'Finish semester setup'} <Icon name="arrow" size={16} />
        </Link>
      </div>
      <dl className="stat-strip">
        <div><dt>Classes today</dt><dd>{todaysClasses.filter(item => item.status!=='cancelled').length}</dd></div>
        <div><dt>Awaiting check-in</dt><dd>{unresolved.length}</dd></div>
        <div><dt>Subjects on target</dt><dd>{tracked.length ? onTarget+' / '+tracked.length : '—'}</dd></div>
        <div><dt>Open deadlines</dt><dd>{deadlines.length}{deadlines.length===5 ? '+' : ''}</dd></div>
      </dl>
    </section>

    {!workspace.scheduleReady && <ScheduleUnavailable />}
    {workspace.scheduleReady && <div className="dashboard-grid">
      <section className="card span-2 tall">
        <div className="section-heading"><div><h2>Today’s classes</h2>
          <small>{nextClass ? 'Next: '+(subjects.find(item => item.course.id===nextClass.course_id)?.course.code ?? 'Class')+' at '+classTime(nextClass.starts_at,displayZone) : todaysClasses.length ? 'All done for today' : 'Nothing scheduled'}</small></div>
          <Link href={here('/app/timetable')}>View timetable</Link></div>
        {todaysClasses.length ? <ol className="timeline">{todaysClasses.map(lecture => {
          const subject = subjects.find(item => item.course.id===lecture.course_id);
          const phase = Date.parse(lecture.ends_at)<=nowMs ? 'past' : Date.parse(lecture.starts_at)<=nowMs ? 'live' : 'upcoming';
          return <li key={lecture.id} className={'timeline-item '+phase}>
            <span className="timeline-time">{classTime(lecture.starts_at,displayZone)}<small>{classTime(lecture.ends_at,displayZone)}</small></span>
            <span className="timeline-dot" aria-hidden="true" />
            <div className="timeline-body"><div><strong>{subject?.course.name ?? 'Class'}</strong>
              <small>{[subject?.course.code, lecture.lecture_type, lecture.room].filter(Boolean).join(' · ')}{phase==='live' ? ' · In progress' : ''}</small></div>
              <ClassBadge lecture={lecture} now={now} /></div>
          </li>;
        })}</ol> : <Empty title="No classes on the agenda" art="calendar">Scheduled classes for today will appear here.</Empty>}
      </section>
      <section className="card check-card">
        <div className="section-heading"><h2>Attendance check-in</h2><Badge tone={unresolved.length ? 'warning' : 'positive'}>{unresolved.length ? 'Action needed' : 'Up to date'}</Badge></div>
        <div className="check-figure"><div className="check-count">{unresolved.length}</div>
          <p>{unresolved.length===1 ? 'Class needs an outcome' : 'Unresolved classes'}</p></div>
        <Link href={academicLink('/app/attendance',semester.id,unresolved.length ? { view: 'pending' } : {})} className={'button '+(unresolved.length ? 'primary' : 'secondary')}>Open check-in</Link>
      </section>
      <section className="card quick-card">
        <h2>Quick actions</h2>
        <ul className="quick-actions">
          <li><Link href={academicLink('/app/attendance',semester.id,{ view: 'pending' })}><Icon name="attendance" /><span>Record attendance</span></Link></li>
          <li><Link href={here('/app/leave')}><Icon name="leave" /><span>Simulate a leave</span></Link></li>
          <li><Link href={here('/app/deadlines')}><Icon name="plus" /><span>Add a deadline</span></Link></li>
          <li><Link href={here('/app/tutor')}><Icon name="tutor" /><span>Ask the tutor</span></Link></li>
        </ul>
      </section>
      <section className="card span-2 tall">
        <div className="section-heading"><div><h2>Attendance health</h2><small>Current percentage against each subject’s target</small></div>
          <Link href={here('/app/subjects')}>View subjects</Link></div>
        {health.length ? <ul className="health-list">{health.slice(0,6).map(({ course, scope, value, state }) =>
          <li key={course.id+scope.category}>
            <Ring value={value} target={scope.thresholdBps/100} tone={state.tone} size={52} />
            <div className="health-text"><strong>{course.name}</strong>
              <small>{course.code}{scope.category==='combined' ? '' : ' · '+scope.category} · {percentage(scope.thresholdBps/100)} target
                {scope.facts?.known ? ' · '+scope.facts.present+'/'+scope.facts.known+' recorded' : ''}{scope.unresolved ? ' · '+scope.unresolved+' unresolved' : ''}</small></div>
            <div className="health-figure"><strong className="health-value">{percentage(value)}</strong><Badge tone={state.tone}>{state.label}</Badge></div>
          </li>)}</ul>
          : <Empty title="No published subjects" art="chart">Publish subjects in semester setup to track their attendance.</Empty>}
        {health.length>6 && <p className="more-note">{health.length-6} more in Subjects.</p>}
      </section>
      <section className="card">
        <div className="section-heading"><h2>Upcoming deadlines</h2><Link href={here('/app/deadlines')}>View deadlines</Link></div>
        {deadlines.length ? <ul className="rows deadline-list">{deadlines.map(task => {
          const soon = Date.parse(task.due_at!)-nowMs<3*86400000;
          return <li key={task.id}><span className={'deadline-mark'+(soon ? ' soon' : '')} aria-hidden="true"><Icon name="deadlines" size={16} /></span>
            <div><strong>{task.title}</strong><small>{subjects.find(item => item.course.id===task.course_id)?.course.code} · {new Intl.DateTimeFormat('en',{ timeZone:displayZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit' }).format(new Date(task.due_at!))}</small></div>
            <Badge tone={soon ? 'warning' : 'neutral'}>{relative(task.due_at!, now)}</Badge></li>;
        })}</ul>
          : <Empty title="No upcoming deadlines">Open assignments with due dates will appear here.</Empty>}
      </section>
      <section className="card">
        <div className="section-heading"><h2>Study plan</h2><Link href={here('/app/planner')}>Plan study time</Link></div>
        {sessions.length ? <ul className="rows">{sessions.map(item => <li key={item.id}>
          <div><strong>{item.title}</strong><small>{subjects.find(subject => subject.course.id===item.course_id)?.course.code} · {item.kind}</small></div>
          <span className="time-chip">{dateTime.format(new Date(item.starts_at))}</span></li>)}</ul>
          : <Empty title="No sessions scheduled">Generate a plan to fit study time around your classes.</Empty>}
        {topicProgress!==null && <div className="topic-progress"><div className="section-heading"><small>Syllabus coverage · {topics.length} {topics.length===1 ? 'topic' : 'topics'}</small><strong>{topicProgress}% avg</strong></div><Bar value={topicProgress} tone="positive" /></div>}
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
