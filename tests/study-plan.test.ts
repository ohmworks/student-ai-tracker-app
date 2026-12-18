import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposePlan } from '../src/domain/study-plan.ts';
import { extractEmbeddedTimetable, matchSubject } from '../src/domain/timetable-import.ts';
import type { Task, Work } from '../src/contracts/study.ts';

test('timetable extraction flags unusual times and ambiguous subject matches',()=>{
  const result=extractEmbeddedTimetable('Monday: 09:00-10:00 CS301 | Lecture | Batch B2\nTuesday 3:10-4:10 pm Lab\nFriday 50:00-55:00');
  assert.equal(result.rows[0].subject,'CS301');
  assert.equal(result.rows[0].batch,'B2');
  assert.equal(result.rows[1].local_start,'15:10');
  assert.ok(result.rows[1].issues.includes('Confirm the start and end times.'));
  assert.equal(result.rows[2].local_start,null);
  assert.equal(matchSubject('CS 301',[{id:'a',code:'CS301',name:'Data Structures'}]),'a');
  assert.equal(matchSubject('data structures',[{id:'a',code:'CS301',name:'Data Structures'},{id:'b',code:'CS302',name:'Data Structures'}]),'');
});

test('study planner splits work, avoids class time and earlier deadlines, and reports excess effort',()=>{
  const task:Task={id:'task',course_id:'course',title:'Exam prep',status:'todo',priority:3,effort_minutes:150,kind:'exam',
    due_at:'2026-11-17T13:30:00Z',link:null,reminder_minutes:30,external_work:null,due_override:false,external_due_at:null,submission_state:null};
  const work:Work={tasks:[task],sessions:[],topics:[],busy:[{starts_at:'2026-11-17T12:00:00Z',ends_at:'2026-11-17T12:30:00Z'}]};
  const plan=proposePlan(work,{first:'2026-11-17',from:'17:00',to:'20:00',days:1,zone:'Asia/Kolkata',now:Date.parse('2026-11-16T00:00Z')});
  assert.deepEqual(plan.sessions.map(item=>[item.start,item.end,item.kind]),[
    ['2026-11-17T17:00','2026-11-17T17:30','revision'],['2026-11-17T18:00','2026-11-17T18:45','revision'],
    ['2026-11-17T18:45','2026-11-17T19:00','revision'],
  ]);
  assert.equal(plan.unscheduled[0].minutes,60);
});
