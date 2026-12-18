import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAttendance, projectAttendance, type Session } from '../src/domain/attendance.ts';
const history: Session[] = [1,2,3,4].map(id => ({ id: String(id), status: 'held', attendance: id === 4 ? 'absent' : 'present' }));
test('planned, cancelled, unknown and replaced lectures do not count as held', () => {
  assert.equal(summarizeAttendance([...history, {id:'5',status:'planned'}, {id:'6',status:'cancelled'}, {id:'7',status:'unknown'}, {id:'8',status:'rescheduled'}]).held,4);
});
test('unknown attendance is not absence and coverage is explicit', () => {
  assert.deepEqual(summarizeAttendance([...history,{id:'5',status:'held'}]), { held:5,present:3,absent:1,unknown:1,known:4,percentage:75,coverage:80,lowerBound:60,upperBound:80,provisional:true });
});
test('empty history has no invented percentage', () => assert.equal(summarizeAttendance([]).percentage,null));
test('duplicate lectures and attendance on unheld sessions rejected', () => {
  assert.throws(() => summarizeAttendance([...history,history[0]]),/DUPLICATE/);
  assert.throws(() => summarizeAttendance([{id:'x',status:'planned',attendance:'absent'}]),/REQUIRES_HELD/);
});
test('75 percent horizon and recovery calculations use exact counts', () => {
  const p=projectAttendance(history,7500,4); assert.equal(p.requiredPresent,3); assert.equal(p.mayMiss,1); assert.equal(p.consecutiveToReach,0);
  assert.equal(projectAttendance([...history,{id:'5',status:'held',attendance:'absent'}],7500,3).consecutiveToReach,3);
});
test('missing history blocks misleading projections', () => {
  assert.equal(projectAttendance([],7500,10).status,'insufficient_information');
  assert.equal(projectAttendance([...history,{id:'5',status:'held'}],7500,10).requiredPresent,null);
});
test('100 percent cannot recover past absences in finite horizon', () => { const p=projectAttendance(history,10000,50); assert.equal(p.status,'unreachable_in_horizon'); assert.equal(p.consecutiveToReach,null); });
test('reject invalid projection inputs', () => { for (const t of [0,10001,75.5,NaN]) assert.throws(()=>projectAttendance(history,t,1)); assert.throws(()=>projectAttendance(history,7500,-1)); });
test('horizon result agrees with integer brute force over small histories', () => {
  for(let total=1;total<=12;total++) for(let present=0;present<=total;present++) for(const threshold of [1,5000,6667,7500,10000]) for(let future=0;future<=10;future++) {
    const rows: Session[]=Array.from({length:total},(_,i)=>({id:String(i),status:'held',attendance:i<present?'present':'absent'}));
    const p=projectAttendance(rows,threshold,future);
    const feasible=Array.from({length:future+1},(_,n)=>n).find(n=>(present+n)*10000 >= threshold*(total+future));
    assert.equal(p.status,feasible===undefined?'unreachable_in_horizon':'projected');
    if(feasible!==undefined) assert.equal(p.requiredPresent,feasible);
  }
});
