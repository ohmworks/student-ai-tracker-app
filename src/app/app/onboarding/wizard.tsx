'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { accountFetch, errorMessage } from '../account-client';
import { Icon } from '../icons';
import { days, prettyDate } from '../ui';
import { emptyOnboarding, onboardingIssues, type OnboardingPayload, type OnboardingDraft, onboardingContext } from '../../../contracts/onboarding';
import { profileResponse, semesterResponse } from '../../../contracts/accounts';
import type { z } from 'zod';
type Semester=z.infer<typeof semesterResponse>;
const steps=['Academic semester','Holidays and exceptions','Academic identity','Courses','Attendance rules','Opening attendance','Review'];
const optionNames:Record<string,string>={holiday:'Holiday',break:'Break',exam:'Exam',non_teaching:'Non-teaching day',working_day:'Working day',
  theory:'Theory',practical:'Practical',combined:'Combined',session:'Session: counts once',period:'Period: counts twice',
  absence:'Absence: stays in the total',exclude:'Exclude: leaves the total'};
const reviewDate=(value:string)=>Number.isNaN(Date.parse(value+'T12:00:00Z'))?'Not set':prettyDate(value,{day:'numeric',month:'short',year:'numeric'});

/** The label text stays the accessible name (CSS capitalises it); the hint describes the control from outside the label. */
function Control({label,hint,wide,children}:{label:string;hint?:string;wide?:boolean;children:(describedBy?:string)=>ReactNode}) {
  const id=useId();
  return <div className={wide?'field wide':'field'}>
    <label><span className="field-label">{label}</span>{children(hint?id:undefined)}</label>
    {hint&&<p className="hint" id={id}>{hint}</p>}
  </div>;
}
function Field({value,onChange,type='text',...control}:{label:string;value:string;onChange:(v:string)=>void;type?:string;hint?:string;wide?:boolean}) {
  return <Control {...control}>{describedBy=><input type={type} value={value} aria-describedby={describedBy} onChange={e=>onChange(e.target.value)} />}</Control>;
}
function Choice({value,options,onChange,...control}:{label:string;value:string;options:readonly string[];onChange:(v:string)=>void;hint?:string}) {
  return <Control {...control}>{describedBy=><select value={value} aria-describedby={describedBy} onChange={e=>onChange(e.target.value)}>{options.map(x=><option key={x} value={x}>{optionNames[x]??x}</option>)}</select>}</Control>;
}
function Threshold({bps,onChange,label}:{label:string;bps:number;onChange:(bps:number)=>void}) {
  return <Control label={label}>{()=><input type="number" min="0.01" max="100" step="0.01" value={bps/100} onChange={e=>{const n=Math.round(Number(e.target.value)*100);if(n>=1&&n<=10000)onChange(n);}} />}</Control>;
}
function Weekdays({legend,value,onChange}:{legend:string;value:number[];onChange:(day:number,checked:boolean)=>void}) {
  return <fieldset className="wide"><legend>{legend}</legend><div className="weekdays">{days.map((d,i)=><label className="check" key={d}>
    <input type="checkbox" checked={value.includes(i+1)} onChange={e=>onChange(i+1,e.target.checked)} />{d}</label>)}</div></fieldset>;
}
/** One repeated record: a titled group with its remove action in the heading row. */
function Entry({id,title,remove,children}:{id:string;title:string;remove:ReactNode;children:ReactNode}) {
  return <fieldset className="wizard-entry" aria-labelledby={'entry-'+id}>
    <div className="wizard-entry-head"><h3 id={'entry-'+id}>{title}</h3>{remove}</div>
    <div className="form-grid">{children}</div>
  </fieldset>;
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
  if(!payload)return <section className="card">{error?<p role="alert" className="notice">{message} {error} Reload this page to retry.</p>
    :<><p role="status" className="sr-only">{message}</p><div className="skeleton skeleton-panel" aria-hidden="true" /></>}</section>;
  const p=payload;
  const semesterText=(key:keyof OnboardingPayload['semester'],label:string,type='text',hint?:string,wide?:boolean)=>
    <Field key={key} label={label} type={type} hint={hint} wide={wide} value={String(p.semester[key])} onChange={v=>change({...p,semester:{...p.semester,[key]:v}})} />;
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
  const courseName=(id:string)=>{const c=p.courses.find(c=>c.id===id);return c?.name||c?.code||'Unnamed course';};
  return <section className="wizard" aria-label="Semester onboarding">
    <div className="wizard-aside">
      <nav aria-label="Onboarding progress"><ol className="wizard-steps">{steps.map((s,i)=><li key={s} className={i+1<step?'done':undefined} aria-current={step===i+1?'step':undefined}>
        <span className="step-marker" aria-hidden="true">{i+1<step?<Icon name="check" />:i+1}</span>
        <span className="step-name">{s}{i+1<step&&<span className="sr-only"> (done)</span>}</span>
      </li>)}</ol></nav>
      <p role="note" className="hint">Save a draft to resume later. Finish publishes the reviewed settings.</p>
    </div>
    <div className="card">
    <h2 ref={heading} tabIndex={-1}>Step {step} of 7: {steps[step-1]}</h2>
    <fieldset disabled={busy} className="wizard-fields"><legend className="sr-only">{steps[step-1]}</legend>
    {step===1&&<>
      <p>Choose a semester before the first save. Selecting one loads its subjects and opening balances. Manage your semesters in <Link href="/app/settings">Profile and semesters</Link>.</p>
      <div className="form-grid">
        <Control label="Semester to configure" wide>{()=><select value={semesterId??''} disabled={version>0} onChange={e=>selectSemester(e.target.value)}><option value="">Plan a new semester</option>{semesters.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Control>
        {semesterText('name','Semester name (required)')}{semesterText('academic_year','Academic year (required)','text','For example 2026–27')}
        {semesterText('starts_on','Teaching start (required)','date')}{semesterText('ends_on','Teaching end (required)','date')}
        {semesterText('timezone','Timezone (required)','text','For example Asia/Kolkata',true)}
        <Weekdays legend="Working weekdays (select at least one)" value={p.semester.working_weekdays} onChange={(day,checked)=>change({...p,semester:{...p.semester,working_weekdays:checked?[...p.semester.working_weekdays,day].sort():p.semester.working_weekdays.filter(n=>n!==day)}})} />
        {semesterText('institution','Institution (optional)')}{semesterText('program','Program (optional)')}
      </div>
    </>}
    {step===2&&<>
      <p>You can continue without any holidays. Start and end dates are both included, and weekly repeats apply only between them.</p>
      <p className="hint">An exception for one course or batch wins over a general one. If two are equally specific, suspended teaching wins. To change the course of a published exception, remove it and add a replacement.</p>
      {p.exceptions.map((e,i)=><Entry key={e.id} id={e.id} title={'Exception '+(i+1)}
        remove={<button type="button" className="plain" onClick={()=>change({...p,exceptions:p.exceptions.filter(x=>x.id!==e.id)})}>Remove exception {i+1}</button>}>
        {(['name','starts_on','ends_on','batch'] as const).map(k=><Field key={k} label={k==='batch'?'Affected batch (optional)':k.replaceAll('_',' ')} value={e[k]} type={k.endsWith('_on')?'date':'text'} wide={k==='name'} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,[k]:v}:x)})} />)}
        <Control label="Affected course (optional)">{()=><select value={e.course_id} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,course_id:v.target.value}:x)})}><option value="">All courses</option>{p.courses.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select>}</Control>
        <Choice label="Category" value={e.category} options={['holiday','break','exam','non_teaching','working_day']} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,category:v as typeof e.category,teaching_suspended:v!=='working_day'}:x)})} />
        <label className="check check-beside"><input type="checkbox" checked={e.teaching_suspended} onChange={v=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,teaching_suspended:v.target.checked}:x)})} />Teaching is suspended</label>
        <Weekdays legend="Repeat on weekdays (leave empty for every date in the range)" value={e.weekdays} onChange={(day,checked)=>change({...p,exceptions:p.exceptions.map(x=>x.id===e.id?{...x,weekdays:checked?[...x.weekdays,day]:x.weekdays.filter(n=>n!==day)}:x)})} />
      </Entry>)}
      <button className="add-entry" onClick={()=>change({...p,exceptions:[...p.exceptions,{id:crypto.randomUUID(),name:'',starts_on:'',ends_on:'',category:'holiday',teaching_suspended:true,course_id:'',batch:'',weekdays:[]}]})}><Icon name="plus" />Add exception</button>
    </>}
    {step===3&&<>
      <p>All fields are optional. Leave them blank if your institution does not use them.</p>
      <div className="form-grid">{(['branch','section','lab_batch','student_identifier'] as const).map(k=><Field key={k} label={k.replaceAll('_',' ')+' (optional)'} value={p.identity[k]} onChange={v=>change({...p,identity:{...p.identity,[k]:v}})} />)}</div>
    </>}
    {step===4&&<>
      <p>Each course code must be unique within this semester. New courses start with your default attendance requirement, and changing that default later does not affect courses already added.</p>
      {p.courses.map((c,i)=><Entry key={c.id} id={c.id} title={'Course '+(i+1)}
        remove={<button className="plain" disabled={publishedIds.includes(c.id)} title={publishedIds.includes(c.id)?"Published subjects retain their academic history":"Remove draft subject"} onClick={()=>change({...p,courses:p.courses.filter(x=>x.id!==c.id)})}>Remove course {i+1}</button>}>
        {(['name','code','credits','instructor'] as const).map(k=><Field key={k} label={k+(['name','code'].includes(k)?' (required)':' (optional)')} value={c[k]} onChange={v=>change({...p,courses:p.courses.map(x=>x.id===c.id?{...x,[k]:v}:x)})} />)}
        <Choice label="Delivery" value={c.delivery_type} options={['theory','practical','combined']} onChange={v=>change({...p,courses:p.courses.map(x=>x.id===c.id?{...x,delivery_type:v as typeof c.delivery_type,separate_attendance:v==='combined'&&x.separate_attendance}:x)})} />
        <Threshold label="Attendance requirement (%)" bps={c.threshold_bps} onChange={n=>change({...p,courses:p.courses.map(x=>x.id===c.id?{...x,threshold_bps:n}:x)})} />
        {c.delivery_type==='combined'&&<label className="check wide"><input type="checkbox" checked={c.separate_attendance} onChange={e=>change({...p,courses:p.courses.map(x=>x.id===c.id?{...x,separate_attendance:e.target.checked}:x)})} />Track theory and practical separately</label>}
      </Entry>)}
      <button className="add-entry" onClick={()=>change({...p,courses:[...p.courses,{id:crypto.randomUUID(),name:'',code:'',credits:'',instructor:'',delivery_type:'theory',separate_attendance:false,threshold_bps:p.policy.default_threshold_bps}]})}><Icon name="plus" />Add course</button>
    </>}
    {step===5&&<>
      <p>These rules decide how attendance is counted in this semester.</p>
      <div className="form-grid single">
        <Threshold label="Default attendance requirement for new courses (%)" bps={p.policy.default_threshold_bps} onChange={n=>change({...p,policy:{...p.policy,default_threshold_bps:n}})} />
        <Choice label="Double periods" value={p.policy.counting_unit} options={['session','period']} hint="Opening totals must use the same unit" onChange={v=>change({...p,policy:{...p.policy,counting_unit:v as 'session'|'period'}})} />
        <Choice label="Excused absence handling" value={p.policy.excused_handling} options={['absence','exclude']} hint="Neither option counts an excused class as attended" onChange={v=>change({...p,policy:{...p.policy,excused_handling:v as 'absence'|'exclude'}})} />
      </div>
      <p className="hint">Percentages round only for display. Eligibility uses exact counts. Other institution-specific formulas require a reviewed policy extension.</p>
    </>}
    {step===6&&<>
      <p>Leave this empty if you are starting with no previous attendance. Otherwise enter totals in {p.policy.counting_unit==='period'?'periods':'sessions'}, up to and including the cutoff date.</p>
      <p className="hint">Attendance on or before the cutoff must not be added again later. Excused units are included in conducted and are separate from attended.</p>
      {p.balances.map((b,i)=><Entry key={b.id} id={b.id} title={'Opening balance '+(i+1)}
        remove={<button className="plain" disabled={publishedBalanceIds.includes(b.id)} title="Correct published totals instead of removing their history" onClick={()=>change({...p,balances:p.balances.filter(x=>x.id!==b.id)})}>Remove balance {i+1}</button>}>
        <Control label="Course">{()=><select value={b.course_id} onChange={e=>{const v=e.target.value;change({...p,balances:p.balances.map(x=>x.id===b.id?{...x,course_id:v,category:p.courses.find(c=>c.id===v)?.separate_attendance?'theory':'combined'}:x)});}}><option value="">Choose course</option>{p.courses.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name||'Unnamed course'}</option>)}</select>}</Control>
        <Choice label="Attendance category" value={b.category} options={p.courses.find(c=>c.id===b.course_id)?.separate_attendance?['theory','practical']:['combined']} onChange={v=>change({...p,balances:p.balances.map(x=>x.id===b.id?{...x,category:v as typeof b.category}:x)})} />
        {(['conducted','attended','excused','cutoff_on','source'] as const).map(k=><Field key={k} label={k==='source'?'Source or explanation (optional)':k.replaceAll('_',' ')} value={b[k]} type={k==='cutoff_on'?'date':k==='source'?'text':'number'} wide={k==='source'} onChange={v=>change({...p,balances:p.balances.map(x=>x.id===b.id?{...x,[k]:v}:x)})} />)}
      </Entry>)}
      <button className="add-entry" onClick={()=>change({...p,balances:[...p.balances,{id:crypto.randomUUID(),course_id:'',category:'combined',conducted:'0',attended:'0',excused:'0',cutoff_on:'',source:''}]})}><Icon name="plus" />Add opening balance</button>
    </>}
    {step===7&&<div className="wizard-review">
      <section><h3>Semester</h3><dl className="fact-list">
        <div><dt>Name</dt><dd>{p.semester.name||'Unnamed semester'}</dd></div>
        <div><dt>Academic year</dt><dd>{p.semester.academic_year||'Not set'}</dd></div>
        <div><dt>Teaching dates</dt><dd>{reviewDate(p.semester.starts_on)} to {reviewDate(p.semester.ends_on)}</dd></div>
        <div><dt>Timezone</dt><dd>{p.semester.timezone}</dd></div>
        <div><dt>Working weekdays</dt><dd>{p.semester.working_weekdays.map(n=>days[n-1]).join(', ')||'None selected'}</dd></div>
        <div><dt>Academic identity</dt><dd>{[p.semester.institution,p.semester.program,...Object.values(p.identity)].filter(Boolean).join(' · ')||'Not supplied'}</dd></div>
      </dl></section>
      <section><h3>Exceptions</h3>{p.exceptions.length?<table>
        <thead><tr><th scope="col">Exception</th><th scope="col">Dates</th><th scope="col">Teaching</th></tr></thead>
        <tbody>{p.exceptions.map(e=><tr key={e.id}>
          <td><strong>{e.name||'Unnamed exception'}</strong><small>{optionNames[e.category]} · {e.course_id?courseName(e.course_id):'All courses'} · {e.batch||'All batches'}</small></td>
          <td>{reviewDate(e.starts_on)} to {reviewDate(e.ends_on)}<small>{e.weekdays.length?e.weekdays.map(n=>days[n-1]).join(', '):'Every date in range'}</small></td>
          <td>{e.teaching_suspended?'Suspended':'Allowed'}</td>
        </tr>)}</tbody></table>:<p>No exceptions</p>}</section>
      <section><h3>Courses</h3>{p.courses.length?<table>
        <thead><tr><th scope="col">Course</th><th scope="col">Delivery</th><th scope="col" className="num">Requirement</th></tr></thead>
        <tbody>{p.courses.map(c=><tr key={c.id}>
          <td><strong>{c.name||'Unnamed course'}</strong><small>{c.code||'No code'} · {c.credits?c.credits+' credits':'Credits not supplied'} · {c.instructor||'Instructor not supplied'}</small></td>
          <td>{optionNames[c.delivery_type]}<small>{c.separate_attendance?'Theory and practical tracked separately':'One attendance total'}</small></td>
          <td className="num">{c.threshold_bps/100}%</td>
        </tr>)}</tbody></table>:<p>No courses</p>}</section>
      <section><h3>Attendance rules</h3><dl className="fact-list">
        <div><dt>Double periods</dt><dd>{optionNames[p.policy.counting_unit]}</dd></div>
        <div><dt>Excused absences</dt><dd>{optionNames[p.policy.excused_handling]}</dd></div>
        <div><dt>Rounding</dt><dd>For display only</dd></div>
      </dl></section>
      <section><h3>Opening attendance</h3>{p.balances.length?<table>
        <thead><tr><th scope="col">Course</th><th scope="col">Counted through</th><th scope="col" className="num">Attended</th></tr></thead>
        <tbody>{p.balances.map(b=><tr key={b.id}>
          <td><strong>{courseName(b.course_id)}</strong><small>{[optionNames[b.category],b.source].filter(Boolean).join(' · ')}</small></td>
          <td>{reviewDate(b.cutoff_on)}</td>
          <td className="num">{b.attended} of {b.conducted}<small>{b.excused} excused</small></td>
        </tr>)}</tbody></table>:<p>No opening balances</p>}</section>
      <section>
        <label className="check"><input type="checkbox" checked={setActive} onChange={e=>{setSetActive(e.target.checked);publishPending.current=null;}} />Use this semester as my active workspace</label>
        <p>Finish saves the reviewed subjects, exceptions, policies and balances together. Existing records are updated without changing their semester.</p>
        <button onClick={()=>{setIssues(onboardingIssues(p));setMessage(onboardingIssues(p).length?'Resolve the issues before completing setup.':'Review passed. Finish publishes the saved configuration.');}}>Validate review</button>
      </section>
    </div>}
    {/* Results sit beside the buttons that cause them, so they are in view on a phone. */}
    <div className="wizard-footer">
      {issues.length>0&&<ul role="alert">{issues.map((i,n)=><li key={n}>Step {i.step}: {i.message}</li>)}</ul>}
      {error&&<p role="alert" className="notice">{error}</p>}
      <p role="status" aria-live="polite" className="hint">{message}</p>
      <div className="wizard-actions">
        <div className="inline-actions">
          {step>1&&<button onClick={()=>move(step-1)}>Back</button>}
          <button onClick={()=>save()}>Save draft</button>
          {step<7?<button className="primary" onClick={()=>move(step+1)}>Next</button>:<button className="primary" onClick={finish}>Finish setup</button>}
        </div>
        <button className="plain" onClick={discardAndReload}>Discard draft and reload</button>
      </div>
    </div>
    </fieldset>
    </div>
  </section>;
}
