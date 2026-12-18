import test from 'node:test';
import assert from 'node:assert/strict';
import { semesterCreate, attendancePut, errorEnvelope, timetableCreate, profilePatch } from '../src/contracts/schemas.ts';
const id='123e4567-e89b-42d3-a456-426614174000';
test('ownership injection rejected',()=>assert.equal(semesterCreate.safeParse({id,name:'Fall',starts_on:'2026-08-01',ends_on:'2026-12-01',owner_id:id}).success,false));
test('invalid semester and dates rejected',()=>{ for(const starts_on of ['2026-02-30','2027-01-01']) assert.equal(semesterCreate.safeParse({id,name:'Fall',starts_on,ends_on:'2026-12-01'}).success,false); });
test('attendance correction requires version and reason',()=>assert.equal(attendancePut.safeParse({status:'absent'}).success,false));
test('timezone and recurrence validated',()=>{ assert.equal(profilePatch.safeParse({timezone:'Moon/Base'}).success,false); assert.equal(timetableCreate.safeParse({id,course_id:id,weekday:1,local_start:'12:00',local_end:'11:00',timezone:'Asia/Kolkata',valid_from:'2026-01-01',valid_until:'2026-05-01'}).success,false); });
test('error contract stable',()=>assert.equal(errorEnvelope.safeParse({error:{code:'UNAUTHENTICATED',message:'Sign in',details:null},meta:{requestId:id}}).success,true));
