import { emptyOnboarding, type OnboardingPayload } from '../../src/contracts/onboarding.ts';
// Fictional, deterministic, in-memory only. Never creates Auth users or live data.
export function onboardingFixtures() {
  const normal=emptyOnboarding('Asia/Kolkata',7500);
  Object.assign(normal.semester,{name:'Fictional Autumn',academic_year:'2026–27',starts_on:'2026-07-01',ends_on:'2026-12-01',institution:'Example Learning College',program:'Computing'});
  normal.identity={branch:'Computing',section:'A',lab_batch:'Lab 2',student_identifier:''};
  normal.courses=[{id:'30000000-0000-4000-8000-000000000001',name:'Computing',code:'CS101',delivery_type:'combined',credits:'4',instructor:'Example Instructor',threshold_bps:7500,separate_attendance:true},
    {id:'30000000-0000-4000-8000-000000000002',name:'Mathematics',code:'MA101',delivery_type:'theory',credits:'3',instructor:'',threshold_bps:8000,separate_attendance:false}];
  const midsemester:OnboardingPayload=structuredClone(normal);
  midsemester.identity.section='B';midsemester.identity.lab_batch='Lab 3';midsemester.policy.counting_unit='period';midsemester.policy.excused_handling='exclude';
  midsemester.exceptions=[
    {id:'40000000-0000-4000-8000-000000000001',name:'Fictional Founders Day',starts_on:'2026-08-01',ends_on:'2026-08-01',category:'holiday',teaching_suspended:true,course_id:'',batch:'',weekdays:[]},
    {id:'40000000-0000-4000-8000-000000000002',name:'Fictional Summer Break',starts_on:'2026-08-01',ends_on:'2026-08-05',category:'break',teaching_suspended:true,course_id:'',batch:'',weekdays:[]},
    {id:'40000000-0000-4000-8000-000000000003',name:'Lab Makeup',starts_on:'2026-08-01',ends_on:'2026-08-01',category:'working_day',teaching_suspended:false,course_id:normal.courses[0].id,batch:'Lab 3',weekdays:[]}];
  midsemester.balances=[
    {id:'50000000-0000-4000-8000-000000000001',course_id:normal.courses[0].id,category:'theory',conducted:'20',attended:'15',excused:'2',cutoff_on:'2026-09-01',source:'Fictional registrar statement'},
    {id:'50000000-0000-4000-8000-000000000002',course_id:normal.courses[0].id,category:'practical',conducted:'10',attended:'8',excused:'0',cutoff_on:'2026-09-01',source:'Fictional lab statement'}];
  const incomplete=emptyOnboarding('Asia/Kolkata',7500);incomplete.semester.name='Unfinished fictional semester';
  return {normal,midsemester,incomplete};
}
