
import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const db = new PGlite();
const migrationDir = 'supabase/migrations/';
const typeFile = 'src/types/database.generated.ts';
try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key, email text unique, raw_user_meta_data jsonb, created_at timestamptz default now());
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id), not_after timestamptz);
    create function auth.jwt() returns jsonb language sql as 'select null::jsonb';
    create function auth.uid() returns uuid language sql as 'select null::uuid';
  `);
  const migrations = [];
  for (const name of (await readdir(migrationDir)).filter(name => name.endsWith('.sql')).sort()) {
    const sql = await readFile(migrationDir + name, 'utf8');
    await db.exec(sql);
    migrations.push({ name, sha256: createHash('sha256').update(sql).digest('hex') });
  }
  const provenancePath = 'src/types/database.provenance.json';
  const { projectRef, ...previous } = JSON.parse(await readFile(provenancePath, 'utf8'));
  const hostedBaseline = previous.hostedBaseline ?? previous;
  for (const [index, record] of hostedBaseline.migrations.entries()) {
    if (record.sha256 !== migrations[index]?.sha256 || record.name !== migrations[index]?.name) {
      throw new Error('Hosted baseline changed. Regenerate the types from Supabase.');
    }
  }

  let types = await readFile(typeFile, 'utf8');
  for (const table of ['lecture_occurrences', 'timetable_rules']) {
    const { rows } = await db.query(`
      select column_name as name,data_type as type,is_nullable='YES' as nullable,column_default is not null as defaulted
      from information_schema.columns where table_schema='public' and table_name=$1 order by column_name
    `, [table]);
    const nativeTypes = { uuid: 'string', text: 'string', date: 'string', 'time without time zone': 'string',
      'timestamp with time zone': 'string', integer: 'number', smallint: 'number', boolean: 'boolean' };
    const section = (mode) => '        '+mode+': {\n'+rows.map(column => {
      const type = nativeTypes[column.type];
      if (!type) throw new Error('Unsupported schema type: '+column.type);
      const optional = mode==='Update' || (mode==='Insert' && (column.nullable || column.defaulted));
      return '          '+column.name+(optional?'?':'')+': '+type+(column.nullable?' | null':'');
    }).join('\n')+'\n        }\n';
    const marker = '      '+table+': {\n';
    const start = types.indexOf(marker);
    const end = types.indexOf('        Relationships:', start);
    types = types.slice(0, start)+marker+section('Row')+section('Insert')+section('Update')+types.slice(end);
  }

  const { rows: [fk] } = await db.query(`
    select conname as name, confrelid::regclass::text as relation,
      array(select attname from unnest(conkey) with ordinality k(id,pos)
        join pg_attribute on attrelid=conrelid and attnum=id order by pos) as columns,
      array(select attname from unnest(confkey) with ordinality k(id,pos)
        join pg_attribute on attrelid=confrelid and attnum=id order by pos) as references
    from pg_constraint where conname='lecture_policy_fk'
  `);
  const lectureStart = types.indexOf('      lecture_occurrences: {');
  const lectureEnd = types.indexOf('      onboarding_drafts: {', lectureStart);
  if (!types.slice(lectureStart, lectureEnd).includes(fk.name)) {
    types = types.slice(0, lectureEnd).replace(/        \]\n      }\n$/, `          {
            foreignKeyName: "${fk.name}"
            columns: ${JSON.stringify(fk.columns).replaceAll(',', ', ')}
            isOneToOne: false
            referencedRelation: "${fk.relation}"
            referencedColumns: ${JSON.stringify(fk.references).replaceAll(',', ', ')}
          },
        ]
      }
`) + types.slice(lectureEnd);
  }
  const { rows: [rpc] } = await db.query(`
    select proname as name,proargnames as names,proargtypes[0]::regtype::text as first,
      proargtypes[1]::regtype::text as second,prorettype::regtype::text as result
    from pg_proc where pronamespace='public'::regnamespace and proname='academic_schedule_write'
  `);
  const scalars = { uuid: 'string', jsonb: 'Json' };
  const args = [[rpc.names[0], rpc.first], [rpc.names[1], rpc.second]]
    .sort(([a], [b]) => a.localeCompare(b)).map(([name, type]) => name+': '+scalars[type]).join('; ');
  const rpcType = '      '+rpc.name+': {\n        Args: { '+args+' }\n        Returns: '+scalars[rpc.result]+'\n      }\n';
  if (!types.includes(rpcType)) types = types.replace('    Functions: {\n', '    Functions: {\n'+rpcType);
  await writeFile(typeFile, types);
  await writeFile(provenancePath, JSON.stringify({
    projectRef, generatedAt: new Date().toISOString(),
    generator: 'Hosted baseline plus local PostgreSQL catalog for timetable, lecture and schedule RPC changes',
    hostedBaseline, migrations,
  }, null, 2)+'\n');
  console.log('Regenerated scheduling database types from migrated local PostgreSQL.');
} finally {
  await db.close();
}
