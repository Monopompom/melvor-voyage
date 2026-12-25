// Help-style popup bodies: one grey band per idea with a short heading, one sentence
// a paragraph, numbers in small tables. Used by the Voyage page's "?" popups, the welcome and the dinghy notice.
//
// A section is { head?, warn?, body: [...] }. A body item is a plain string (escaped), { text, cls } (escaped, with a
// colour class), { html, cls } (trusted markup from en.json: bold names, coloured words), { raw } (trusted block markup
// as it is: a field, a row of buttons) or { table: { cols, rows } }, where a row is { cells: [label, ...values], cls?:
// [one class per value], icon? }; a table without `cols` has no header row (label and value rows).

export const HELP_WIDTH = 'min(38rem, 96vw)'; // on a phone the same 96vw as every message popup (.308, C2-23)

/**
 * A message popup's body (refusals, the trader, the panel's skill tip): trusted
 * HTML lines at the body size, always centred (build .259, the user: "Adrift modal have not centered text"; it was
 * left-aligned past two lines). Its one
 * picture goes on top through Swal's `imageUrl` (MSG_IMAGE), or a Swal icon when there is none (build .94).
 */
export const msgHtml = (lines) => '<div class="voyage-msg text-center">'
  + lines.map((l) => `<div>${l}</div>`).join('') + '</div>';
/**
 * A message popup's lines in a grey band (17 Dec 2026, the user: popups that carry an offer or a form get bands, as
 * Worker Folks' "While you were away"): the same centred lines, on the band, 12px under the message above it.
 */
export const msgBand = (lines) => `<div class="voyage-section voyage-msg text-center">${lines.map((l) => `<div>${l}</div>`).join('')}</div>`;
/**
 * "What happened" rows in one grey band (17 Dec 2026, the user: the Folks "While you were away" look): each row its
 * picture, 48px in a well, and its line beside it, a thin rule between rows; one band for the whole list. `rows`:
 * [{ src?, media?, html }]: `src` an attribute value already escaped (from splitIcon), `media` a plain URL; `html`
 * trusted. A row without a picture keeps the well, so the lines stay in one column.
 */
export const picRowsHtml = (rows) => '<div class="voyage-section voyage-pic-rows text-left">'
  + rows.map((r) => {
    const src = r.src ?? (r.media ? esc(r.media) : undefined);
    return `<div class="voyage-pic-row"><span class="voyage-pic-well${r.face ? ' voyage-pic-face' : ''}">${src ? `<img src="${src}" alt="">` : ''}</span><div class="voyage-pic-text">${r.html}</div></div>`;
  }).join('') + '</div>';
/**
 * A Welcome Back line (its icon first, `<img class="skill-icon-xs …" src="…" alt="">`, as the game writes them) split
 * into that icon's source and the rest, for a picture row: { src, html }. A line with no icon comes back whole.
 */
