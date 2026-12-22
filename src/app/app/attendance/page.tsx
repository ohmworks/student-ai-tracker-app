
import Link from 'next/link';
import { date } from '../../../contracts/schemas';
import { getWorkspace } from '../../../server/workspace';
import { academicLink, Empty, MissingSemester, PageHeader, ScheduleUnavailable, prettyDate } from '../ui';
import { CheckIn } from './check-in';

export default async function AttendancePage({ searchParams }: {
  searchParams: Promise<{ semester_id?: string; date?: string; view?: string }>;
}) {
  const query = await searchParams;
  const workspace = await getWorkspace(query.semester_id);
  if (!workspace) return null;
  if (!workspace.semester) return <MissingSemester title="Attendance" semesters={workspace.semesters} />;
  if (!workspace.scheduleReady) return <><PageHeader title="Attendance" semesters={workspace.semesters} active={workspace.semester.id} /><ScheduleUnavailable /></>;
  const { semester, semesters, lectures, today, now, zone, courses, subjects } = workspace;
  const fallback = today<semester.starts_on ? semester.starts_on : today>semester.ends_on ? semester.ends_on : today;
  const parsed = date.safeParse(query.date);
  const chosen = parsed.success && parsed.data>=semester.starts_on && parsed.data<=semester.ends_on ? parsed.data : fallback;
  const pending = query.view==='pending';
  const entries = pending ? lectures.filter(lecture => {
    const scopes = subjects.find(item=>item.course.id===lecture.course_id)?.scopes;
    const covered = scopes?.some(scope=>scope.category===lecture.attendance_category && scope.cutoff && lecture.academic_date<=scope.cutoff);
    return !covered && Date.parse(lecture.starts_at)<=Date.parse(now) && (lecture.status==='planned' || lecture.status==='unknown' ||
      (lecture.status==='held' && (!lecture.attendance || lecture.attendance==='unknown')));
  }) : lectures.filter(lecture=>lecture.academic_date===chosen);
  const pageNumber = Math.max(1,Math.min(Math.ceil(entries.length/50)||1,Number.parseInt(query.date?.startsWith('page-')?query.date.slice(5):'1',10)||1));
  const shown = pending ? entries.slice((pageNumber-1)*50,pageNumber*50) : entries;

  return <>
    <PageHeader title="Attendance" description={'Confirm which classes were held and record your outcome, in '+zone+' time'}
      semesters={semesters} active={semester.id}
      action={<Link className="button secondary" href={academicLink('/app/subjects',semester.id)}>Attendance by subject</Link>} />
    <div className="schedule-bar">
      <nav className="segmented" aria-label="Attendance view">
        <Link href={academicLink('/app/attendance',semester.id,{date:chosen})} aria-current={!pending?'page':undefined}>Daily check-in</Link>
        <Link href={academicLink('/app/attendance',semester.id,{view:'pending'})} aria-current={pending?'page':undefined}>Unresolved</Link>
      </nav>
      {!pending && <form className="date-form">
        <input type="hidden" name="semester_id" value={semester.id} />
        <label>Check-in date<input type="date" name="date" key={chosen} defaultValue={chosen} min={semester.starts_on} max={semester.ends_on} required /></label>
        <button>Go</button>
      </form>}
    </div>
    <section className="card">
      <div className="section-heading">
        <h2>{pending?'Unresolved classes':prettyDate(chosen,{ weekday:'long',month:'long',day:'numeric' })}</h2>
        {!!entries.length && <span className="hint">{entries.length} {entries.length===1?'class':'classes'}</span>}
      </div>
      {shown.length ? <CheckIn key={semester.id+(pending?'pending'+pageNumber:chosen)} semesterId={semester.id}
        now={now} dated={pending} lectures={shown} courses={courses} /> : <Empty title={pending?'No unresolved classes':'No classes for this date'}
        action={!pending ? <Link href={academicLink('/app/timetable',semester.id,{date:chosen,view:'agenda'})}>Open the dated agenda</Link> : undefined}>
        {pending ? 'Scheduled classes that start without an outcome will appear here.' : 'Scheduled and extra classes from your timetable will appear here.'}
      </Empty>}
      {pending && entries.length>50 && <nav aria-label="Unresolved pages" className="pager check-pages">
        {pageNumber>1 && <Link className="button plain" href={academicLink('/app/attendance',semester.id,{view:'pending',date:'page-'+(pageNumber-1)})}>Previous page</Link>}
        <span>Page {pageNumber} of {Math.ceil(entries.length/50)}</span>
        {pageNumber*50<entries.length && <Link className="button plain" href={academicLink('/app/attendance',semester.id,{view:'pending',date:'page-'+(pageNumber+1)})}>Next page</Link>}
      </nav>}
    </section>
  </>;
}
