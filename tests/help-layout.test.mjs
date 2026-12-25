import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmBuy, keepFocus, mark, marked, msgHtml } from '../src/help-layout.mjs';

const tf = (key, vars) => key.replace(/\$\{(\w+)\}/g, (_, k) => vars[k]);

test('message marks: marked vars go in as HTML, the rest is escaped', () => {
  const s = marked(tf, 'Tow to ${name} <now>: ${hexes}, about ${time}', { hexes: '4 hexes & more' }, { name: mark.name('A & B'), time: mark.time('16 min') });
  assert.equal(s, 'Tow to <b>A &amp; B</b> &lt;now&gt;: 4 hexes &amp; more, about <b class="text-info">16\u00a0min</b>');
});

test('message marks: a var used twice is marked twice; no marks is plain escaping', () => {
  assert.equal(marked(tf, '${a} and ${a}', {}, { a: '<b>x</b>' }), '<b>x</b> and <b>x</b>');
  assert.equal(marked(tf, '${a} <i>', { a: '1' }), '1 &lt;i&gt;');
});

test('message marks: a price is amber, red when you cannot pay, after the GP icon', () => {
  assert.match(mark.gp('gp.png', '35,474'), /^<img class="voyage-skill-name-icon" src="gp\.png" alt=""><b class="text-warning">35,474<\/b>$/);
  assert.match(mark.gp('gp.png', '9', true), /text-danger/);
});

test('message body: always centred, however many lines', () => {
  assert.match(msgHtml(['a', 'b']), /text-center/);
  assert.match(msgHtml(['a', 'b', 'c', 'd']), /text-center/);
  assert.doesNotMatch(msgHtml(['a', 'b', 'c', 'd']), /text-left/);
});

test('message marks: the language may touch the marked names (German quotes an article after a preposition)', async () => {
  const { setMarkQuote } = await import('../src/help-layout.mjs');
  const { quoteGermanNames } = await import('../src/lang-merge.mjs');
  const de = 'Nach ${name} aufbrechen?';
  setMarkQuote((key, marks) => quoteGermanNames(key, marks));
  try {
    const s = marked((key, vars) => tf(key, vars), de, {}, { name: '<span class="t">Der unheilvolle Hafen</span>' });
    assert.equal(s, 'Nach <span class="t">„Der unheilvolle Hafen“</span> aufbrechen?');
    assert.equal(marked(tf, 'Ziel: ${name}', {}, { name: '<b>Der Hafen</b>' }), 'Ziel: <b>Der Hafen</b>');
  } finally { setMarkQuote(null); }
});

test('Chinese title breaks: between words, never before closing or after opening punctuation', async () => {
  const { breakPoints } = await import('../src/help-layout.mjs');
  assert.deepEqual(breakPoints(['停止', '你的', '小艇', '上', '的', '施工', '？']), [1, 2, 3, 4, 5]);
  assert.deepEqual(breakPoints(['出发', '前往', '恶兆', '港口', '？']), [1, 2, 3]);
  assert.deepEqual(breakPoints(['（', '船体', '）', '好']), [3]);
  assert.deepEqual(breakPoints(['一']), []);
});

test('popup menus: a pick leaves the placing to followMenus, not to Bootstrap', async () => {
  const { pickHtml } = await import('../src/help-layout.mjs');
  assert.match(pickHtml('x', 'x-label', [{ value: 'a', label: 'A' }], 'a'), /data-toggle="dropdown"[^>]* data-display="static"/);
});

