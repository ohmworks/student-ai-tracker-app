
import { getWorkspaceIndex } from '../../../server/workspace';
import { PageHeader } from '../ui';
import Wizard from './wizard';

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ semester_id?:string; step?:string }> }) {
  const [index, query] = await Promise.all([getWorkspaceIndex(),searchParams]);
  return <><PageHeader title="Set up your semester" description="Publish your teaching dates, subjects and attendance rules."
    semesters={index?.semesters} active={index?.semesters.find(item=>item.id===query.semester_id)?.id} />
    <Wizard key={(query.semester_id ?? 'new')+(query.step ?? '')} initialStep={query.step==='calendar'?2:1} /></>;
}
