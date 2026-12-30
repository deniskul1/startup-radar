import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, unsupported } from '../lib/ai.js';
const p = { name: 'Sam', graduates: 'May 2029', skills: ['Python'], resume: 'Built X with 1000+ users in React', projects: [] };
const co = level => ({ name: 'Acme', about: 'Robots', founders: [], amount: '$5M', stage: 'Seed', jobs: level ? [{ title: 'SWE', level, software: true, url: 'u' }] : [] });
test('asks for the right thing at each kind of company', () => {
  assert.match(buildPrompt(co('intern'), p).user, /Apply for the open internship "SWE"/);
  assert.match(buildPrompt(co('junior'), p).user, /graduates in May 2029 and cannot take it/);
  assert.match(buildPrompt(co(), p).user, /Do not claim to have seen a posting/);
});
test('flags invented numbers and skills, not real ones', () => {
  const c = co('intern'), { facts } = buildPrompt(c, p, 'We use Rust. 40 robots.');
  assert.deepEqual(unsupported('I built X in React and Python for 1,000+ users. Your 40 robots. 15 minute call in May 2029?', c, p, facts), []);
  assert.deepEqual(unsupported('I cut costs 37% using Rust', c, p, facts), ['the number 37', "Rust, which isn't on your resume"]);
});
test('a project switched off is never used', async () => {
  const { pickProject } = await import('../public/draft.js');
  const q = { ...p, projects: [{ name: 'Old', line: 'o', keywords: ['robot'], off: true }, { name: 'New', line: 'n', keywords: [] }] };
  assert.equal(pickProject(co('intern'), q, null).name, 'New');
  assert.match(buildPrompt(co('intern'), q).user, /Do not mention or draw on these projects: Old/);
});