test('popup menus: an open menu stands at its button, follows the scroll, closes out of view and lets go of the window', async (ctx) => {
  const { followMenus } = await import('../src/help-layout.mjs');
  const { menuPlace } = await import('../src/walk-model.mjs');
  const vars = {};
  const on = {};
  const windowOn = {};
  let hidden = 0;
  const toggle = { top: 100, getBoundingClientRect() { return { top: this.top, bottom: this.top + 40, left: 20, width: 200 }; } };
  const menu = { offsetHeight: 150, classList: { add() {}, remove() {} }, style: { setProperty: (k, v) => { vars[k] = v; } } };
  const wrap = { querySelector: (q) => (q === '.dropdown-menu' ? menu : toggle) };
  const box = {
    dataset: {}, isConnected: true, getBoundingClientRect: () => ({ top: 50, bottom: 350 }), querySelectorAll: () => [wrap],
    addEventListener: (k, fn) => { on[k] = fn; },
  };
  globalThis.window = {
    innerHeight: 400,
    jQuery: () => ({ on: (k, fn) => { on[k] = fn; }, dropdown: () => { hidden += 1; } }),
    addEventListener: (k, fn) => { windowOn[k] = fn; }, removeEventListener: (k) => { delete windowOn[k]; },
  };
  ctx.after(() => { delete globalThis.window; });
  followMenus(box, menuPlace);
  on['shown.bs.dropdown']({ target: wrap });
  assert.equal(vars['--voyage-menu-top'], '144px');
  toggle.top = 300;
  on.scroll();
  assert.equal(vars['--voyage-menu-top'], '146px'); // no room below: above the button, never over it
  toggle.top = 380;
  on.scroll();
  assert.equal(hidden, 1);
  windowOn.resize();
  assert.equal(hidden, 2);
  box.isConnected = false;
  windowOn.resize();
  assert.equal(windowOn.resize, undefined);
});

