
import { summarizeAttendanceScope, type AttendanceCategory, type AttendancePolicy, type OpeningBalance,
  type PolicyOccurrence } from './attendance.ts';

export type CountedClass = PolicyOccurrence & { startsAt: string };
type ScopeInput = {
  category: AttendanceCategory; policies: readonly AttendancePolicy[]; opening: OpeningBalance | null;
  classes: readonly CountedClass[]; legacyCount: number; thresholdBps: number; now: string; today: string;
};
export function calculateScope(input: ScopeInput) {
  const { category, policies, opening, classes, legacyCount, thresholdBps, now, today } = input;
  const scheduled = classes.filter(lecture => lecture.category===category && lecture.status==='planned' &&
    Date.parse(lecture.startsAt)>Date.parse(now));
  const scoped = classes.filter(lecture => lecture.category===category && (!opening || lecture.academicDate>opening.cutoff));
  const future = scoped.filter(lecture => lecture.status==='planned' && Date.parse(lecture.startsAt)>Date.parse(now));
  const unresolved = scoped.filter(lecture =>
    ((lecture.status==='planned' || lecture.status==='unknown') && Date.parse(lecture.startsAt)<=Date.parse(now)) ||
    (lecture.status==='held' && (!lecture.attendance || lecture.attendance==='unknown'))).length;
  const byId = new Map(policies.map(policy => [policy.id, policy]));
  const units = new Set([...scoped.filter(item => item.status==='held').map(item => byId.get(item.policyId)?.unit),
    ...future.map(item => byId.get(item.policyId)?.unit), ...(opening ? [byId.get(opening.policyId)?.unit] : [])]);
  if (!units.size && policies.length) units.add(policies.at(-1)?.unit);
  const activePolicies = new Set([
    ...scoped.filter(item => item.status==='held').map(item => item.policyId),
    ...future.map(item => item.policyId), ...(opening ? [opening.policyId] : []),
  ]);
  const evidenceIncomplete = units.size>1 || units.has(undefined) || !policies.length ||
    [...activePolicies].some(id => byId.get(id)?.separate !== (category!=='combined'));
  const countedOpening = opening && opening.cutoff<=today ? opening : null;
  const facts = evidenceIncomplete ? null : summarizeAttendanceScope(category, policies, countedOpening, scoped, thresholdBps);
  const incomplete = evidenceIncomplete || unresolved>0 || legacyCount>0 || (!!opening && opening.cutoff>today);
  const futureUnits = scheduled.map(lecture => ({
    date: lecture.academicDate, units: opening && lecture.academicDate<=opening.cutoff ? 0 :
      byId.get(lecture.policyId)?.unit==='period' ? lecture.periods : 1,
  }));
  const remainingUnits = futureUnits.reduce((sum, item) => sum+item.units, 0);
  const missingHistory = !facts?.known;
  const canProject = !incomplete && !missingHistory;
  const deficit = facts ? thresholdBps*facts.known-10000*facts.present : 0;
  const recovery = !canProject ? null : deficit<=0 ? 0 :
    thresholdBps===10000 ? null : Math.ceil(deficit/(10000-thresholdBps));
  const needed = canProject && facts
    ? Math.max(0, Math.ceil((thresholdBps*(facts.known+remainingUnits)-10000*facts.present)/10000)) : null;
  const unreachable = needed!==null && needed>remainingUnits;
  return {
    category, thresholdBps, facts, incomplete, evidenceIncomplete, legacyCount, cutoff: opening?.cutoff,
    unresolved, futureUnits, remainingUnits, remainingLectures: scheduled.length, recovery, needed, unreachable,
    unit: units.size===1 ? [...units][0] ?? null : null,
    allowance: needed===null || unreachable ? null : remainingUnits-needed,
  };
}

export type ScopeSummary = ReturnType<typeof calculateScope>;

export function simulateScope(scope: ScopeSummary, from: string, through: string) {
  const selected = scope.futureUnits.filter(item => item.date>=from && item.date<=through);
  if (!selected.length) return null;
  const absent = selected.reduce((sum, item) => sum+item.units, 0);
  const { facts, thresholdBps, remainingUnits } = scope;
  if (!facts?.known || scope.incomplete) {
    return { lectures: selected.length, absent, afterLeave: null, bestCase: null, reachesTarget: null };
  }
  const bestPresent = facts.present+remainingUnits-absent;
  const finalTotal = facts.known+remainingUnits;
  return {
    lectures: selected.length, absent,
    afterLeave: facts.present*100/(facts.known+absent),
    bestCase: bestPresent*100/finalTotal,
    reachesTarget: bestPresent*10000>=thresholdBps*finalTotal,
  };
}
