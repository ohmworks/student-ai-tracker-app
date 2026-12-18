import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAttendanceScope as totals, type AttendancePolicy, type PolicyOccurrence } from '../src/domain/attendance.ts';
import { emptyOnboarding, draftSave, onboardingIssues } from '../src/contracts/onboarding.ts';
const p:AttendancePolicy={id:'p1',unit:'period',excused:'exclude',separate:false};
const opening={policyId:p.id,cutoff:'2026-09-01',conducted:20,attended:15,excused:2};
const event=(id:string,date='2026-09-02',attendance:PolicyOccurrence['attendance']='present'):PolicyOccurrence=>({id,academicDate:date,policyId:p.id,category:'combined',status:'held',attendance,periods:2});
test('semester start and empty history do not invent eligibility',()=>{assert.equal(totals('combined',[p],null,[],7500).eligible,null);assert.equal(totals('combined',[p],null,[event('x')],7500).present,2);});
test('midsemester inclusive cutoff rejects double counting, including backdated additions',()=>{
 const t=totals('combined',[p],opening,[event('before','2026-08-31'),event('cutoff','2026-09-01'),event('after')],7500);
 assert.equal(t.conducted,22);assert.equal(t.present,17);assert.equal(t.countableUnits,20);assert.equal(t.excused,2);
 assert.deepEqual(t,totals('combined',[p],opening,[event('after')],7500));
});
test('double period policy counts one session or two periods',()=>{
 assert.equal(totals('combined',[p],null,[event('a')],7500).held,2);
 assert.equal(totals('combined',[{...p,unit:'session'}],null,[event('a')],7500).held,1);
});
test('excused absences never become attended',()=>{
 for(const excused of ['exclude','absence'] as const){const t=totals('combined',[{...p,excused}],opening,[event('a',undefined,'excused')],7500);assert.equal(t.present,15);assert.equal(t.held,excused==='exclude'?18:22);}
});
test('cancelled lectures and unknown attendance preserve uncertainty',()=>{
 assert.equal(totals('combined',[p],null,[{...event('a'),status:'cancelled',attendance:undefined}],7500).held,0);
 assert.equal(totals('combined',[p],null,[event('a',undefined,'unknown')],7500).eligible,null);
});
test('theory and practical scopes are independent',()=>{
 const policy={...p,separate:true};const events=[{...event('t'),category:'theory' as const},{...event('l'),category:'practical' as const,attendance:'absent' as const}];
 assert.equal(totals('theory',[policy],null,events,7500).percentage,100);assert.equal(totals('practical',[policy],null,events,7500).percentage,0);
 assert.throws(()=>totals('combined',[policy],null,[event('x')],7500),/SCOPE/);
});
test('policy snapshots and corrections recalculate without rewriting opening totals',()=>{
 const revised={...p,id:'p2',excused:'absence' as const};
 const t=totals('combined',[p,revised],opening,[{...event('a',undefined,'excused'),policyId:'p2'}],7500);
 assert.equal(t.held,20);assert.equal(t.present,15);
 assert.equal(totals('combined',[p],{...opening,attended:16},[],7500).present,16);
 assert.equal(totals('combined',[p],null,[event('a',undefined,'absent')],7500).present,0);
 assert.throws(()=>totals('combined',[p,{...revised,unit:'session'}],opening,[{...event('a'),policyId:'p2'}],7500),/INCOMPATIBLE/);
});
test('invalid totals, duplicate occurrences and missing policy rejected',()=>{
 assert.throws(()=>totals('combined',[p],{...opening,attended:21},[],7500),/OPENING/);
 assert.throws(()=>totals('combined',[p],opening,[event('x'),event('x')],7500),/DUPLICATE/);
 assert.throws(()=>totals('combined',[],opening,[],7500),/MISSING/);
});
test('partial draft is saveable but not complete; defaults are copied, not linked',()=>{
 const draft=emptyOnboarding('Asia/Kolkata',8000);
 assert.equal(draft.policy.default_threshold_bps,8000);
 assert.ok(onboardingIssues(draft).length>0);
 assert.ok(draftSave.safeParse({id:crypto.randomUUID(),semester_id:null,step:1,payload:draft,expected_version:0}).success);
});
test('review accepts a normal semester and rejects duplicate courses and invalid balances',()=>{
 const draft=emptyOnboarding('Asia/Kolkata',7500);
 Object.assign(draft.semester,{name:'Fictional autumn',academic_year:'2026–27',starts_on:'2026-07-01',ends_on:'2026-12-01'});
 draft.courses.push({id:crypto.randomUUID(),name:'Computing',code:'CS1',delivery_type:'combined',credits:'4',instructor:'',threshold_bps:7500,separate_attendance:true});
 assert.deepEqual(onboardingIssues(draft),[]);
 draft.balances.push({id:crypto.randomUUID(),course_id:draft.courses[0].id,category:'combined',conducted:'10',attended:'11',excused:'0',cutoff_on:'2027-01-01',source:''});
 assert.ok(onboardingIssues(draft,6).length>=3);
 draft.courses.push({...draft.courses[0],id:crypto.randomUUID()});assert.ok(onboardingIssues(draft,4).length>0);
});

import { onboardingFixtures } from './fixtures/onboarding.ts';
test('fictional normal and midsemester fixtures validate; incomplete fixture stays a draft',()=>{
 const {normal,midsemester,incomplete}=onboardingFixtures();assert.deepEqual(onboardingIssues(normal),[]);assert.deepEqual(onboardingIssues(midsemester),[]);assert.ok(onboardingIssues(incomplete).length>0);
});
