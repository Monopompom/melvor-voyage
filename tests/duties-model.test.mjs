import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DUTY_IDS, DUTIES, jobIdOf, dutyOfJob, worksIn, rankOf, TOP_RANK, qualifyFallback, dutyRefusal, dutiesIn, dutyWait } from '../src/duties-model.mjs';

test('duties: five, each a Worker Folks job id', () => {
  assert.deepEqual(DUTY_IDS, ['cook', 'navigator', 'lookout', 'gunner', 'bosun']);
  assert.equal(jobIdOf('cook'), 'voyage:Duty_Cook');
  for (const d of DUTY_IDS) { assert.match(jobIdOf(d), /^voyage:Duty_[A-Z][a-z]+$/); assert.equal(dutyOfJob(jobIdOf(d)), d); }
  assert.equal(dutyOfJob('voyage:Courier'), undefined);
  assert.equal(jobIdOf('captain'), undefined);
});

test('duties: the Lookout and the Gunner work on the big ship only', () => {
  for (const d of ['cook', 'navigator', 'bosun']) assert.ok(worksIn(d, 'dinghy') && worksIn(d, 'galleon'), d);
  for (const d of ['lookout', 'gunner']) assert.ok(!worksIn(d, 'longboat') && worksIn(d, 'brig'), d);
  assert.ok(!worksIn('cook', 'raft'));
  assert.ok(DUTIES.gunner.big && !DUTIES.cook.big);
});

test('duties: one figure per rank, mastery 99 one rank up', () => {
  assert.equal(rankOf('Newbie', 1), 0);
  assert.equal(rankOf('Junior', 98), 1);
  assert.equal(rankOf('Junior', 99), 2);
  assert.equal(rankOf('Middle'), 2);
  assert.equal(rankOf('Senior'), 3);
  assert.equal(rankOf('Senior', 99), TOP_RANK, 'a Master at 99 works as a Foreman');
  assert.equal(rankOf('Expert', 99), TOP_RANK);
  assert.equal(rankOf('Elder'), 0);
});

test('duties: the fallback qualification follows Worker Folks\' table', () => {
  assert.deepEqual(qualifyFallback('Newbie', 1, 10), { ok: true, needs: 10 });
  assert.deepEqual(qualifyFallback('Expert', 1, 89), { ok: false, needs: 90 });
  assert.deepEqual(qualifyFallback('Expert', 50, 70), { ok: true, needs: 70 }, 'mastery 50 takes a tier off');
  assert.equal(qualifyFallback('Newbie', 99, 9).ok, false, 'never below a Trainee\'s');
});

test('duties: who may take one', () => {
  const crew = { travel: 'with' };
  assert.equal(dutyRefusal({ folk: crew, duty: 'cook' }), '');
  assert.equal(dutyRefusal({ folk: crew, duty: 'cook', qual: { ok: false, needs: 50 } }), 'qualify');
  assert.equal(dutyRefusal({ folk: { travel: 'idle' }, duty: 'cook' }), 'notCrew');
  assert.equal(dutyRefusal({ folk: crew, duty: 'cook', underWay: true }), 'underway');
  assert.equal(dutyRefusal({ folk: { ...crew, status: 'strike' }, duty: 'cook' }), 'strike');
  assert.equal(dutyRefusal({ folk: { ...crew, status: 'cooldown' }, duty: 'cook' }), 'cooldown');
  assert.equal(dutyRefusal({ folk: { ...crew, status: 'debt' }, duty: 'cook' }), '');
  assert.equal(dutyRefusal({ folk: { travel: 'with', elder: true }, duty: 'cook' }), 'elder');
  assert.equal(dutyRefusal({ folk: crew, duty: 'admiral' }), 'unknown');
});

test('duties: what a vessel sails with, one Folk a duty, working Folks only', () => {
  const crew = [
    { name: 'Ingrid', tier: 'Middle', mastery: 10, duty: 'cook', working: true },
    { name: 'Bo', tier: 'Expert', mastery: 99, duty: 'cook', working: true },
    { name: 'Ash', tier: 'Expert', mastery: 1, duty: 'gunner', working: true },
    { name: 'Lu', tier: 'Junior', mastery: 1, duty: 'bosun', working: false },
    { name: 'Cy', tier: 'Junior', mastery: 1 },
  ];
  assert.deepEqual(dutiesIn(crew, 'galleon'), { duties: { cook: 2, gunner: 4 }, names: { cook: 'Ingrid', gunner: 'Ash' }, ids: {} });
  assert.deepEqual(dutiesIn(crew, 'dinghy').duties, { cook: 2 }, 'no Gunner in the small boat');
  assert.deepEqual(dutiesIn([{ id: 'a', name: 'A', tier: 'Newbie', duty: 'bosun', working: true }], 'brig'), { duties: { bosun: 0 }, names: { bosun: 'A' }, ids: { bosun: 'a' } });
  assert.deepEqual(dutiesIn(undefined, 'brig'), { duties: {}, names: {}, ids: {} });
});

test('duties: a duty learns only while you sail with it', () => {
  assert.equal(dutyWait({ duty: 'cook', sailing: true, aboard: true, hull: 'dinghy' }), '');
  assert.equal(dutyWait({ duty: 'cook', sailing: false, aboard: true, hull: 'dinghy' }), 'port');
  assert.equal(dutyWait({ duty: 'cook', sailing: true, aboard: false }), 'ashore');
  assert.equal(dutyWait({ duty: 'gunner', sailing: true, aboard: true, hull: 'longboat' }), 'otherVessel');
});
