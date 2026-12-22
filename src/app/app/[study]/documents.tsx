'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { DocumentRecord, ExtractedRow } from '../../../contracts/study';
import { matchSubject } from '../../../domain/timetable-import';
import { providerMessages } from '../../../domain/provider-failure';
import { academicLink, Badge, days } from '../ui';
import { formNumber, formText, studyFetch, uploadDocument } from '../study-client';
import type { SubjectChoice } from './tasks';

const original = (id:string) => '/api/v1/study/documents/'+id;
const codes: Record<string,string> = {
  ...providerMessages,
  needs_vision:'This scan needs vision extraction. Configure the AI provider and retry, or use manual entry.',
  no_text:'No usable text was found. Upload a clearer or text-based copy.',
  unreadable_pdf:'The PDF could not be read. Try another copy.',
  lease_expired:'Processing was interrupted. Retry when the worker is available.',
};

function Original({ file,children }: { file:DocumentRecord; children:ReactNode }) {
  const [preview,setPreview] = useState(false);
  const [page,setPage] = useState(1);
  const [failed,setFailed] = useState(false);
  const pdf = file.mime==='application/pdf';
  function turn(next:number) { setPage(next); setFailed(false); }
  return <>
    <div className="study-actions"><a href={original(file.id)}>Download original</a>
      <button type="button" className="plain" aria-expanded={preview} onClick={()=>setPreview(value=>!value)}>{preview?'Hide original':'Preview original'}</button>
      {children}</div>
    {preview && <div className="study-original">
      {pdf&&file.pages>1&&<div className="study-actions">
        <button type="button" disabled={page===1} onClick={()=>turn(page-1)}>Previous page</button>
        <span className="hint">Page {page} of {file.pages}</span>
        <button type="button" disabled={page===file.pages} onClick={()=>turn(page+1)}>Next page</button>
      </div>}
      {failed ? <p role="status">Preview unavailable. Download the original above.</p> :
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={'Original: '+file.filename+(pdf?' · page '+page:'')} src={original(file.id)+'?preview=1&page='+page}
          onError={()=>setFailed(true)} />}
    </div>}
  </>;
}
export function Documents({ title,semester,course,kind,enabled,documents,render }: {
  title:string; semester:string; course?:string; kind:'notes'|'timetable'; enabled:boolean; documents:DocumentRecord[];
  render?:(file:DocumentRecord)=>ReactNode;
}) {
  const router = useRouter();
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState('');
  const queued = documents.some(file=>file.state==='queued');
  useEffect(()=>{
    if (!queued || !enabled) return;
    const timer = setInterval(()=>router.refresh(),8000);
    return ()=>clearInterval(timer);
  },[queued,enabled,router]);
  async function upload(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('document');
    if (!(file instanceof File) || !file.size) return;
    setBusy(true);setStatus('');
    try {
      await uploadDocument(file,semester,kind,course);
      setStatus('File uploaded. Processing is queued.');form.reset();router.refresh();
    } catch(error) {setStatus((error as Error).message);}
    finally {setBusy(false);}
  }
  async function change(file:DocumentRecord,action:'delete'|'retry') {
    if (action==='delete' && !window.confirm('Remove “'+file.filename+'” and its extracted text?')) return;
    setBusy(true);setStatus('');
    try {
      await studyFetch('study/documents',{id:file.id,action},'PATCH');
      setStatus(action==='delete'?'File removed.':'Processing queued again.');router.refresh();
    } catch(error) {setStatus((error as Error).message);}
    finally {setBusy(false);}
  }
  return <section className="card study-stack">
    <div className="section-heading"><h2>{title}</h2></div>
    {enabled ? <form className="study-stack" onSubmit={upload}>
      <label className="study-field">PDF, JPG or PNG (3 MiB, 15 PDF pages)<input type="file" name="document" accept="application/pdf,image/png,image/jpeg" required /></label>
      <div className="study-actions"><button className={kind==='timetable'?'primary':undefined} disabled={busy}>Upload {kind==='notes'?'notes':'timetable'}</button></div>
    </form> : <p>Uploads require the document worker to be configured.</p>}
    <p className="study-status" role="status">{status}</p>
    {documents.map(file=><article className="study-document" key={file.id}>
      <div className="study-document-title"><h3>{file.filename}</h3><Badge tone={file.state==='failed'?'warning':file.state==='ready'?'positive':'neutral'}>
        {file.activated_at?'Activated':file.state==='queued'?'Processing':file.state==='failed'?'Needs attention':'Ready'}</Badge></div>
      {file.error_code&&<p role="status">{codes[file.error_code] ?? 'The document needs attention.'}</p>}
      {file.state==='ready'&&kind==='notes'&&<p className="hint">{file.indexed_pages ?? file.pages} {(file.indexed_pages ?? file.pages)===1?'page':'pages'} indexed.
        {' '+(file.warning ?? '')}</p>}
      <Original file={file}>
        {file.state==='failed'&&enabled&&<button type="button" className="plain" disabled={busy} onClick={()=>change(file,'retry')}>Retry processing</button>}
        <button type="button" className="plain" disabled={busy} onClick={()=>change(file,'delete')}>Remove file</button>
      </Original>
      {render?.(file)}
    </article>)}
    {queued&&<div className="study-actions"><button type="button" onClick={()=>router.refresh()}>Refresh processing status</button></div>}
  </section>;
}
function Review({ file,courses,semester,first,last,batch }: {
  file:DocumentRecord; courses:SubjectChoice[]; semester:string; first:string; last:string; batch:string|null;
}) {
  const [rows,setRows] = useState<(ExtractedRow & { key:string })[]>(()=>(file.extraction?.rows ?? [])
    .map((row,index)=>({...row,key:String(index)})));
  const [status,setStatus] = useState('');
  const [pending,setPending] = useState(false);
  async function activate(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);setStatus('');
    try {
      await studyFetch('study',{operation:'activate',semester_id:semester,document:file.id,rows:rows.map(({key})=>({
        course_id:formText(data,key+'-course'),weekday:formNumber(data,key+'-weekday'),
        local_start:formText(data,key+'-start'),local_end:formText(data,key+'-end'),
        lecture_type:formText(data,key+'-kind'),batch:formText(data,key+'-batch'),room:formText(data,key+'-room'),
        teacher:'',periods:formNumber(data,key+'-periods'),cadence:formNumber(data,key+'-cadence'),effective_on:formText(data,'effective'),
      }))});
      window.location.assign(academicLink('/app/timetable',semester,{date:formText(data,'effective'),imported:'1'}));
    } catch(error) {setStatus((error as Error).message);}
    finally {setPending(false);}
  }
  if (first>last) return <p>This semester has ended. Choose an active semester to schedule classes.</p>;
  return <form className="study-stack study-review" onSubmit={activate}>
    <h3>Review extracted classes</h3>
    {file.extraction?.warning&&<p className="notice study-notice caution">{file.extraction.warning}</p>}
    {batch&&<p>Semester lab batch is <strong>{batch}</strong>. Check which rows apply to you.</p>}
    <label className="study-field short">Effective from<input type="date" name="effective" min={first} max={last} defaultValue={first} required /></label>
    {rows.map((row,index)=>{
      const course = matchSubject(row.subject,courses);
      const mismatch = batch && row.batch && batch.toLowerCase()!==row.batch.toLowerCase();
      const checks = [
        !course&&'Check the subject match',
        (!row.local_start||!row.local_end||row.local_start>=row.local_end)&&'Check the extracted start and end times',
        !row.batch&&'Confirm whether this class applies to a specific batch',
        mismatch&&'Extracted batch differs from your semester batch',
        ...row.issues,
      ].filter(Boolean);
      return <fieldset className="study-form study-fieldset thirds" key={row.key}><legend>Class {index+1}{row.subject?' · '+row.subject:''}</legend>
        {checks.length>0&&<ul className="study-checks study-wide">{checks.map((check,index)=><li key={index}>{check}</li>)}</ul>}
        <label>Subject<select name={row.key+'-course'} defaultValue={course} required><option value="">Choose a subject</option>
          {courses.map(item=><option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
        <label>Weekday<select name={row.key+'-weekday'} defaultValue={row.weekday ?? ''} required><option value="">Choose a day</option>
          {days.map((day,i)=><option key={day} value={i+1}>{day}</option>)}</select></label>
        <label>Start<input type="time" name={row.key+'-start'} defaultValue={row.local_start ?? ''} required /></label>
        <label>End<input type="time" name={row.key+'-end'} defaultValue={row.local_end ?? ''} required /></label>
        <label>Class type<select name={row.key+'-kind'} defaultValue={row.lecture_type ?? ''} required>
          <option value="">Choose a type</option><option value="theory">Lecture</option><option value="practical">Practical</option></select></label>
        <label>Batch<input name={row.key+'-batch'} maxLength={120} defaultValue={row.batch ?? ''} /></label>
        <label>Room<input name={row.key+'-room'} maxLength={120} defaultValue={row.room ?? ''} /></label>
        <label>Periods<input name={row.key+'-periods'} type="number" min="1" max="24" defaultValue="1" required /></label>
        <label>Recurrence<select name={row.key+'-cadence'}><option value="1">Every week</option><option value="2">Alternating weeks</option></select></label>
        <div className="study-wide study-actions"><button type="button" className="plain" onClick={()=>setRows(items=>items.filter(item=>item.key!==row.key))}>Remove class</button></div>
      </fieldset>;
    })}
    <div className="study-actions"><button type="button" disabled={rows.length===25} onClick={()=>setRows(items=>[...items,
      {key:crypto.randomUUID(),subject:'',weekday:null,local_start:null,local_end:null,lecture_type:null,batch:null,room:null,issues:[]}])}>Add another row</button></div>
    {rows.length>0&&<><label className="study-check"><input type="checkbox" required /> I reviewed these classes and want to add them to the timetable.</label>
      <div className="study-actions"><button className="primary" disabled={pending}>Activate timetable</button></div></>}
    <p className="study-status" role="status">{status}</p>
  </form>;
}
export function TimetableImport({ semester,courses,documents,enabled,first,last,batch }: {
  semester:string; courses:SubjectChoice[]; documents:DocumentRecord[]; enabled:boolean; first:string; last:string; batch:string|null;
}) {
  return <div className="study-stack">
    <Documents title="Upload timetable" kind="timetable" semester={semester} enabled={enabled} documents={documents}
      render={file=>file.state==='ready' && !file.activated_at && <Review file={file} courses={courses} semester={semester}
        first={first} last={last} batch={batch} />} />
    <p className="study-after"><Link href={academicLink('/app/timetable',semester)}>Open manual timetable</Link></p>
  </div>;
}
