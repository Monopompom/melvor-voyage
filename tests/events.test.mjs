// The stowaway live, against stubs of the game and of Worker Folks: it stays aboard until its question is answered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as EM from '../src/events-model.mjs';
import { install } from '../src/events.mjs';

function setup(stow) {
  const said = [];
  const hired = [];
  const opened = [];
  let waiting;
  globalThis.getLangString = (key) => key;
  globalThis.templateLangString = (key, vars) => `${key} ${vars.name ?? ''}`.trim();
  globalThis.Swal = { getConfirmButton() {} };
  globalThis.SwalLocale = { fire: (o) => new Promise((answer) => { opened.push({ title: o.title, answer }); }) };
  globalThis.game = {
    _isInOnlineLoop: true,
    gp: { amount: 1e6, media: '' },
    notifications: { createInfoNotification: (_, text) => said.push(text), createErrorNotification: (_, text) => said.push(text) },
  };
  const skill = { record: { events: stow === undefined ? {} : { stow } }, renderQueue: {} };
  const state = {
    voyageSkill: () => skill, onSettingsChange() {}, active: () => true, folksGuarded: true,
    folksApi: () => ({ version: 14, hirePrice: () => 1000, canHire: () => ({ ok: true }), folks: () => [], hire: (_, o) => { hired.push(o.name); return { folk: {}, price: 200 }; } }),
    whenNoModal: (fn) => { waiting = fn; },
    position: () => ({ q: 0, r: 0 }), recordAt: () => ({ cls: 'grass' }),
  };
  const mark = { gp: () => '', name: (x) => x };
  const api = install({ getResourceUrl: (x) => x }, { state, EM, shipModel: { isSea: () => false, isPort: () => false }, helpLayout: { mark, marked: () => '', waysHtml: () => '', msgHtml: () => '', MSG_IMAGE: {} }, shortNumber: String, log() {} });
  const second = () => { for (let i = 0; i < 20; i++) api.tick(); };
  return { api, skill, said, hired, opened, second, show: () => { const fn = waiting; waiting = undefined; fn(); }, isWaiting: () => waiting !== undefined, answer: async (isConfirmed) => { opened.at(-1).answer({ isConfirmed }); await new Promise((r) => setTimeout(r, 0)); } };
}

test('found while away: it stays aboard on land while its question waits, and can be hired then', async () => {
  const g = setup({ name: 'Joe', ask: true, v: 'ship' });
  g.second();
  assert.ok(g.isWaiting(), 'the question waits for other popups');
  g.second();
  g.second();
  assert.equal(g.api.stowaway()?.name, 'Joe', 'still aboard');
  assert.equal(EM.cleanEvents(g.skill.record.events).stow.ask, true, 'a reload would ask again');
  g.show();
  g.second();
  assert.equal(g.api.stowaway()?.name, 'Joe', 'and while it is open');
  await g.answer(true);
  assert.deepEqual(g.hired, ['Joe']);
  assert.equal(g.opened.length, 1, 'asked once');
});

test('Not now: it goes ashore on the next land, after the answer', async () => {
  const g = setup({ name: 'Joe', ask: true });
  g.second();
  g.show();
  await g.answer(false);
  assert.equal(g.api.stowaway()?.name, 'Joe');
  g.second();
  assert.equal(g.api.stowaway(), undefined);
  assert.ok(g.said.includes('MOD_VOY_STOW_LEFT Joe'));
  assert.deepEqual(g.hired, []);
});

test('a Hire with nobody left to hire says so', async () => {
  const g = setup({ name: 'Joe', ask: true });
  g.second();
  g.show();
  g.skill.record.events.stow = null;
  await g.answer(true);
  assert.deepEqual(g.hired, []);
  assert.deepEqual(g.said, ['MOD_VOY_STOW_NO_HIRE Joe']);
  assert.equal(g.api.hire(), false);
  assert.equal(g.said.length, 2);
});