export const splitIcon = (html) => {
  const m = /^\s*<img class="skill-icon-xs[^"]*" src="([^"]*)" alt="">\s*/.exec(String(html));
  return m === null ? { src: undefined, html: String(html) } : { src: m[1], html: String(html).slice(m[0].length) };
};
/**
 * A shown duration with the hourglass before it ("⌛ 7h 7m", build .301, the user: "sandclock icon and lowercase h, space,
 * lowercase m"). `time` is plain text.
 */
export const timeHtml = (time) => `<span class="voyage-time"><i class="fa fa-hourglass-half" aria-hidden="true"></i>${esc(time)}</span>`;
/** A sentence with a duration in its `${time}` ("turns in ${time}"): escaped, the time marked with the hourglass. */
export const withTime = (key, vars) => esc(templateLangString(key, { ...vars, time: '\u0001' })).replace('\u0001', timeHtml(vars.time));
/** A percent as each language writes it (French and German put a no-break space before "%"), and signed: "+25%", "−18%". */
export const pctOf = (n) => templateLangString('MOD_VOY_PERCENT', { n: `${n}` });
export const pctUp = (n) => templateLangString('MOD_VOY_PERCENT_UP', { n: `${n}` });
export const pctDown = (n) => templateLangString('MOD_VOY_PERCENT_DOWN', { n: `${n}` });
/** A text with its full stop, as the language writes it; one that already ends in a mark keeps it. */
export const ended = (s) => (s === '' || /[.!?。！？]$/.test(s) ? s : `${s}${getLangString('MOD_VOY_FULL_STOP')}`);
/** Texts put together as sentences; Chinese and Japanese leave no space after theirs. Empty ones are left out. */
export const sentences = (...parts) => parts.filter((x) => typeof x === 'string' && x !== '')
  .reduce((a, b) => { const s = ended(a); return s === '' ? b : /[。！？]$/.test(s) ? `${s}${b}` : `${s} ${b}`; }, '');
/** A band's bold head and the gap after it: none after Chinese full-width punctuation ("：", "。" carry their own room). */
export const bandHead = (key) => { const h = getLangString(key); return `<b>${esc(h)}</b>${/[\uFF1A\u3002]$/.test(h) ? '' : ' '}`; };
/** Minutes, or hours and minutes, for a short wait (a dig, a fitting); its spaces never break ("(1h" / "0m)", .742). */
export const shortDuration = (ms) => {
  const m = Math.max(1, Math.ceil(ms / 60000));
  const text = m >= 60 && m % 60 === 0 ? templateLangString('MOD_VOY_CLOCK_H', { h: `${m / 60}` }) // a part of zero is left out
    : m >= 60 ? templateLangString('MOD_VOY_CLOCK_H_M', { h: `${Math.floor(m / 60)}`, m: `${m % 60}` }) : templateLangString('MOD_VOY_CLOCK_M', { m: `${m}` });
  return text.replace(/ /g, '\u00a0');
};
/** The picture on top of a message popup: the action, area or coin it is about, as large as a Folk's portrait. */
export const MSG_IMAGE = { imageWidth: 64, imageHeight: 64, imageAlt: '' };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * The marks a message popup's body puts on what matters (build .259, the user: "make them consistent, compare with
 * phase 4 modals"): a name in bold, as the lock popups and the trader have it; a time bold in blue and a price bold in
 * amber (red when you can't pay) after the GP icon, as the page's Ways out lines have them.
 */
export const mark = {
  name: (s) => `<b>${esc(s)}</b>`,
  // Never broken inside: "1h" at a line's end and "0m" on the next read as two figures.
  time: (s) => `<b class="text-info">${esc(String(s).replace(/ /g, '\u00a0'))}</b>`,
  // `exact`: the whole figure (4,719,461), a tooltip on a short amount (4.7M) that hides digits.
  gp: (media, text, short = false, exact = '') => `<img class="voyage-skill-name-icon" src="${esc(media)}" alt=""><b class="${short ? 'text-danger' : 'text-warning'}"${exact !== '' && exact !== text ? ` title="${esc(exact)}"` : ''}>${esc(text)}</b>`,
};
/**
 * A place's name in a popup title (build .262): kept on one line when it fits the popup, else broken between its words
 * but never after "The" (skill-names.mjs fitTitle). Never cut with "…".
 */
/**
 * A pick as the game's own dropdown, the look every Voyage pick has (Bootstrap's data-toggle; the user, builds .233
 * and .367: "unify dropdowns", never the browser's select): a toggle showing the picked choice's icon and words, a menu
 * of choices each with its icon, the value in a hidden input under `id`. `choices`: [{ value, label, media? }], one
 * with no media gets the pause icon (doing nothing). `labelId` names the pick. Wire it in the popup's didOpen with
 * bindPick.
 */
const pickIcon = (c) => (c?.media ? `<img class="voyage-plan-pick-ico" src="${esc(c.media)}" alt="">` : `<i class="fa ${c?.fa ?? 'fa-pause-circle'} voyage-plan-pick-ico" aria-hidden="true"></i>`);
const pickFace = (c) => `${pickIcon(c)}<span>${esc(c?.label ?? '')}</span>`;
/**
 * A menu row: the face, and under the words a `note` (round 7: what a duty or fitting does, or why it can't be picked,
 * in view, never tooltip-only). An `off` choice is greyed and can't be picked; its note is the reason, amber.
 */
const pickRow = (c) => (c.note === undefined ? pickFace(c)
  : `${pickIcon(c)}<span class="voyage-pick-two"><span>${esc(c.label ?? '')}</span><small class="d-block ${c.off ? 'text-warning' : 'text-muted'}">${esc(c.note)}</small></span>`);
/**
 * The mod's one dropdown: a light toggle showing the pick, named by its label and the pick, over a menu. `before` sits
 * ahead of the toggle (a hidden value), `attrs` go on the toggle.
 */
export const dropdownHtml = ({ id, labelId, face, items, before = '', attrs = '' }) => '<div class="dropdown voyage-plan-arrival voyage-clock-dd">'
  + `${before}<button type="button" id="${id}-toggle" class="btn btn-light dropdown-toggle" data-toggle="dropdown" aria-haspopup="true" aria-expanded="false" aria-labelledby="${labelId} ${id}-toggle"${attrs}>${face}</button>`
  + `<div class="dropdown-menu overflow-y-auto" aria-labelledby="${id}-toggle">${items}</div></div>`;
export const pickHtml = (id, labelId, choices, value) => {
  const on = choices.find((c) => c.value === value && !c.off) ?? choices.find((c) => !c.off) ?? choices[0];
  return dropdownHtml({
    id, labelId, face: pickFace(on), before: `<input type="hidden" id="${id}" value="${esc(on?.value ?? '')}">`, attrs: ` data-display="static" data-voyage-pick="${id}"`,
    items: choices.map((c) => (c.off
      ? `<a class="dropdown-item disabled voyage-pick-off" role="button" aria-disabled="true" tabindex="-1">${pickRow(c)}</a>`
      : `<a class="dropdown-item pointer-enabled${c === on ? ' active' : ''}" role="button" data-voyage-pick-for="${id}" data-value="${esc(c.value)}" data-face="${esc(pickFace(c))}">${pickRow(c)}</a>`)).join(''),
  });
};
/** Wires a pickHtml inside `el`: a choice sets the hidden value, the toggle's face and the menu's active row. */
export const bindPick = (el, id) => {
  const input = el.querySelector(`#${id}`);
  const toggle = el.querySelector(`[data-voyage-pick="${id}"]`);
  el.querySelectorAll(`[data-voyage-pick-for="${id}"]`).forEach((a) => a.addEventListener('click', () => {
    if (input !== null) input.value = a.dataset.value ?? '';
    // The toggle shows the face only (icon and words), not a row's note.
    if (toggle !== null) toggle.innerHTML = a.dataset.face ?? a.innerHTML;
    input?.dispatchEvent(new Event('change'));
    el.querySelectorAll(`[data-voyage-pick-for="${id}"]`).forEach((b) => b.classList.toggle('active', b === a));
  }));
};

/**
 * A popup's body `box` scrolls, so an open menu in it stands over the body at its button's place on the screen, where
 * the body's edge can't cut it. It follows its button while the body scrolls (opening one scrolls a half-hidden button
 * into view) and closes when the button leaves the body or the window changes size. `menuPlace` is walk-model's. The
 * toggles carry data-display="static", or Bootstrap's own placing wins and the menu lands on its button.
 */
export const followMenus = (box, menuPlace, log = () => {}) => {
  if (box == null || menuPlace === undefined || box.dataset.voyageMenus === '1') return;
  box.dataset.voyageMenus = '1';
  const toggleOf = (wrap) => wrap.querySelector('[data-toggle="dropdown"]');
  const hide = (toggle) => window.jQuery?.(toggle).dropdown('hide');
  const place = (wrap) => {
    const toggle = toggleOf(wrap);
    const menu = wrap.querySelector('.dropdown-menu');
    if (toggle === null || menu === null) return;
    menu.classList.remove('voyage-menu-fixed');
    const r = toggle.getBoundingClientRect();
    const at = menuPlace(r, menu.offsetHeight, window.innerHeight);
    menu.style.setProperty('--voyage-menu-top', `${at.top}px`);
    menu.style.setProperty('--voyage-menu-left', `${r.left}px`);
    menu.style.setProperty('--voyage-menu-width', `${r.width}px`);
    menu.style.setProperty('--voyage-menu-height', `${at.height}px`);
    menu.classList.add('voyage-menu-fixed');
  };
  window.jQuery?.(box).on('shown.bs.dropdown', (e) => { try { place(e.target); } catch (err) { log('popup menu not placed', err); } });
  box.addEventListener('scroll', () => {
    const area = box.getBoundingClientRect();
    for (const wrap of box.querySelectorAll('.dropdown.show')) {
      const toggle = toggleOf(wrap);
      const r = toggle?.getBoundingClientRect();
      if (r !== undefined && r.bottom > area.top && r.top < area.bottom) place(wrap);
      else if (toggle !== null) hide(toggle);
    }
  }, { passive: true });
  // The listener goes with the popup: the first resize after it closed takes it off.
  const onResize = () => {
    if (!box.isConnected) { window.removeEventListener('resize', onResize); return; }
    for (const wrap of box.querySelectorAll('.dropdown.show')) hide(toggleOf(wrap));
  };
  window.addEventListener('resize', onResize);
};

/**
 * An amount box over the most that can go (the UI/UX review, 7 Dec 2026): one amber line at the end of `host` says the
 * most ("At most 1,200."), and the action moves that many; gone again once the amount fits. `tf` is the caller's t().
 */
export const capLine = (input, host, tf) => {
  if (input == null || host == null) return;
  const max = Math.floor(Number(input.max) || 0);
  const n = Math.floor(Number(input.value) || 0);
  let line = host.querySelector(':scope > .voyage-amount-cap');
  if (!(max > 0 && n > max)) { line?.remove(); return; }
  if (line === null) {
    line = document.createElement('div');
    line.className = 'voyage-amount-cap text-warning w-100';
    line.setAttribute('role', 'status');
    host.append(line);
  }
  const text = tf('MOD_VOY_AMOUNT_AT_MOST', { n: typeof numberWithCommas === 'function' ? numberWithCommas(max) : `${max}` });
  if (line.textContent !== text) line.textContent = text;
};
/**
 * Keeps the keyboard's focus through a redraw of `root`: call it before, and what it returns after. The same button is
 * found again by its tag and data attributes (a tooltip's own aside: they change once it is wired); when it is gone or greyed, an enabled one beside it, else the first. Only
 * a focus the keyboard shows: after a mouse click or a tap nothing is focused, so no tooltip opens by itself.
 */
export const keepFocus = (root) => {
  const el = document.activeElement;
  if (el === null || el === root || root?.contains?.(el) !== true || el.matches(':focus-visible') !== true) return () => {};
  const sel = el.tagName.toLowerCase() + [...el.attributes].filter((a) => /^data-(?!tip|original-title)/.test(a.name)).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  const idx = [...root.querySelectorAll(sel)].indexOf(el);
  return () => {
    if (el.isConnected) return;
    const same = root.querySelectorAll(sel)[idx];
    const next = same === undefined ? undefined : same.disabled !== true ? same : [...same.parentElement.querySelectorAll('button')].find((b) => !b.disabled);
    (next ?? root.querySelector('button:not([disabled])'))?.focus({ preventScroll: true });
  };
};
// A name is a name: a skill's word inside it ("Fishing Boat") takes no skill icon.
export const titleName = (s) => `<span class="voyage-title-name" data-no-skill-names>${esc(s)}</span>`;
/**
 * A band of ways to choose from in a popup (build .386; the user, 21 Oct 2026: the pirates' and the stowaway's popups
 * were three plain centred lines): the Adrift block's "Ways out" look, one row a way, its icon, a bold lead and the
 * rest. `rows`: [{ icon (a Font Awesome class such as 'fa-coins', or an <img> string), lead, html (trusted), cls? }].
 * The rows read left (a list of options, as the requirement rows do); the popup around them stays centred.
 */
export const waysHtml = (head, rows) => `<div class="voyage-section voyage-ways text-left">${head ? `<div class="voyage-clock-head">${esc(head)}</div>` : ''}`
  + rows.map((r) => `<div class="voyage-adrift-way${r.cls ? ` ${r.cls}` : ''}">${r.icon.startsWith('<') ? r.icon : `<i class="fa fa-fw ${r.icon} text-muted" aria-hidden="true"></i>`}<span><b>${esc(r.lead)}</b> ${r.html}</span></div>`).join('')
  + '</div>';
let markQuote = null;
/** Set once at load: `(key, marks) → marks`, the language's touch on marked names (German quotes). */
export const setMarkQuote = (fn) => { markQuote = typeof fn === 'function' ? fn : null; };

// Chinese titles break at words, not inside one ("停止你的小|艇上的施工"): the game keeps <html lang="en">, and CSS has
// no phrase breaks for Chinese (auto-phrase is Japanese only). The browser's word segmenter finds the words, a <wbr>
// goes between them (never before closing punctuation or after opening), and the title breaks only there
// (`.voyage-phrases`: word-break: keep-all). Without Intl.Segmenter the title keeps the normal breaks.
const CJK = /[㐀-鿿豈-﫿]/;
const NO_BREAK_BEFORE = /^[\p{Pe}\p{Pf}\p{Po}\s]/u;
const NO_BREAK_AFTER = /[\p{Ps}\p{Pi}\s]$/u;
/** Where a <wbr> goes between word segments: the indexes of the segments a break may come before. */
export const breakPoints = (parts) => parts.map((p, i) => i > 0 && !NO_BREAK_BEFORE.test(p) && !NO_BREAK_AFTER.test(parts[i - 1])).flatMap((ok, i) => (ok ? [i] : []));
export const phraseBreaks = (el, lang) => {
  if (!el || typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return;
  if (el.dataset.voyageWords === el.textContent) return;
  const seg = new Intl.Segmenter(lang, { granularity: 'word' });
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (!CJK.test(node.data)) continue;
    const parts = [...seg.segment(node.data)].map((s) => s.segment);
    const at = new Set(breakPoints(parts));
    if (at.size === 0) continue;
    const frag = document.createDocumentFragment();
    parts.forEach((p, i) => { if (at.has(i)) frag.append(document.createElement('wbr')); frag.append(p); });
    node.replaceWith(frag);
  }
  el.classList.add('voyage-phrases');
  el.dataset.voyageWords = el.textContent;
};

/**
 * A lang string as one escaped HTML line, with some of its vars marked: `marks` maps a var to its HTML (from `mark`),
 * the other vars go in as plain text. `tf` is the file's `t(key, vars)`.
 */
export const marked = (tf, key, vars, marks = {}) => {
  // The lang string sees placeholders here, not the names, so the language's own touch on names (German quotes a
  // place's article after a preposition) is applied to the marks themselves.
  if (markQuote !== null) { try { marks = markQuote(key, marks) ?? marks; } catch {} }
  const keys = Object.keys(marks);
  const ph = Object.fromEntries(keys.map((k, i) => [k, `\u0000${i}\u0000`]));
  let s = esc(tf(key, { ...vars, ...ph }));
  keys.forEach((k) => { s = s.split(ph[k]).join(marks[k]); });
  return s;
};

const table = ({ cols, rows }) => {
  const n = cols?.length ?? rows[0]?.cells.length ?? 2;
  // The first cell of each row is marked, so a phone can stack a table of two or more value columns: the label on its
  // own line, the values under it (the UI/UX review, 7 Dec 2026).
  const head = cols === undefined ? '' : cols.map((c, i) => `<div class="voyage-help-th${i > 0 ? ' text-right' : ' voyage-help-first'}">${esc(c)}</div>`).join('');
  const body = rows.map((r) => r.cells.map((c, i) => {
    if (i === 0) return `<div class="voyage-help-td voyage-help-first">${r.icon ? `<img class="skill-icon-xs mr-1" src="${r.icon}" alt="">` : ''}${esc(c)}</div>`;
    return `<div class="voyage-help-td text-right font-w600 ${r.cls?.[i - 1] ?? ''}">${esc(c)}</div>`;
  }).join('')).join('');
  return `<div class="voyage-help-table${cols === undefined ? ' voyage-help-rows' : ''}${n > 2 ? ' voyage-help-wide' : ''}" style="--voyage-help-cols:${n - 1}">${head}${body}</div>`;
};

const item = (it) => {
  if (typeof it === 'string') return `<p class="voyage-help-p">${esc(it)}</p>`;
  if (it.table !== undefined) return table(it.table);
  if (it.raw !== undefined) return it.raw;
  if (it.html !== undefined) return `<p class="voyage-help-p ${it.cls ?? ''}">${it.html}</p>`;
  return `<p class="voyage-help-p ${it.cls ?? ''}">${esc(it.text)}</p>`;
};

/** The popup body: wrap it in nothing else; it carries `voyage-help-body`. It reads centred like every other popup:
 *  a notice built with the bands (the welcome, the dinghy notice, a rumour or chart read; build .307) and, since
 *  build .354, a "?" help too (the user, 20 Oct 2026: "let's center all of them"). A notice passes `notice: true` and
 *  has its picture on top through MSG_IMAGE, not in the title (build .310, scan C-07). Tables stay left so their
 *  columns line up. */
export const helpHtml = (sections, { notice = false } = {}) => `<div class="text-center voyage-help-body${notice ? ' voyage-help-notice' : ''}">` + sections.map((s) =>
  `<div class="voyage-section voyage-help-section${s.warn ? ' voyage-help-warn' : ''}">`
  + `${s.head ? `<div class="voyage-help-head">${esc(s.head)}</div>` : ''}${s.body.map(item).join('')}</div>`).join('') + '</div>';

/** One cost in a price band: its icon, the amount bold amber (red when `short`) and its name. `text` plain. */
export const costHtml = (media, text, short, label, exact = '') => `<span class="voyage-buy-cost">${mark.gp(media, text, short, exact)}<span>${esc(label)}</span></span>`;
/** The price band of every popup that charges (the buy confirm's): "Price", then the costs (costHtml) side by side. */
export const priceBand = (costs) => `<div class="voyage-section voyage-buy-band"><div class="voyage-clock-head">${esc(getLangString('MOD_VOY_BUY_PRICE'))}</div><div class="voyage-buy-costs">${costs.join('')}</div></div>`;
/**
 * A purchase on the Voyage page asks first (build .386; the user, 21 Oct 2026: Navigator's Charts, 300,000 GP and
 * 100 Pitch, went at once from a button beside the Shipwright's fold). The game's own "Show Shop Purchase
 * Confirmations" setting decides: off, `yes` runs at once; on, a message popup with the price in a band, each cost as
 * its icon, the amount (bold amber, red when short) and its name; Buy green, Not now blue outline, the thing bought on
 * top. `costs` is a game Costs; `picture` its picture; `didRender` the mod's popup pass; `num` writes an amount (the
 * caller's short form, 2.5M, so the price reads as it does on the page; whole with commas when not given). `build`:
 * the button that led here said Build, so the popup asks "Build X?" and its button says Build. `no` runs when you back
 * out (Not now, Esc, a click outside), not when another popup takes this one's place: back to the popup that asked.
 */
export const confirmBuy = ({ name, picture, didRender, costs, num: short, build = false, upgrade = false }, yes, no) => {
  let ask = true;
  try { ask = game.settings.showShopConfirmations !== false; } catch {}
  if (!ask) { yes(); return; }
  const t = (key, vars) => (vars === undefined ? getLangString(key) : templateLangString(key, vars));
  const num = typeof short === 'function' ? short : (n) => { try { return numberWithCommas(Math.floor(n)); } catch { return `${Math.floor(n)}`; } };
  const row = (media, need, have, label) => costHtml(media, num(need), have < need, label, numberWithCommas(need));
  const rows = [];
  try {
    for (const { currency, quantity } of costs.getCurrencyQuantityArray()) if (quantity > 0) rows.push(row(currency.media, quantity, currency.amount, currency.name));
    for (const { item, quantity } of costs.getItemQuantityArray()) if (quantity > 0) rows.push(row(item.media, quantity, game.bank.getQty(item), item.name));
  } catch {}
  // An upgrade is blue and says Upgrade, as the button that led here.
  const cls = { popup: 'voyage-ui', confirmButton: `btn ${upgrade ? 'btn-primary' : 'btn-success'} m-1`, cancelButton: 'btn btn-outline-info m-1' };
  SwalLocale.fire({
    title: marked(t, upgrade ? 'MOD_VOY_UPGRADE_TITLE' : build ? 'MOD_VOY_BUILD_TITLE' : 'MOD_VOY_BUY_TITLE', {}, { name: titleName(name) }),
    imageUrl: picture,
    ...MSG_IMAGE,
    html: priceBand(rows),
    showCancelButton: true,
    confirmButtonText: t(upgrade ? 'MOD_VOY_UPGRADE_CONFIRM' : build ? 'MOD_VOY_BUILD_CONFIRM' : 'MOD_VOY_BUY_CONFIRM'),
    cancelButtonText: t('MOD_VOY_BUY_CANCEL'),
    didRender,
    customClass: typeof createSwalCustomClass === 'function' ? createSwalCustomClass(cls) : cls,
  }).then((r) => { if (r.isConfirmed) yes(); else if (r.dismiss !== undefined) no?.(); });
};

/** A small numbers table for a message popup (the UI/UX scan, 15 Dec 2026: a refusal's numbers in columns, not one sentence). */
export const tableHtml = (spec) => `<div class="voyage-section voyage-msg-table">${table(spec)}</div>`;
