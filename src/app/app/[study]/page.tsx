import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Classroom, DocumentRecord, Inbox, TutorTurn, Work } from '../../../contracts/study';
import { uuid } from '../../../contracts/schemas';
import { aiConfigured, classroomConfigured, missingStudySchema, pushPublicKey, studyDb, workerConfigured } from '../../../server/block-b';
import { aiSettings } from '../../../server/ai-settings';
import { getWorkspaceIndex, localDate } from '../../../server/workspace';
import { academicLink, Empty, MissingSemester, PageHeader } from '../ui';
import { Tasks } from './tasks';
import { Planner } from './planner';
import { Documents, TimetableImport } from './documents';
import { Tutor } from './tutor';
import { ClassroomAutoSync, ClassroomPanel, InboxPanel } from './integrations';

const titles = { deadlines:'Deadlines', planner:'Study planner', tutor:'AI tutor', 'timetable-import':'Import timetable',
  classroom:'Google Classroom', inbox:'Notifications' };
const providerNames = { gemini:'Gemini', groq:'Groq', openrouter:'OpenRouter', ollama:'Ollama', anthropic:'Claude' } as const;
/** Which provider answers, for display only. Never includes keys or URLs. */
function tutorProvider() {
  const ai = aiSettings();
  return ai ? { name:providerNames[ai.provider] ?? ai.provider, model:ai.model } : null;
}
const descriptions = { deadlines:'Assignments, projects, practical submissions and exams', planner:'Plan study time around your classes and deadlines',
  tutor:'Ask about a subject and get answers drawn from your own notes', 'timetable-import':'Check the extracted classes before adding them to your timetable',
  classroom:'Connect selected courses and import coursework', inbox:'Attendance, deadline and study reminders' };

export default async function StudyPage({ params, searchParams }: {
  params: Promise<{ study:string }>; searchParams: Promise<{ semester_id?:string; course?:string; result?:string }>;
}) {
  const name = (await params).study as keyof typeof titles;
  if (!Object.hasOwn(titles,name)) notFound();
  const index = await getWorkspaceIndex();
  if (!index) return null;
  const { semesters, student, profile } = index;
  const query = await searchParams;
  const semester = semesters.find(item => item.id === (query.semester_id ?? profile?.active_semester_id ?? semesters[0]?.id));
  const zone = profile?.timezone ?? 'Asia/Kolkata';
  const today = localDate(new Date().toISOString(),zone);
  if (!semester && name !== 'inbox' && name !== 'classroom') return <MissingSemester title={titles[name]} semesters={semesters} />;
  const db = studyDb(student);
  const header = <PageHeader title={titles[name]} description={descriptions[name]} semesters={name==='inbox'?[]:semesters} active={semester?.id} />;
  const unavailable = <>{header}<section className="card callout warning" role="status">This page needs the latest database update. Apply the migrations, then reload.</section></>;
  if (name === 'inbox') {
    const { data, error } = await db.rpc('block_b_inbox_view');
    if (missingStudySchema(error?.code)) return unavailable;
    if (error || !data) throw error ?? new Error('Inbox unavailable');
    return <>{header}<InboxPanel data={data as Inbox} zone={zone} configured={workerConfigured()} publicKey={pushPublicKey()}
      attendanceEnabled={profile?.reminders_enabled ?? false} /></>;
  }
  const subjects = semester ? await student.db.from('courses').select('id,code,name,delivery_type')
    .eq('owner_id',student.userId).eq('semester_id',semester.id).is('archived_at',null).order('name') : { data:[],error:null };
  if (subjects.error) throw subjects.error;
  const courses = subjects.data ?? [];
  if (name === 'classroom') {
    const { data,error } = await db.rpc('block_b_classroom_view');
    if (missingStudySchema(error?.code)) return unavailable;
    if (error) throw error;
    return <>{header}<ClassroomPanel configured={classroomConfigured()} connection={data as Classroom | null}
      result={query.result} courses={courses} /></>;
  }
  if (!semester?.onboarding_completed_at || !courses.length) return <>{header}<section className="card">
    <Empty title="No published subjects yet" action={<Link className="button primary" href={academicLink('/app/onboarding',semester!.id)}>Open semester setup</Link>}>Publish subjects before using this feature.</Empty>
  </section></>;
  const course = uuid.safeParse(query.course).success ? courses.find(item => item.id === query.course) : courses[0];
  const view = (view_name: string, selected_course?: string) => db.rpc('block_b_workspace',
    { semester:semester.id,view_name,...(selected_course?{selected_course}:{}) });
  const primary = await view(name === 'tutor' ? 'tutor' : name === 'timetable-import' ? 'documents' : 'work',course && name === 'tutor' ? course.id : undefined);
  if (missingStudySchema(primary.error?.code)) return unavailable;
  if (primary.error) throw primary.error;
  const pageProps = { semester:semester.id, courses, zone };
  if (name === 'deadlines') return <>{header}{classroomConfigured() && <ClassroomAutoSync />}<Tasks {...pageProps} tasks={(primary.data as Work).tasks} /></>;
  if (name === 'planner') return <>{header}<Planner {...pageProps} work={primary.data as Work} today={today} /></>;
  if (name === 'timetable-import') {
    const academicToday = localDate(new Date().toISOString(),semester.timezone ?? zone);
    const effective = academicToday < semester.starts_on ? semester.starts_on : academicToday;
    return <>{header}<TimetableImport {...pageProps} documents={(primary.data as {documents:DocumentRecord[]}).documents}
      enabled={workerConfigured()} first={effective} last={semester.ends_on} batch={semester.lab_batch} /></>;
  }
  const docs = course ? await view('documents',course.id) : null;
  if (docs?.error) throw docs.error;
  return <>{header}<nav className="study-subjects" aria-label="Tutor subjects">{courses.map(item => <Link key={item.id}
    href={academicLink('/app/tutor',semester.id,{course:item.id})} aria-current={item.id===course?.id?'page':undefined}>
    <span>{item.code}</span> · {item.name}</Link>)}</nav>
    {course && <div className="study-split" key={course.id}>
      <Tutor semester={semester.id} course={course.id} enabled={aiConfigured() && workerConfigured()} uploads={workerConfigured()}
        provider={tutorProvider()} turns={(primary.data as {turns:TutorTurn[]}).turns} />
      <Documents title="Subject notes" semester={semester.id} course={course.id} kind="notes" enabled={workerConfigured()}
        documents={(docs?.data as {documents:DocumentRecord[]}).documents} />
    </div>}
  </>;
}
