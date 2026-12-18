export type LectureStatus = 'planned' | 'held' | 'cancelled' | 'rescheduled' | 'unknown';
export type AttendanceStatus = 'present' | 'absent' | 'unknown';
export type Session = { id: string; status: LectureStatus; attendance?: AttendanceStatus; units?: number };

/** Exact counts are authoritative; percentages are display values only. */
export function summarizeAttendance(sessions: readonly Session[]) {
  const seen = new Set<string>();
  let held = 0, present = 0, absent = 0;
  for (const session of sessions) {
    if (seen.has(session.id)) throw new Error('DUPLICATE_LECTURE');
    seen.add(session.id);
    if (session.status !== 'held') {
      if (session.attendance && session.attendance !== 'unknown') throw new Error('ATTENDANCE_REQUIRES_HELD');
      continue;
    }
    const units = session.units ?? 1;
    if (!Number.isSafeInteger(units) || units < 1 || units > 1000000) throw new Error('INVALID_UNITS');
    held += units;
    if (session.attendance === 'present') present += units;
    if (session.attendance === 'absent') absent += units;
  }
  const known = present + absent;
  return {
    held, present, absent, unknown: held - known, known,
    percentage: known ? present * 100 / known : null,
    coverage: held ? known * 100 / held : null,
    lowerBound: held ? present * 100 / held : null,
    upperBound: held ? (held - absent) * 100 / held : null,
    provisional: held !== known,
  };
}

/** Threshold is integer basis points: 7500 = 75%. No rounding in eligibility. */
export function projectAttendance(sessions: readonly Session[], thresholdBps: number, futureHeld: number) {
  if (!Number.isInteger(thresholdBps) || thresholdBps < 1 || thresholdBps > 10000) throw new Error('INVALID_THRESHOLD');
  if (!Number.isSafeInteger(futureHeld) || futureHeld < 0 || futureHeld > 100000) throw new Error('INVALID_FUTURE_COUNT');
  const facts = summarizeAttendance(sessions);
  const assumptions = { futureHeld, allFutureSessionsOccur: true, unknownHistoricalAttendance: 'unresolved' as const };
  if (facts.unknown || !facts.known) return { facts, assumptions, status: 'insufficient_information' as const, requiredPresent: null, mayMiss: null, consecutiveToReach: null };
  const requiredPresent = Math.max(0, Math.ceil((thresholdBps * (facts.known + futureHeld) - 10000 * facts.present) / 10000));
  const deficit = thresholdBps * facts.known - 10000 * facts.present;
  const consecutiveToReach = deficit <= 0 ? 0 : thresholdBps === 10000 ? null : Math.ceil(deficit / (10000 - thresholdBps));
  return { facts, assumptions, status: requiredPresent > futureHeld ? 'unreachable_in_horizon' as const : 'projected' as const,
    requiredPresent, mayMiss: requiredPresent > futureHeld ? null : futureHeld - requiredPresent, consecutiveToReach };
}


export type AttendancePolicy = { id: string; unit: 'session'|'period'; excused: 'exclude'|'absence'; separate: boolean };
export type AttendanceCategory = 'combined'|'theory'|'practical';
export type OpeningBalance = { policyId: string; cutoff: string; conducted: number; attended: number; excused: number };
export type PolicyOccurrence = { id: string; policyId: string; academicDate: string; category: AttendanceCategory;
  status: LectureStatus; attendance?: AttendanceStatus|'excused'; periods: number };
/** Canonical policy-aware adapter. Legacy projections retain their existing contract.
 * Call once per independently counted scope. Cutoff dates are inclusive local dates.
 * Each event retains its immutable policy snapshot; mixed units require reconciliation.
 */
export function summarizeAttendanceScope(category: AttendanceCategory, policies: readonly AttendancePolicy[], opening: OpeningBalance|null,
  occurrences: readonly PolicyOccurrence[], thresholdBps: number) {
  if(!Number.isInteger(thresholdBps) || thresholdBps<1 || thresholdBps>10000) throw new Error('INVALID_THRESHOLD');
  const byId=new Map(policies.map(p=>[p.id,p]));
  if(byId.size!==policies.length) throw new Error('DUPLICATE_POLICY');
  const units=new Set<string>();
  const getPolicy=(id:string)=>{const p=byId.get(id);if(!p)throw new Error('MISSING_POLICY');
    if(p.separate === (category==='combined')) throw new Error('POLICY_SCOPE_MISMATCH');
    units.add(p.unit);if(units.size>1)throw new Error('INCOMPATIBLE_POLICY_UNITS');return p;};
  const validDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  const sessions:Session[]=[]; let conducted=0,excused=0,excluded=0;
  function append(id:string,n:number,status:AttendanceStatus|'excused'|undefined,p:AttendancePolicy){
    if(!n)return;conducted+=n;
    if(status==='excused'){excused+=n;if(p.excused==='exclude'){excluded+=n;return;}status='absent';}
    sessions.push({id,status:'held',attendance:status,units:n});
  }
  if(opening){
    if(!validDate(opening.cutoff))throw new Error('INVALID_CUTOFF');
    if([opening.conducted,opening.attended,opening.excused].some(n=>!Number.isSafeInteger(n)||n<0||n>1000000) || opening.attended+opening.excused>opening.conducted)throw new Error('INVALID_OPENING');
    const p=getPolicy(opening.policyId);
    append('opening-present',opening.attended,'present',p);
    append('opening-absent',opening.conducted-opening.attended-opening.excused,'absent',p);
    append('opening-excused',opening.excused,'excused',p);
  }
  const seen=new Set<string>();
  for(const e of occurrences){
    if(seen.has(e.id))throw new Error('DUPLICATE_LECTURE');seen.add(e.id);
    if(!validDate(e.academicDate))throw new Error('INVALID_ACADEMIC_DATE');
    if(e.category!==category)continue;
    // Covered events remain auditable but are never added to the balance again.
    if(opening && e.academicDate<=opening.cutoff)continue;
    if(e.status!=='held'){
      if(e.attendance && e.attendance!=='unknown')throw new Error('ATTENDANCE_REQUIRES_HELD');continue;
    }
    if(!Number.isInteger(e.periods)||e.periods<1||e.periods>24)throw new Error('INVALID_PERIODS');
    const p=getPolicy(e.policyId);append('event:'+e.id,p.unit==='period'?e.periods:1,e.attendance,p);
  }
  const facts=summarizeAttendance(sessions);
  return { ...facts, conducted, excused, excluded, countableUnits:facts.held,
    eligible: facts.unknown || !facts.known ? null : facts.present*10000>=thresholdBps*facts.known };
}
