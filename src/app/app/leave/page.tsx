
import Link from 'next/link';
import { date } from '../../../contracts/schemas';
import { simulateScope } from '../../../domain/semester-attendance';
import { getWorkspace } from '../../../server/workspace';
import { academicLink, Badge, Bar, Empty, MissingSemester, PageHeader, ScheduleUnavailable, percentage, prettyDate } from '../ui';

export default async function LeavePage({ searchParams }: {
  searchParams: Promise<{ semester_id?:string; from?:string; through?:string }>;
}) {
  const query = await searchParams;
  const workspace = await getWorkspace(query.semester_id);
  if (!workspace) return null;
  if (!workspace.semester) return <MissingSemester title="Leave planner" semesters={workspace.semesters} />;
  if (!workspace.scheduleReady) return <><PageHeader title="Leave planner" semesters={workspace.semesters} active={workspace.semester.id} /><ScheduleUnavailable /></>;
  const { semester, semesters, today, subjects, lectures, now } = workspace;
  const start = today<semester.starts_on ? semester.starts_on : today;
  const from = date.safeParse(query.from), through = date.safeParse(query.through);
  const valid = from.success && through.success && from.data>=start && through.data>=from.data && through.data<=semester.ends_on;
  const affected = valid ? subjects.flatMap(({ course, scopes })=>scopes.flatMap(scope=>{
    const result = simulateScope(scope,from.data,through.data);
    return result ? [{course,scope,result}] : [];
  })) : [];
  const schedules = lectures.filter(lecture=>lecture.status==='planned' && Date.parse(lecture.starts_at)>Date.parse(now));
  const unclassified = valid ? subjects.flatMap(({course}) => {
    const count = schedules.filter(lecture => !lecture.policy_id && lecture.course_id===course.id &&
      lecture.academic_date>=from.data && lecture.academic_date<=through.data).length;
    return count ? [{course,count}] : [];
  }) : [];
  return <>
    <PageHeader title="Leave planner" description="Estimate the cumulative attendance impact of a date range."
      semesters={semesters} active={semester.id} />
    <section className="card leave-form">
      <h2>Leave dates</h2>
      {start<=semester.ends_on ? <form className="date-form">
        <input type="hidden" name="semester_id" value={semester.id} />
        <label>First date<input name="from" type="date" min={start} max={semester.ends_on} defaultValue={from.success?from.data:start} required /></label>
        <label>Last date<input name="through" type="date" min={start} max={semester.ends_on} defaultValue={through.success?through.data:start} required /></label>
        <button className="primary">Simulate leave</button>
      </form> : <p>This semester has ended. Choose an upcoming semester to simulate leave.</p>}
      <p className="assumptions"><strong>Assumptions.</strong> Both dates are included. The forecast assumes the remaining scheduled classes occur and you attend every class outside the selected dates.</p>
      {(!valid && (query.from || query.through)) && <p role="alert">Choose two dates in chronological order within the remaining semester.</p>}
    </section>
    {valid ? <section className="card">
      <div className="section-heading"><h2>Impact by subject</h2><Badge>{prettyDate(from.data)} – {prettyDate(through.data)}</Badge></div>
      {affected.length || unclassified.length ? <ul className="rows simulation-results">{affected.map(({course,scope,result})=>
        <li key={course.id+scope.category}>
          <div><strong>{course.code} — {course.name}</strong>
            <small>{scope.category==='combined'?'Combined':scope.category} · {result.lectures} {result.lectures===1?'class':'classes'}
              {scope.unit ? ' · '+result.absent+' '+scope.unit+(result.absent===1?'':'s')+' missed' : ''}</small></div>
          <div><small>With leave added</small><strong>{percentage(result.afterLeave)}</strong><Bar value={result.afterLeave} target={scope.thresholdBps/100} tone={result.reachesTarget===null?'warning':result.reachesTarget?'positive':'negative'} /></div>
          <div><small>Best possible at semester end</small><strong>{percentage(result.bestCase)}</strong></div>
          <Badge tone={result.reachesTarget===null?'warning':result.reachesTarget?'positive':'negative'}>
            {result.reachesTarget===null?'Insufficient records':result.reachesTarget?'Target reachable':'Below target'}
          </Badge>
        </li>)}{unclassified.map(({course,count})=><li key={course.id+'unclassified'}>
          <div><strong>{course.code} — {course.name}</strong><small>{count} {count===1?'class':'classes'} without policy evidence</small></div>
          <Badge tone="warning">Impact unavailable</Badge></li>)}</ul> : <Empty title="No future classes in these dates" art="calendar">Choose another range to check scheduled classes.</Empty>}
    </section> : !schedules.length && start<=semester.ends_on && <section className="card"><Empty title="No upcoming classes" art="calendar"
      action={<Link href={academicLink('/app/timetable',semester.id)}>Open timetable</Link>}>Add dated classes before estimating leave.</Empty></section>}
  </>;
}
