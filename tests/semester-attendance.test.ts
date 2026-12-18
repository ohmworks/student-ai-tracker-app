
import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateScope, simulateScope, type CountedClass } from '../src/domain/semester-attendance.ts';

const today = '2026-11-16', later = '2026-11-17', cutoff = '2026-11-14';
const policy = { id:'period',unit:'period',excused:'exclude',separate:true } as const;
const lecture = (id:string, date:string, overrides:Partial<CountedClass>={}):CountedClass => ({
  id, policyId:policy.id, academicDate:date, startsAt:date+'T04:00:00Z',category:'theory',status:'planned',periods:2,...overrides,
});
const calculate = (classes:CountedClass[], options:Partial<Parameters<typeof calculateScope>[0]>={}) => calculateScope({
  category:'theory',policies:[policy],opening:{policyId:policy.id,cutoff,conducted:10,attended:7,excused:0},
  classes,legacyCount:0,thresholdBps:7500,now:today+'T10:00:00Z',today,...options,
});

test('inclusive cutoff, subject grouping, weighted forecasts and cumulative leave',()=>{
  const scope = calculate([
    lecture('covered',cutoff,{status:'held',attendance:'absent'}),
    lecture('today',today,{status:'held',attendance:'present'}),
    lecture('lab',today,{category:'practical',status:'held',attendance:'absent'}),
    lecture('future1',later),lecture('future2','2026-11-18'),lecture('future3','2026-11-21'),
    lecture('cancelled',later,{status:'cancelled'}),lecture('moved',later,{status:'rescheduled'}),
  ]);
  assert.equal(scope.facts?.known,12);
  assert.equal(scope.facts?.percentage,75);
  assert.equal(scope.facts?.eligible,true);
  assert.equal(scope.remainingUnits,6);
  assert.equal(scope.remainingLectures,3);
  assert.equal(scope.allowance,1);
  assert.equal(scope.recovery,0);
  const leave = simulateScope(scope,later,'2026-11-18');
  assert.equal(leave?.absent,4);
  assert.equal(leave?.afterLeave,56.25);
  assert.equal(leave?.reachesTarget,false);
  assert.equal(simulateScope(scope,'2026-11-20','2026-11-20'),null);
});
test('scheduled and confirmed unknown records block forecasts without becoming absences',()=>{
  const scope = calculate([lecture('pending',today),lecture('held',today,{status:'held'}),lecture('future',later)]);
  assert.equal(scope.unresolved,2);
  assert.equal(scope.incomplete,true);
  assert.equal(scope.facts?.absent,3);
  assert.equal(scope.facts?.unknown,2);
  assert.equal(scope.allowance,null);
  assert.equal(simulateScope(scope,later,later)?.reachesTarget,null);
});
test('a 100% target is unreachable after an absence and a session policy counts a lab once',()=>{
  const scope = calculate([lecture('held',today,{status:'held',attendance:'absent'}),lecture('future',later)],{
    opening:null,thresholdBps:10000,policies:[{...policy,unit:'session'}],
  });
  assert.equal(scope.remainingUnits,1);
  assert.equal(scope.recovery,null);
  assert.equal(scope.unreachable,true);
  assert.equal(scope.allowance,null);
});
