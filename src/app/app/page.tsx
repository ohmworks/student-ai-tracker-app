import Link from 'next/link';
import type { Work } from '../../contracts/study';
import { studyDb } from '../../server/block-b';
import { getWorkspace, localDate } from '../../server/workspace';
import { academicLink, Bar, ClassBadge, classTime, Empty, MissingSemester, PageHeader, percentage, prettyDate, ScheduleUnavailable, type Tone } from './ui';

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
  const dateTime = new Intl.DateTimeFormat('en',{ timeZone:displayZone,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23' });
  const dueTime = new Intl.DateTimeFormat('en',{ timeZone:displayZone,month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23' });
  const nowMs = Date.parse(now);
  const nextClass = todaysClasses.find(lecture => Date.parse(lecture.ends_at)>nowMs && lecture.status!=='cancelled');
  const codeOf = (courseId: string) => subjects.find(item => item.course.id===courseId)?.course.code;
  const semesterDay = displayToday>semester.ends_on ? 'Semester ended' : elapsed>0 ? 'Day '+elapsed+' of '+length : 'Starts soon';

  return <>
    <PageHeader title="Overview" description={prettyDate(displayToday,{ weekday: 'long', month: 'long', day: 'numeric' })+' · '+displayZone}
      semesters={semesters} active={semester.id}
      action={semester.onboarding_completed_at ? undefined : <Link className="button primary" href={here('/app/onboarding')}>Finish semester setup</Link>} />

    <section className="card overview-summary" aria-label="Semester summary">
      <dl className="overview-stats">
        <div><dt>Classes today</dt><dd>{todaysClasses.filter(item => item.status!=='cancelled').length}</dd></div>
        <div><dt>Awaiting check-in</dt><dd className="check-count">{unresolved.length}</dd></div>
        <div><dt>Attendance on target</dt><dd>{tracked.length ? onTarget+' / '+tracked.length : '—'}</dd></div>
        <div><dt>Open deadlines</dt><dd>{deadlines.length}{deadlines.length===5 ? '+' : ''}</dd></div>
      </dl>
      <div className="overview-progress">
        <span>{prettyDate(semester.starts_on)}</span>
        <Bar value={progress} />
        <span>{prettyDate(semester.ends_on,{ month: 'short', day: 'numeric', year: 'numeric' })}</span>
        <strong>{semesterDay}</strong>
      </div>
    </section>

    {!workspace.scheduleReady && <ScheduleUnavailable />}
    <div className={workspace.scheduleReady ? 'overview-columns' : undefined}>
      {workspace.scheduleReady && <div className="overview-main">
        <section className="card" aria-labelledby="register-title">
          <div className="section-heading attn-heading"><div><h2 id="register-title">Attendance register</h2>
            <small>{unresolved.length===0 ? 'Every past class has an outcome' : unresolved.length===1 ? '1 class needs an outcome' : unresolved.length+' classes need an outcome'}</small></div>
            <Link href={academicLink('/app/attendance',semester.id,unresolved.length ? { view: 'pending' } : {})} className={'button'+(unresolved.length ? ' primary' : '')}>Open check-in</Link></div>
          {health.length ? <ul className="attn-list">{health.slice(0,6).map(({ course, scope, value, state }) =>
            <li key={course.id+scope.category}>
              <div className="attn-subject"><strong>{course.name}</strong>
                <small>{course.code}{scope.category==='combined' ? '' : ' · '+scope.category}</small></div>
              <div className="attn-meter"><Bar value={value} target={scope.thresholdBps/100} tone={state.tone==='negative' ? 'negative' : 'accent'} />
                <p><span>{scope.facts?.known ? scope.facts.present+' of '+scope.facts.known+' present' : 'Nothing recorded'}{scope.unresolved ? ' · '+scope.unresolved+' unresolved' : ''}</span>
                  <span>{percentage(scope.thresholdBps/100)} target</span></p></div>
              <div className="attn-figure"><strong className={value===null ? 'none' : undefined}>{percentage(value)}</strong>
                <span className={'attn-state '+state.tone}>{state.label}</span></div>
            </li>)}</ul>
            : <Empty title="No published subjects">Publish subjects in semester setup to track their attendance.</Empty>}
          {health.length>6 && <p className="attn-more"><Link href={here('/app/subjects')}>{health.length-6} more in Subjects</Link></p>}
        </section>

        <section className="card" aria-labelledby="today-title">
          <div className="section-heading"><div><h2 id="today-title">Today’s classes</h2>
            <small>{nextClass ? 'Next: '+(codeOf(nextClass.course_id) ?? 'Class')+' at '+classTime(nextClass.starts_at,displayZone) : todaysClasses.length ? 'All done for today' : 'No classes scheduled today'}</small></div>
            <Link href={here('/app/timetable')}>Open timetable</Link></div>
          {todaysClasses.length>0 && <ol className="today-list">{todaysClasses.map(lecture => {
            const subject = subjects.find(item => item.course.id===lecture.course_id);
            const phase = Date.parse(lecture.ends_at)<=nowMs ? 'past' : Date.parse(lecture.starts_at)<=nowMs ? 'live' : 'upcoming';
            return <li key={lecture.id}>
              <span className="today-time">{classTime(lecture.starts_at,displayZone)}<small>{classTime(lecture.ends_at,displayZone)}</small></span>
              <div className="today-class"><strong>{subject?.course.name ?? 'Class'}</strong>
                <small>{[subject?.course.code, lecture.lecture_type, lecture.room].filter(Boolean).join(' · ')}{phase==='live' ? ' · In progress' : ''}</small></div>
              <ClassBadge lecture={lecture} now={now} />
            </li>;
          })}</ol>}
        </section>
      </div>}

      <div className="overview-side">
        {workspace.scheduleReady && <>
          <section className="card" aria-labelledby="deadlines-title">
            <div className="section-heading"><h2 id="deadlines-title">Upcoming deadlines</h2><Link href={here('/app/deadlines')}>View deadlines</Link></div>
            {deadlines.length ? <ul className="rows">{deadlines.map(task => {
              const soon = Date.parse(task.due_at!)-nowMs<3*86400000;
              return <li key={task.id}>
                <div><strong>{task.title}</strong><small>{codeOf(task.course_id)} · {dueTime.format(new Date(task.due_at!))}</small></div>
                <span className={'overview-when'+(soon ? ' soon' : '')}>{relative(task.due_at!, now)}</span></li>;
            })}</ul>
              : <p className="overview-none">No open assignments with a due date</p>}
          </section>
          <section className="card" aria-labelledby="plan-title">
            <div className="section-heading"><h2 id="plan-title">Study plan</h2><Link href={here('/app/planner')}>Plan study time</Link></div>
            {sessions.length ? <ul className="rows">{sessions.map(item => <li key={item.id}>
              <div><strong>{item.title}</strong><small>{codeOf(item.course_id)} · {item.kind}</small></div>
              <span className="overview-when">{dateTime.format(new Date(item.starts_at))}</span></li>)}</ul>
              : <p className="overview-none">No study sessions scheduled</p>}
            {topicProgress!==null && <div className="overview-coverage"><p><span>Syllabus coverage · {topics.length} {topics.length===1 ? 'topic' : 'topics'}</span><strong>{topicProgress}%</strong></p><Bar value={topicProgress} /></div>}
          </section>
        </>}
        <section className="card" aria-labelledby="subjects-title">
          <div className="section-heading"><h2 id="subjects-title">Your subjects</h2><Link href={here('/app/onboarding')}>Edit semester setup</Link></div>
          {subjects.length ? <ul className="overview-subjects">{subjects.map(({ course }) =>
            <li key={course.id}><Link href={here('/app/subjects')+'#subject-'+course.id}><strong>{course.code} — {course.name}</strong><small>{percentage(course.threshold_bps/100)} target</small></Link></li>
          )}</ul> : <p className="overview-none">Add subjects in semester setup</p>}
        </section>
      </div>
    </div>
  </>;
}
