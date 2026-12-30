import test from 'node:test';
import assert from 'node:assert/strict';
import { nameFromHeadline, money, stage, country, locate } from '../lib/text.js';
import { classify, minYears } from '../lib/classify.js';
import { boardsIn, sameCompany } from '../lib/jobs.js';
import { merge } from '../lib/funding.js';

test('company names come out of headlines', () => {
  const cases = {
    'Healthcare AI startup Ellipsis Health raises $70M for its Sage care manager': 'Ellipsis Health',
    'Goodfire, one of OpenAI’s safety auditors, raises $200M at $2.1B valuation': 'Goodfire',
    'Canadian-led Loombotic nabs $5 million USD to automate wire harness manufacturing': 'Loombotic',
    'BANNER RIDGE Raises $3M Seed': 'Banner Ridge',
    'Former SpaceX welder raises $4.5M': null,
    'LeonaBio swaps CEOs and raises $81M': null,
    'Edmonton housing tech company raises $6.5 million Series A round': null,
    'After 8 years bootstrapped, Foo raises $9M': null,
  };
  for (const [h, want] of Object.entries(cases)) assert.equal(nameFromHeadline(h), want, h);
});
test('money', () => {
  assert.deepEqual(money('raises $6.5-million Series A', 'C$'), { usd: 4680000, label: 'C$6.5M' });
  assert.equal(money('nabs $5 million USD', 'C$').label, '$5M');
  assert.equal(money('raises €1.68M').label, '€1.7M');
  assert.equal(money('$104M').usd, 104e6);
  assert.equal(money('150+ customers'), null);
});
test('stage and place', () => {
  assert.equal(stage('Raises $2M Pre-Seed'), 'Pre-seed'); assert.equal(stage('a Series A round'), 'Series A');
  for (const [p, c] of [['Austin, Texas', 'US'], ['Toronto', 'CA'], ['Vancouver, BC', 'CA'], ['London', 'XX'], ['San Francisco, CA, US', 'US'], ['Bengaluru, India', 'XX'], ['New Mexico', 'US'], ['Mexico City', 'XX'], ['Remote', null], ['Indianapolis', 'US'], ['Indianapolis, IN', 'US'], ['Noida, UP, IN', 'XX'], ['Berlin, DE', 'XX'], ['Wilmington, DE', 'US']]) assert.equal(country(p), c, p);
  assert.equal(locate('Boston-based Quantivly is').place, 'Boston');
  assert.equal(locate('SAN MATEO, Calif., Dec. 10, 2026 /PRNewswire/ -- Sono').place, 'San Mateo, Calif.');
});
test('job levels', () => {
  const lv = (title, text, x) => { const r = classify({ title, text, ...x }); return `${r.tech ? 'tech' : 'other'}/${r.level}`; };
  assert.equal(lv('Software Engineering Intern (Summer 2027)'), 'tech/intern');
  assert.equal(lv('Internal Tools Engineer', '5+ years of experience'), 'tech/experienced');
  assert.equal(lv('Marketing Intern'), 'other/intern');
  assert.equal(lv('Software Engineer, New Grad'), 'tech/junior');
  assert.equal(lv('Software Engineer', '0-1 years of experience'), 'tech/junior');
  assert.equal(lv('Software Engineer', 'This is not a new grad role.'), 'tech/possible');
  assert.equal(lv('Software Engineer II'), 'tech/experienced');
  assert.equal(lv('Senior Software Engineer', 'new grads welcome'), 'tech/experienced');
  assert.equal(lv('Full Stack Engineer', '', { minExperience: 'Any (new grads ok)' }), 'tech/junior');
  assert.equal(lv('Full Stack Engineer', '', { minExperience: '6+ years' }), 'tech/experienced');
  assert.equal(lv('AI Account Executive'), 'other/possible');
  assert.equal(lv('Manufacturing Engineer I-II', '5+ years of experience'), 'tech/experienced');
  assert.equal(classify({ title: 'Mechanical Engineering Intern' }).software, false);
  assert.equal(classify({ title: 'Flight Software Engineering Intern' }).software, true);
  assert.equal(classify({ title: 'Founding Engineer' }).software, true);
  assert.equal(minYears('founded 5 years ago with experience'), null);
});
test('boards are found, and same-name companies are not mixed up', () => {
  assert.deepEqual(boardsIn('<a href="https://jobs.ashbyhq.com/pickle/123">'), [{ kind: 'ashby', slug: 'pickle' }]);
  assert.deepEqual(boardsIn('src="https://boards.greenhouse.io/embed/job_board/js?for=acme"'), [{ kind: 'greenhouse', slug: 'acme' }]);
  const c = { name: 'Pickle', about: 'Pickle develops a personal AI agent that carries out tasks on a user’s behalf', founders: ['Chris Kang'] };
  assert.equal(sameCompany(c, 'Pickle is a peer-to-peer clothing rental marketplace in New York'), false);
  assert.equal(sameCompany(c, 'Pickle was started by Chris Kang'), true);
  assert.equal(sameCompany({ name: 'Marble', about: 'Marble, an AI operating system that automates inventory, purchasing, and labor for restaurants' }, 'Marble creates hard tech companies for the New Climate Era, across energy, industry and resilience'), false);
  assert.equal(sameCompany({ name: 'Preload', about: 'The physical intelligence layer for surgery' }, 'Preload is hiring a CAD Drafter. Some physical work with concrete tanks'), false);
  const extend = { name: 'Extend', website: 'https://paywithextend.com/', about: 'Extend, a virtual card platform that lets businesses issue and manage cards' };
  assert.equal(sameCompany(extend, 'Extend https://extend.app is a document processing cloud. Issue cards'), false);
  assert.equal(sameCompany(extend, 'Extend helps businesses issue virtual cards. paywithextend.com'), true);
});
test('merge joins one round and keeps the newer of two', () => {
  const r = (o) => ({ name: 'Acme', founders: [], about: '', date: new Date('2026-12-10'), usd: 5e6, amount: '$5M', source: 'A', url: 'a', ...o });
  const [a] = merge([r(), r({ source: 'B', date: new Date('2026-12-08'), usd: 5.2e6 })]);
  assert.equal(a.sources.length, 2); assert.equal(a.date.getUTCDate(), 8);
  const [b] = merge([r(), r({ source: 'B', date: new Date('2026-12-20'), usd: 5e7, amount: '$50M' })]);
  assert.equal(b.amount, '$50M');
});
