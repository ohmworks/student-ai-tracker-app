'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { accountFetch, errorMessage } from '../account-client';
import { emptyOnboarding, onboardingIssues, type OnboardingPayload, type OnboardingDraft, onboardingContext } from '../../../contracts/onboarding';
import { profileResponse, semesterResponse } from '../../../contracts/accounts';
import type { z } from 'zod';
type Semester=z.infer<typeof semesterResponse>;
const steps=['Academic semester','Holidays and exceptions','Academic identity','Courses','Attendance rules','Opening attendance','Review'];
const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
function Field({label,value,onChange,type='text'}:{label:string;value:string;onChange:(v:string)=>void;type?:string}) {
  return <label>{label}<input type={type} value={value} onChange={e=>onChange(e.target.value)} /></label>;
}
function Choice({label,value,options,onChange}:{label:string;value:string;options:readonly string[];onChange:(v:string)=>void}) {
  return <label>{label}<select value={value} onChange={e=>onChange(e.target.value)}>{options.map(x=><option key={x} value={x}>{x.replaceAll('_',' ')}</option>)}</select></label>;
}
export default function Wizard({ initialStep = 1 }: { initialStep?: number }) {
  const [payload,setPayload]=useState<OnboardingPayload|null>(null),[step,setStep]=useState(initialStep),[version,setVersion]=useState(0);
  const [draftId,setDraftId]=useState(''),[semesterId,setSemesterId]=useState<string|null>(null),[semesters,setSemesters]=useState<Semester[]>([]);
  const [semesterStamp,setSemesterStamp]=useState<string|null>(null),[publishedIds,setPublishedIds]=useState<string[]>([]),[publishedBalanceIds,setPublishedBalanceIds]=useState<string[]>([]),[setActive,setSetActive]=useState(true);
  const publishPending=useRef<{key:string;body:{id:string;expected_version:number;set_active:boolean}}|null>(null);
  const [busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[message,setMessage]=useState('Loading your saved draft…'),[error,setError]=useState('');
  const [issues,setIssues]=useState<ReturnType<typeof onboardingIssues>>([]);
  const pending=useRef<{key:string;serialized:string}|null>(null); const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{let live=true;(async()=>{
    try {
      const [profile,draft]=await Promise.all([accountFetch<z.infer<typeof profileResponse>>('profile'),accountFetch<OnboardingDraft|null>('onboarding')]);
      const rows:Semester[]=[];let cursor:string|null=null;
      do {const page:{data:Semester[];meta:{nextCursor?:string|null}}=await accountFetch<Semester[]>('semesters?limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):'')); rows.push(...page.data);cursor=page.meta.nextCursor??null;} while(cursor);
      if(!live)return;setSemesters(rows.filter(s=>!s.archived_at));
      const requested=new URLSearchParams(window.location.search).get('semester_id');
      if(requested && draft.data?.semester_id!==requested){const context=await accountFetch<z.infer<typeof onboardingContext>>('onboarding?semester_id='+encodeURIComponent(requested));if(!live)return;setPayload(context.data.payload);setSemesterId(requested);setSemesterStamp(context.data.semester_updated_at);setPublishedIds(context.data.payload.courses.map(c=>c.id));setPublishedBalanceIds(context.data.payload.balances.map(b=>b.id));setDraftId(crypto.randomUUID());setMessage('Published academic settings loaded. Changes remain a draft until Finish.');}
      else if(draft.data){setSemesterStamp(draft.data.base_semester_updated_at??null);if(draft.data.semester_id){const context=await accountFetch<z.infer<typeof onboardingContext>>('onboarding?semester_id='+draft.data.semester_id);if(!live)return;setPublishedIds(context.data.payload.courses.map(c=>c.id));setPublishedBalanceIds(context.data.payload.balances.map(b=>b.id));}setPayload(draft.data.payload);setStep(draft.data.step);setVersion(draft.data.version);setDraftId(draft.data.id);setSemesterId(draft.data.semester_id);setMessage('Saved draft restored.');}
      else {setPayload(emptyOnboarding(profile.data.timezone,profile.data.attendance_target_bps));setDraftId(crypto.randomUUID());setMessage('New draft. Save to keep your progress across devices.');}
    }catch(e){if(live){setError(errorMessage(e));setMessage('Unable to load onboarding.');}}
  })();return()=>{live=false;};},[initialStep]);
  useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
  function change(p:OnboardingPayload){publishPending.current=null;setPayload(p);setDirty(true);setMessage('Unsaved changes. Use Save, Back or Next to keep them.');setIssues([]);}
  async function save(nextStep=step){
    if(!payload || busy)return false;setBusy(true);setError('');setMessage('Saving…');
    const body={id:draftId,semester_id:semesterId,step:nextStep,payload,expected_version:version,semester_updated_at:semesterStamp};const serialized=JSON.stringify(body);
    if(pending.current?.serialized!==serialized)pending.current={key:crypto.randomUUID(),serialized};
    try {const {data}=await accountFetch<OnboardingDraft>('onboarding','PUT',body,pending.current.key);setVersion(data.version);setDirty(false);setStep(nextStep);setMessage('Draft saved. This does not complete onboarding.');pending.current=null;return data;}
    catch(e){setError(errorMessage(e));setMessage('Draft was not confirmed saved. Your edits remain here; retry Save.');return false;}
    finally{setBusy(false);}
  }
  async function move(next:number){if(!payload)return;if(next>step){const found=onboardingIssues(payload,step);setIssues(found);if(found.length)return;}if(await save(next))heading.current?.focus();}
  if(!payload)return <><p role="status">{message}</p>{error&&<p role="alert">{error} Reload this page to retry.</p>}</>;
  const p=payload;
  const semesterText=(key:keyof OnboardingPayload['semester'],label:string,type='text')=><Field key={key} label={label} type={type} value={String(p.semester[key])} onChange={v=>change({...p,semester:{...p.semester,[key]:v}})} />;
  async function selectSemester(id:string){
    setError('');setBusy(true);
    try{if(!id){setSemesterId(null);setSemesterStamp(null);setPublishedIds([]);setPublishedBalanceIds([]);change(emptyOnboarding(p.semester.timezone,p.policy.default_threshold_bps));}
    else {const context=await accountFetch<z.infer<typeof onboardingContext>>('onboarding?semester_id='+encodeURIComponent(id));setSemesterId(id);setSemesterStamp(context.data.semester_updated_at);setPublishedIds(context.data.payload.courses.map(c=>c.id));setPublishedBalanceIds(context.data.payload.balances.map(b=>b.id));change(context.data.payload);}}
    catch(e){setError(errorMessage(e));}finally{setBusy(false);}
  }
  async function discardAndReload(){
    if(busy||!window.confirm('Discard this draft and reload the saved academic settings? Published subjects and attendance will stay unchanged.'))return;
    setBusy(true);setError('');
    try{
      if(version)await accountFetch('onboarding','PUT',{id:draftId,semester_id:semesterId,semester_updated_at:semesterStamp,step,payload:p,expected_version:version,discard:true});
      setDirty(false);window.location.assign('/app/onboarding'+(semesterId?'?semester_id='+encodeURIComponent(semesterId):''));
    }catch(e){setError(errorMessage(e));setBusy(false);}
  }
  async function finish(){
    const found=onboardingIssues(p);setIssues(found);if(found.length||busy)return;
    if(!publishPending.current){
      let latestVersion=version;
      if(dirty||!version){const saved=await save(7);if(!saved)return;latestVersion=saved.version;}
      publishPending.current={key:crypto.randomUUID(),body:{id:draftId,expected_version:latestVersion,set_active:setActive}};
    }
    setBusy(true);setError('');setMessage('Publishing your academic setup…');
    try{const done=await accountFetch<{semester_id:string;completed:true}>('onboarding/finish','POST',publishPending.current.body,publishPending.current.key);setDirty(false);window.location.assign('/app?semester_id='+encodeURIComponent(done.data.semester_id));}
    catch(e){setError(errorMessage(e));setMessage('Publication was not confirmed. Your saved draft is preserved; retry Finish.');setBusy(false);}
  }
  const courseOptions=(value:string,onChange:(v:string)=>void)=><label>Course<select value={value} onChange={e=>onChange(e.target.value)}><option value="">Choose course</option>{p.courses.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name||'Unnamed course'}</option>)}</select></label>;
  return <section className="account-form card" aria-label="Semester onboarding">
    <p role="note">Save a draft to resume later. Finish publishes the reviewed settings.</p>
    <nav aria-label="Onboarding progress"><ol>{steps.map((s,i)=><li key={s} aria-current={step===i+1?'step':undefined}>{i+1===step?<strong>{s}</strong>:s}</li>)}</ol></nav>
    <h2 ref={heading} tabIndex={-1}>Step {step} of 7: {steps[step-1]}</h2>
    <p role="status" aria-live="polite">{message}</p>{error&&<p role="alert">{error}</p>}
    {issues.length>0&&<ul role="alert">{issues.map((i,n)=><li key={n}>Step {i.step}: {i.message}</li>)}</ul>}
    <fieldset disabled={busy} className="wizard-fields"><legend className="sr-only">{steps[step-1]}</legend>
    {step===1&&<div className="fields">
      <label>Semester to configure<select value={semesterId??''} disabled={version>0} onChange={e=>selectSemester(e.target.value)}><option value="">Plan a new semester</option>{semesters.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <p>Choose a semester before the first save. Manage your semesters in <Link href="/app/settings">Profile and semesters</Link>. Selecting a semester loads its subjects and opening balances.</p>
      {semesterText('name','Semester name (required)')}{semesterText('academic_year','Academic year (required), e.g. 2026–27')}
      {semesterText('starts_on','Teaching start (required)','date')}{semesterText('ends_on','Teaching end (required)','date')}{semesterText('timezone','Timezone (required), e.g. Asia/Kolkata')}
      <fieldset><legend>Working weekdays (select at least one)</legend>{days.map((d,i)=><label className="check" key={d}><input type="checkbox" checked={p.semester.working_weekdays.includes(i+1)} onChange={e=>change({...p,semester:{...p.semester,working_weekdays:e.target.checked?[...p.semester.working_weekdays,i+1].sort():p.semester.working_weekdays.filter(n=>n!==i+1)}})} />{d}</label>)}</fieldset>
      {semesterText('institution','Institution (optional)')}{semesterText('program','Program (optional)')}
    </div>}
    {step===2&&<><p>No holidays yet is fine. Dates are inclusive. Course or batch-specific exceptions win over general exceptions; at equal specificity, suspended teaching wins. Weekly repeats apply only within the selected dates. To change a published exception's affected course, remove it and add a replacement.</p>
      {p.exceptions.map((e,i)=><fieldset className="fields card" key={e.id}><legend>Exception {i+1}</legend>
        {(['name','starts_on','ends_on','batch'] as const).map(k=><Field key={k} label={k==='batch'?'Affected batch (optional)':k.replaceAll('_',' ')} value={e[k]} type={k.endsWith('_on')?'date':'text'} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,[k]:v}:x)})} />)}
        <Choice label="Category" value={e.category} options={['holiday','break','exam','non_teaching','working_day']} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,category:v as typeof e.category,teaching_suspended:v!=='working_day'}:x)})} />
        <label className="check"><input type="checkbox" checked={e.teaching_suspended} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,teaching_suspended:v.target.checked}:x)})} />Teaching is suspended</label>
        <label>Affected course (optional)<select value={e.course_id} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,course_id:v.target.value}:x)})}><option value="">All courses</option>{p.courses.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
        <fieldset><legend>Repeat on weekdays (leave empty for every date in the range)</legend>{days.map((d,j)=><label key={d} className="check"><input type="checkbox" checked={e.weekdays.includes(j+1)} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,weekdays:v.target.checked?[...x.weekdays,j+1]:x.weekdays.filter(n=>n!==j+1)}:x)})} />{d}</label>)}</fieldset>
        <button type="button" onClick={()=>change({...p,exceptions:p.exceptions.filter(x=>x.id!==e.id)})}>Remove exception {i+1}</button>
      </fieldset>)}<button onClick={()=>change({...p,exceptions:[...p.exceptions,{id:crypto.randomUUID(),name:'',starts_on:'',ends_on:'',category:'holiday',teaching_suspended:true,course_id:'',batch:'',weekdays:[]}]})}>Add exception</button></>}
    {step===3&&<div className="fields"><p>All fields are optional. Leave them blank if your institution does not use them.</p>{(['branch','section','lab_batch','student_identifier'] as const).map(k=><Field key={k} label={k.replaceAll('_',' ')+' (optional)'} value={p.identity[k]} onChange={v=>change({...p,identity:{...p.identity,[k]:v}})} />)}</div>}
    {step===4&&<><p>Course codes must be unique within this semester. Similar course names are allowed. Thresholds default from your profile or your draft default; editing defaults never changes existing courses.</p>{p.courses.map((c,i)=><fieldset className="fields card" key={c.id}><legend>Course {i+1}</legend>
      {(['name','code','credits','instructor'] as const).map(k=><Field key={k} label={k+(['name','code'].includes(k)?' (required)':' (optional)')} value={c[k]} onChange={v=>change({...p,courses:p.courses.map(x=>x.id===c.id?{...x,[k]:v}:x)})} />)}
      <Choice label="Delivery" value={c.delivery_type} options={['theory','practical','combined']} onChange={v=>change({...p,courses:p.courses.map(x=>x.id===c.id?{...x,delivery_type:v as typeof c.delivery_type,separate_attendance:v==='combined'&&x.separate_attendance}:x)})} />
      <label>Attendance requirement (%)<input type="number" min="0.01" max="100" step="0.01" value={c.threshold_bps/100} onChange={e=>{const n=Math.round(Number(e.target.value)*100);if(n>=1&&n<=10000)change({...p,courses:p.courses.map(x=>x.id===c.id?{...x,threshold_bps:n}:x)});}} /></label>
      {c.delivery_type==='combined'&&<label className="check"><input type="checkbox" checked={c.separate_attendance} onChange={e=>change({...p,courses:p.courses.map(x=>x.id===c.id?{...x,separate_attendance:e.target.checked}:x)})} />Track theory and practical separately</label>}
      <button disabled={publishedIds.includes(c.id)} title={publishedIds.includes(c.id)?"Published subjects retain their academic history":"Remove draft subject"} onClick={()=>change({...p,courses:p.courses.filter(x=>x.id!==c.id)})}>Remove course {i+1}</button>
    </fieldset>)}<button onClick={()=>change({...p,courses:[...p.courses,{id:crypto.randomUUID(),name:'',code:'',credits:'',instructor:'',delivery_type:'theory',separate_attendance:false,threshold_bps:p.policy.default_threshold_bps}]})}>Add course</button></>}
    {step===5&&<div className="fields"><label>Default attendance requirement for new courses (%)<input type="number" min="0.01" max="100" step="0.01" value={p.policy.default_threshold_bps/100} onChange={e=>{const n=Math.round(Number(e.target.value)*100);if(n>=1&&n<=10000)change({...p,policy:{...p.policy,default_threshold_bps:n}});}} /></label>
      <Choice label="Double periods" value={p.policy.counting_unit} options={['session','period']} onChange={v=>change({...p,policy:{...p.policy,counting_unit:v as 'session'|'period'}})} />
      <p>Session: a double period counts once. Period: a double period counts twice. Opening totals must use the same unit.</p>
      <Choice label="Excused absence handling" value={p.policy.excused_handling} options={['absence','exclude']} onChange={v=>change({...p,policy:{...p.policy,excused_handling:v as 'absence'|'exclude'}})} />
      <p>Absence: excused units remain in the denominator. Exclude: remove excused units from the denominator. Neither counts them as attended. Percentages round only for display; eligibility uses exact counts. Other institution-specific formulas require a reviewed policy extension.</p>
    </div>}
    {step===6&&<><p>Starting with no previous attendance? Leave this empty. Otherwise enter totals in {p.policy.counting_unit==='period'?'periods':'sessions'}, through and including the cutoff date. Later attendance on or before this date must not be added again. Excused units are included in conducted and are separate from attended.</p>
      {p.balances.map((b,i)=><fieldset className="fields card" key={b.id}><legend>Opening balance {i+1}</legend>
      {courseOptions(b.course_id,v=>change({...p,balances:p.balances.map(x=>x.id===b.id?{...x,course_id:v,category:p.courses.find(c=>c.id===v)?.separate_attendance?'theory':'combined'}:x)}))}
      <Choice label="Attendance category" value={b.category} options={p.courses.find(c=>c.id===b.course_id)?.separate_attendance?['theory','practical']:['combined']} onChange={v=>change({...p,balances:p.balances.map(x=>x.id===b.id?{...x,category:v as typeof b.category}:x)})} />
      {(['conducted','attended','excused','cutoff_on','source'] as const).map(k=><Field key={k} label={k==='source'?'Source or explanation (optional)':k.replaceAll('_',' ')} value={b[k]} type={k==='cutoff_on'?'date':k==='source'?'text':'number'} onChange={v=>change({...p,balances:p.balances.map(x=>x.id===b.id?{...x,[k]:v}:x)})} />)}
      <button disabled={publishedBalanceIds.includes(b.id)} title="Correct published totals instead of removing their history" onClick={()=>change({...p,balances:p.balances.filter(x=>x.id!==b.id)})}>Remove balance {i+1}</button>
      </fieldset>)}<button onClick={()=>change({...p,balances:[...p.balances,{id:crypto.randomUUID(),course_id:'',category:'combined',conducted:'0',attended:'0',excused:'0',cutoff_on:'',source:''}]})}>Add opening balance</button></>}
    {step===7&&<><h3>{p.semester.name||'Unnamed semester'} · {p.semester.academic_year}</h3><p>{p.semester.starts_on} through {p.semester.ends_on} · {p.semester.timezone}<br />{p.semester.working_weekdays.map(n=>days[n-1]).join(', ')}</p><p>{[p.semester.institution,p.semester.program,...Object.values(p.identity)].filter(Boolean).join(' · ')||'No optional academic identity supplied.'}</p>
      <h3>Exceptions</h3>{p.exceptions.length?<ul>{p.exceptions.map(e=><li key={e.id}>{e.name}: {e.starts_on}–{e.ends_on}, {e.category}, teaching {e.teaching_suspended?'suspended':'allowed'}; {e.course_id?p.courses.find(c=>c.id===e.course_id)?.name:'all courses'}; {e.batch||'all batches'}; {e.weekdays.length?e.weekdays.map(n=>days[n-1]).join(', '):'every date in range'}</li>)}</ul>:<p>No exceptions.</p>}
      <h3>Courses and rules</h3><ul>{p.courses.map(c=><li key={c.id}>{c.code}: {c.name}, {c.delivery_type}, {c.threshold_bps/100}%, {c.separate_attendance?'separate theory/practical':'combined attendance'}, credits: {c.credits||'not supplied'}, instructor: {c.instructor||'not supplied'}</li>)}</ul><p>Counting unit: {p.policy.counting_unit}. Excused handling: {p.policy.excused_handling}. Display-only rounding.</p>
      <h3>Opening attendance</h3>{p.balances.length?<ul>{p.balances.map(b=><li key={b.id}>{p.courses.find(c=>c.id===b.course_id)?.name}: {b.category}, {b.attended}/{b.conducted}, {b.excused} excused, through {b.cutoff_on} inclusive. {b.source}</li>)}</ul>:<p>No opening balances.</p>}
      <button onClick={()=>{setIssues(onboardingIssues(p));setMessage(onboardingIssues(p).length?'Resolve the issues before completing setup.':'Review passed. Finish publishes the saved configuration.');}}>Validate review</button>
      <label className="check"><input type="checkbox" checked={setActive} onChange={e=>{setSetActive(e.target.checked);publishPending.current=null;}} />Use this semester as my active workspace</label><p>Finish saves the reviewed subjects, exceptions, policies and balances together. Existing records are updated without changing their semester.</p><button className="primary" onClick={finish}>Finish setup</button>
    </>}
    <div className="account-nav">{step>1&&<button onClick={()=>move(step-1)}>Back</button>}<button onClick={()=>save()}>Save draft</button><button onClick={discardAndReload}>Discard draft and reload</button>{step<7&&<button className="primary" onClick={()=>move(step+1)}>Next</button>}</div>
    </fieldset>
  </section>;
}

