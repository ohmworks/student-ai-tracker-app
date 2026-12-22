
import Link from 'next/link';
import { getWorkspace } from '../../../server/workspace';
import type { ScopeSummary } from '../../../domain/semester-attendance';
import { academicLink, Badge, Bar, Empty, MissingSemester, PageHeader, percentage, prettyDate, ScheduleUnavailable } from '../ui';

const delivery: Record<string,string> = { theory:'Theory', practical:'Practical', combined:'Theory and practical' };

function Metrics({ scope, semesterId }: { scope:ScopeSummary; semesterId:string }) {
  const { facts, unit } = scope;
  const recorded = !!facts?.known;
  const eligible = !scope.incomplete && facts?.eligible;
  const tone = scope.incomplete?'warning':eligible?'positive':recorded?'negative':'neutral';
  const counted = (value: number) => unit ? <>{value} <span>{unit}{value===1?'':'s'}</span></> : value;
  return <section className="scope">
    <div className="section-heading">
      <h3>{scope.category==='combined'?'Attendance':scope.category==='theory'?'Theory attendance':'Practical attendance'}</h3>
      <Badge tone={tone}>
        {scope.incomplete?'Provisional':eligible?'At target':recorded?'Below target':'No recorded attendance'}
      </Badge>
    </div>
    {recorded && <div className="scope-reading">
      <strong className="scope-figure">{percentage(facts.percentage)}</strong>
      <div className="scope-meter"><Bar value={facts.percentage} target={scope.thresholdBps/100} tone={tone} />
        <p><span>{facts.present} present of {facts.known} recorded{unit ? ' '+unit+(facts.known===1?'':'s') : ''}</span><span>{percentage(scope.thresholdBps/100)} target</span></p></div>
    </div>}
    <dl className="scope-list">
      {!recorded && <div><dt>Target</dt><dd>{percentage(scope.thresholdBps/100)}</dd></div>}
      {recorded && !scope.incomplete && <>
        <div><dt>Recovery</dt><dd>{scope.recovery===null?(scope.unreachable && scope.thresholdBps===10000?'Impossible':'—'):counted(scope.recovery)}</dd></div>
        <div><dt>Absence allowance</dt><dd>{scope.allowance===null?'—':counted(scope.allowance)}</dd></div>
      </>}
      <div><dt>Scheduled classes left</dt><dd>{scope.remainingLectures}</dd></div>
      {!!facts?.conducted && <div><dt>Conducted</dt><dd>{counted(facts.conducted)}</dd></div>}
      {!!facts?.unknown && <div><dt>Held without attendance</dt><dd>{counted(facts.unknown)}</dd></div>}
      {scope.cutoff && <div><dt>Opening balance through</dt><dd>{prettyDate(scope.cutoff,{ month:'short',day:'numeric',year:'numeric' })}</dd></div>}
      {scope.unresolved>0 && <div><dt>Unresolved classes</dt><dd><Link href={academicLink('/app/attendance',semesterId,{view:'pending'})} aria-label={scope.unresolved+' unresolved, review in attendance'}>{scope.unresolved}</Link></dd></div>}
      {scope.legacyCount>0 && <div><dt>Classes without attendance rules</dt><dd>{scope.legacyCount}</dd></div>}
    </dl>
    {scope.evidenceIncomplete ? <p className="hint">The attendance rules for these classes are incomplete, so totals cannot be worked out yet.</p>
      : !recorded ? <p className="hint">Record attendance to estimate recovery and absence allowance.</p>
      : scope.incomplete ? <p className="hint">Recovery and absence allowance appear once {scope.unresolved>0 ? 'every past class has an outcome' : 'the records are complete'}.</p>
      : <p className="hint">{unit && <>Recovery is the number of consecutive present {unit}s needed.{scope.remainingUnits>0 && <> Allowance assumes all {scope.remainingUnits} scheduled {unit}{scope.remainingUnits===1?'':'s'} occur.</>}</>}</p>}
    {scope.unreachable && <p className="scope-warning">The remaining timetable is too short to reach the target.</p>}
  </section>;
}

export default async function SubjectsPage({ searchParams }: { searchParams: Promise<{ semester_id?:string }> }) {
  const workspace = await getWorkspace((await searchParams).semester_id);
  if (!workspace) return null;
  if (!workspace.semester) return <MissingSemester title="Subjects" semesters={workspace.semesters} />;
  const { semester, semesters, subjects } = workspace;
  return <>
    <PageHeader title="Subjects" description="Attendance progress, targets and recovery by subject"
      semesters={semesters} active={semester.id}
      action={<Link className="button secondary" href={academicLink('/app/onboarding',semester.id)}>Edit semester setup</Link>} />
    {!workspace.scheduleReady && <ScheduleUnavailable />}
    {!subjects.length && <section className="card"><Empty title="No subjects published">Add your subjects in semester setup.</Empty></section>}
    {subjects.map(({course,scopes})=><article className="card subject" id={'subject-'+course.id} key={course.id}>
      <header><p className="eyebrow">{course.code}</p><h2>{course.name}</h2>
        <p>{delivery[course.delivery_type] ?? course.delivery_type}{course.instructor ? ' · '+course.instructor : ''}</p></header>
      <div>{scopes.map(scope=><Metrics scope={scope} semesterId={semester.id} key={scope.category} />)}</div>
    </article>)}
  </>;
}