test('the keyboard keeps its button through a redraw, or gets the nearest one it can press', () => {
  const was = { document: globalThis.document, CSS: globalThis.CSS };
  class Button {
    constructor(data, disabled = false) { Object.assign(this, { data, disabled, tagName: 'BUTTON', isConnected: true, visible: true }); }
    get attributes() { return Object.entries(this.data).map(([k, value]) => ({ name: `data-${k}`, value })); }
    matches() { return this.visible; }
    focus() { document.activeElement = this; }
  }
  const root = {
    kids: [], contains: (e) => root.kids.includes(e),
    querySelectorAll: (sel) => root.kids.filter((k) => (sel.includes(':not([disabled])') ? !k.disabled : [...sel.matchAll(/\[data-([\w-]+)="([^"]*)"\]/g)].every(([, n, v]) => k.data[n] === v))),
    querySelector: (sel) => root.querySelectorAll(sel)[0],
  };
  const draw = (...list) => { for (const k of root.kids) k.isConnected = false; root.kids = list; for (const k of list) k.parentElement = root; };
  const step = (id, off) => [new Button({ act: 'dec', id }, off), new Button({ act: 'inc', id })];
  globalThis.document = { activeElement: null };
  globalThis.CSS = { escape: String };
  try {
    draw(...step('a'), ...step('b'));
    root.kids[3].focus();
    let back = keepFocus(root);
    draw(...step('a'), ...step('b'));
    back();
    assert.equal(document.activeElement, root.kids[3], 'the same card and side');
    root.kids[0].focus();
    back = keepFocus(root);
    draw(...step('a', true), ...step('b'));
    back();
    assert.equal(document.activeElement, root.kids[1], 'greyed at none: the one beside it');
    // A mouse click leaves the redraw alone.
    root.kids[1].visible = false;
    const clicked = root.kids[1];
    back = keepFocus(root);
    draw(...step('a'));
    back();
    assert.equal(document.activeElement, clicked);
  } finally { Object.assign(globalThis, was); }
});

test('sentences: each with its own full stop and gap, none doubled, empty ones left out', async () => {
  const { sentences, ended } = await import('../src/help-layout.mjs');
  const was = globalThis.getLangString;
  try {
    globalThis.getLangString = () => '.';
    assert.equal(sentences('Spring', 'Summer in 3 h'), 'Spring. Summer in 3 h');
    assert.equal(sentences('On foot.', '', undefined, 'Slow'), 'On foot. Slow');
    globalThis.getLangString = () => '。';
    assert.equal(sentences('春季', '3小时后入夏'), '春季。3小时后入夏');
    assert.equal(sentences('步行。', '慢'), '步行。慢');
    assert.equal(ended('夜'), '夜。');
  } finally { globalThis.getLangString = was; }
});

test('a purchase asks in the words of the button that led to it: Buy, Build or Upgrade', () => {
  const was = { game: globalThis.game, getLangString: globalThis.getLangString, templateLangString: globalThis.templateLangString, SwalLocale: globalThis.SwalLocale };
  const fired = [];
  try {
    globalThis.game = { settings: { showShopConfirmations: true }, bank: { getQty: () => 0 } };
    globalThis.getLangString = (key) => key;
    globalThis.templateLangString = (key, vars) => `${key}(${vars.name})`;
    globalThis.SwalLocale = { fire: (o) => { fired.push(o); return Promise.resolve({ isConfirmed: false }); } };
    const costs = { getCurrencyQuantityArray: () => [], getItemQuantityArray: () => [] };
    confirmBuy({ name: 'Tender', costs, build: true }, () => {});
    confirmBuy({ name: 'Brig', costs }, () => {});
    assert.match(fired[0].title, /^MOD_VOY_BUILD_TITLE\(.*Tender.*\)$/);
    assert.equal(fired[0].confirmButtonText, 'MOD_VOY_BUILD_CONFIRM');
    assert.match(fired[1].title, /^MOD_VOY_BUY_TITLE\(.*Brig.*\)$/);
    assert.equal(fired[1].confirmButtonText, 'MOD_VOY_BUY_CONFIRM');
    // An upgrade's confirm is blue, as its button on the page; a plain purchase and a build are green.
    confirmBuy({ name: 'Brig', costs, build: true, upgrade: true }, () => {});
    assert.deepEqual(fired.map((o) => o.customClass.confirmButton), ['btn btn-success m-1', 'btn btn-success m-1', 'btn btn-primary m-1']);
    assert.match(fired[2].title, /^MOD_VOY_UPGRADE_TITLE\(.*Brig.*\)$/);
    assert.equal(fired[2].confirmButtonText, 'MOD_VOY_UPGRADE_CONFIRM');
    // With the game's shop confirmations off it runs at once, asking nothing.
    globalThis.game.settings.showShopConfirmations = false;
    let ran = 0;
    confirmBuy({ name: 'Tender', costs, build: true }, () => { ran += 1; });
    assert.equal(ran, 1);
    assert.equal(fired.length, 3);
  } finally { Object.assign(globalThis, was); }
});

test('backing out of a purchase runs its way back; buying, or another popup in its place, does not', async () => {
  const was = { game: globalThis.game, getLangString: globalThis.getLangString, templateLangString: globalThis.templateLangString, SwalLocale: globalThis.SwalLocale };
  let answer;
  try {
    globalThis.game = { settings: { showShopConfirmations: true }, bank: { getQty: () => 0 } };
    globalThis.getLangString = (key) => key;
    globalThis.templateLangString = (key) => key;
    globalThis.SwalLocale = { fire: () => Promise.resolve(answer) };
    const costs = { getCurrencyQuantityArray: () => [], getItemQuantityArray: () => [] };
    const ask = async (a) => {
      answer = a;
      const did = [];
      confirmBuy({ name: 'Chart', costs }, () => did.push('yes'), () => did.push('no'));
      await new Promise((r) => setTimeout(r, 0));
      return did;
    };
    assert.deepEqual(await ask({ isConfirmed: false, isDismissed: true, dismiss: 'cancel' }), ['no']);
    assert.deepEqual(await ask({ isConfirmed: false, isDismissed: true, dismiss: 'esc' }), ['no']);
    assert.deepEqual(await ask({ isConfirmed: false, isDismissed: true }), []);
    assert.deepEqual(await ask({ isConfirmed: true }), ['yes']);
    // A purchase with no way back given just closes.
    answer = { isConfirmed: false, dismiss: 'cancel' };
    confirmBuy({ name: 'Brig', costs }, () => assert.fail('not bought'));
    await new Promise((r) => setTimeout(r, 0));
  } finally { Object.assign(globalThis, was); }
});
