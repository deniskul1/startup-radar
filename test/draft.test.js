import test from 'node:test';
import assert from 'node:assert/strict';
import { draft, pickRole } from '../public/draft.js';
import { skillsIn } from '../lib/skills.js';
const p = { name: 'Sam', school: 'a student', graduates: 'May 2029', skills: ['Python', 'React'], projects: [{ name: 'Web', line: 'WEBLINE', keywords: ['web'] }, { name: 'Robo', line: 'ROBOLINE', keywords: ['robot'] }] };
const job = (title, level, skills = [], software = true) => ({ title, level, skills, software });
const co = o => ({ name: 'Acme', about: 'Robots for farms', founders: ['Ana Diaz'], amount: '$5M', stage: 'Seed', jobs: [], ...o });
test('applies to internships, asks for one when the role is for graduates', () => {
  assert.match(draft(co({ jobs: [job('SWE Intern', 'intern')] }), p), /I'd like to apply for your SWE Intern role/);
  const d = draft(co({ jobs: [job('Engineer, New Grad', 'junior')] }), p);
  assert.match(d, /I graduate in May 2029, so would you consider an intern/); assert.doesNotMatch(d, /like to apply/);
});
test('uses the closest project and only skills in both places', () => {
  const d = draft(co({ jobs: [job('SWE Intern', 'intern', ['Python', 'Rust'])] }), p);
  assert.match(d, /ROBOLINE Your posting mentions Python, which I also use/); assert.doesNotMatch(d, /Rust|WEBLINE/);
});
test('never writes about senior or hardware roles, and survives an empty profile', () => {
  assert.equal(pickRole(co({ jobs: [job('Staff SWE', 'experienced'), job('ME Intern', 'intern', [], false)] }), p), null);
  assert.match(draft(co({ founders: [] }), {}), /\[founder name\][\s\S]*\[your name\]/);
});
test('skills are read without false hits', () => {
  assert.deepEqual(skillsIn('Python, Go, and React. Go above and beyond.'), ['Python', 'Go', 'React']);
  assert.deepEqual(skillsIn('You go to market and react fast. Java Script'), ['Java']);
  assert.deepEqual(skillsIn('JavaScript only, Postgres'), ['JavaScript', 'PostgreSQL']);
});
