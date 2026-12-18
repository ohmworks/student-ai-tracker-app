import {readFile} from 'node:fs/promises';
const token=process.env.SUPABASE_ACCESS_TOKEN,url=process.env.NEXT_PUBLIC_SUPABASE_URL;
if(!token||!url)throw new Error('Missing management configuration');
const ref=new URL(url).hostname.split('.')[0],endpoint=`https://api.supabase.com/v1/projects/${ref}/database/query`;
const run=async(query)=>{const r=await fetch(endpoint,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({query})});if(!r.ok){const result=await r.json();throw new Error(`SQL verification ${r.status}: ${result.message??'failed'}`);}return r.json();};
const existing=await run("select count(*)::int n from auth.users where id in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002')");
if(existing[0].n!==0)throw new Error('Fixture identities already exist; refusing to touch them');
for(const name of ['database-isolation.sql','database-accounts.sql','database-onboarding.sql']){
 await run(await readFile('tests/'+name,'utf8'));console.log(JSON.stringify({suite:name,passed:true,rolledBack:true}));
}
