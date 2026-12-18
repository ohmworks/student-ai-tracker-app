
import Link from 'next/link';
import { getWorkspace } from '../../../server/workspace';
import type { ScopeSummary } from '../../../domain/semester-attendance';
import { academicLink, Badge, Bar, Empty, MissingSemester, PageHeader, percentage, prettyDate, Ring, ScheduleUnavailable } from '../ui';

function Metrics({ scope }: { scope:ScopeSummary }) {
  const { facts, unit } = scope;
  const eligible = !scope.incomplete && facts?.eligible;
  const tone = scope.incomplete?'warning':eligible?'positive':facts?.known?'negative':'neutral';
  return <section className="scope">
    <div className="section-heading">
      <h3>{scope.category==='combined'?'Attendance':scope.category==='theory'?'Theory attendance':'Practical attendance'}</h3>
      <Badge tone={tone}>
        {scope.incomplete?'Provisional':eligible?'At target':facts?.known?'Below target':'No recorded attendance'}
      </Badge>
    </div>
    <div className="scope-visual"><Ring value={facts?.percentage ?? null} target={scope.thresholdBps/100} tone={tone} size={72} />
      <div className="scope-bar"><Bar value={facts?.percentage ?? null} target={scope.thresholdBps/100} tone={tone} />
        <small>Marker shows the {percentage(scope.thresholdBps/100)} target</small></div></div>
    <div className="metric-grid"><div><span>Current</span><strong>{percentage(facts?.percentage ?? null)}</strong></div>
      <div><span>Target</span><strong>{percentage(scope.thresholdBps/100)}</strong></div>
      <div><span>Recovery</span><strong>{scope.recovery===null?(scope.unreachable && scope.thresholdBps===10000?'Impossible':'—'):scope.recovery}</strong></div>
      <div><span>Absence allowance</span><strong>{scope.allowance ?? '—'}</strong></div>
      <div><span>Scheduled classes left</span><strong>{scope.remainingLectures}</strong></div>
    </div>
    <p className="scope-note">{facts && unit ? facts.conducted>0 ? <>{facts.present} present of {facts.known} recorded {unit}{facts.known===1?'':'s'} · {facts.conducted} conducted · {facts.unknown} held without attendance</> : 'Record attendance to estimate recovery and absence allowance.' : 'Attendance policy evidence is incomplete.'}
      {scope.cutoff && <> · Opening balance through {prettyDate(scope.cutoff,{ month:'short',day:'numeric',year:'numeric' })}</>}
      {scope.unresolved>0 && <> · {scope.unresolved} unresolved {scope.unresolved===1?'class':'classes'}</>}
      {scope.legacyCount>0 && <> · {scope.legacyCount} historical {scope.legacyCount===1?'class lacks':'classes lack'} policy evidence</>}
    </p>
    {scope.unreachable && <p className="scope-note">The remaining timetable is too short to reach the target.</p>}
    {unit && !!facts?.known && <p className="scope-note">Recovery gives consecutive present {unit}s needed.{scope.remainingUnits>0 && <> Allowance assumes all {scope.remainingUnits} scheduled {unit}{scope.remainingUnits===1?'':'s'} occur.</>}</p>}
  </section>;
}

export default async function SubjectsPage({ searchParams }: { searchParams: Promise<{ semester_id?:string }> }) {
  const workspace = await getWorkspace((await searchParams).semester_id);
  if (!workspace) return null;
  if (!workspace.semester) return <MissingSemester title="Subjects" semesters={workspace.semesters} />;
  const { semester, semesters, subjects } = workspace;
  return <>
    <PageHeader title="Subjects" description="Attendance progress, targets and recovery by subject."
      semesters={semesters} active={semester.id}
      action={<Link className="button secondary" href={academicLink('/app/onboarding',semester.id)}>Edit semester setup</Link>} />
    {!workspace.scheduleReady && <ScheduleUnavailable />}
    {!subjects.length && <section className="card"><Empty title="No subjects published" art="chart">Add your subjects in semester setup.</Empty></section>}
    <div className="subject-stack">{subjects.map(({course,scopes})=><article className="card subject-card" id={'subject-'+course.id} key={course.id}>
      <div className="section-heading"><div><p className="eyebrow">{course.code}</p><h2>{course.name}</h2>
        {course.instructor && <p>{course.instructor}</p>}</div><Badge>{course.delivery_type}</Badge></div>
      {scopes.map(scope=><Metrics scope={scope} key={scope.category} />)}
    </article>)}</div>
  </>;
}
