'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { SourceReference, TutorTurn } from '../../../contracts/study';
import { Badge, Empty } from '../ui';
import { uploadDocument } from '../study-client';

type AnswerEvent = { delta?:string; sources?:SourceReference[]; grounded?:boolean; error?:string; done?:boolean };
function Answer({ answer, grounded, sources }: { answer:string; grounded:boolean; sources:SourceReference[] }) {
  return <>
    <Badge tone={grounded && sources.length?'accent':'neutral'}>
      {grounded ? sources.length?'From your notes':'Notes didn’t contain enough evidence' : 'General explanation'}
    </Badge>
    <p className="study-answer">{answer}</p>
    {sources.length>0&&<ol className="study-sources" aria-label="Document references">{sources.map(ref=><li key={ref.id+':'+ref.page}>
      <a href={'/api/v1/study/documents/'+ref.id+'?preview=1&page='+ref.page} target="_blank" rel="noreferrer">{ref.name} · page {ref.page}</a></li>)}</ol>}
  </>;
}

export function Tutor({ semester, course, enabled, uploads, provider, turns }: {
  semester:string; course:string; enabled:boolean; uploads:boolean; provider:{ name:string; model:string }|null; turns:TutorTurn[];
}) {
  const router = useRouter();
  const [pending,setPending] = useState(false);
  const [text,setText] = useState('');
  const [streaming,setStreaming] = useState('');
  const [status,setStatus] = useState('');
  const [current,setCurrent] = useState<{ question:string; answer:string; grounded:boolean; sources:SourceReference[]; id:string }|null>(null);
  async function ask(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const question = text.trim();
    if (!question) return;
    setPending(true);setCurrent(null);setStreaming('');setStatus('Working on your question…');
    const id = crypto.randomUUID();
    const evidence = data.get('evidence') === 'notes';
    try {
      const file = data.get('image');
      const image = file instanceof File && file.size ? (await uploadDocument(file,semester,'question',course)).id : null;
      const response = await fetch('/api/v1/study/tutor',{method:'POST',
        headers:{'Content-Type':'application/json','Idempotency-Key':id},
        body:JSON.stringify({course_id:course,question,mode:data.get('mode'),grounded:evidence,image})});
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error?.message ?? 'The tutor is temporarily unavailable.');
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error('The response stream was unavailable.');
      const decoder = new TextDecoder();
      let buffer = '';
      let answer = '';
      let finish:AnswerEvent|undefined;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buffer += decoder.decode(chunk.value,{stream:true});
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line) continue;
            const item = JSON.parse(line) as AnswerEvent;
            if (item.error) throw new Error(item.error);
            if (item.delta) { answer += item.delta; if (!evidence) setStreaming(answer); }
            if (item.done) finish = item;
          }
        }
      } finally { await reader.cancel().catch(()=>{}); }
      if (!finish) throw new Error('The answer was interrupted. Retry your question.');
      setCurrent({id,question,answer,grounded:evidence,sources:finish.sources ?? []});
      setText('');form.reset();setStatus('Answer ready.');router.refresh();
    } catch(error) {setStatus((error as Error).message);router.refresh();}
    finally {setPending(false);setStreaming('');}
  }
  return <section className="card study-stack">
    <div className="section-heading"><h2>Subject chat</h2>
      {enabled&&provider&&<p className="hint study-provider">Answers from <strong>{provider.name}</strong> <span className="mono">{provider.model}</span></p>}</div>
    {enabled&&turns.length===0&&!current&&!streaming&&<Empty title="No questions yet">Your questions and answers will appear here</Empty>}
    {turns.map(turn=><article className="study-turn" key={turn.id}>
      <h3>{turn.question}</h3>
      {turn.state==='ready'&&turn.answer?<Answer answer={turn.answer} grounded={turn.grounded} sources={turn.sources} />:
        <p>{turn.state==='failed'?'The answer was interrupted. You can ask again.':'Awaiting an answer'}</p>}
    </article>)}
    {current&&!turns.some(turn=>turn.id===current.id)&&<article className="study-turn">
      <h3>{current.question}</h3><Answer {...current} />
    </article>}
    {streaming&&<div className="study-turn"><Badge>General explanation</Badge><p className="study-answer">{streaming}</p></div>}
    {enabled ? <form className="study-form study-ask" onSubmit={ask}>
      <label className="study-wide">Your question<textarea value={text} onChange={event=>setText(event.target.value)}
        maxLength={3000} required rows={3} /></label>
      <label>Answer mode<select name="mode" defaultValue="steps"><option value="steps">Step by step</option>
        <option value="hints">Hints</option><option value="short">Short answer</option></select></label>
      <label>Use material<select name="evidence" defaultValue="notes"><option value="notes">Use my subject notes</option>
        <option value="general">General explanation</option></select></label>
      {uploads&&<label className="study-wide">Question image (optional)<input name="image" type="file" accept="image/jpeg,image/png" /></label>}
      <div className="study-wide study-actions"><button className="primary" disabled={pending}>Ask tutor</button></div>
    </form> : <p className="notice info study-notice">The AI tutor requires server AI and worker settings. Ask the app administrator to configure both and restart the app. You can still manage existing subject notes.</p>}
    <p className="study-status" role="status">{status}</p>
  </section>;
}
