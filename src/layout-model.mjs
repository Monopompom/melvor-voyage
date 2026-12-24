// The Voyage page's block layout (build .203, the user, 18 Oct 2026: the page grows, so the blocks move and fold):
// which blocks sit in which column, in what order, and which are folded to their title row. Kept per browser, not in
// the save. Pure: no DOM, no game.

/** The page's blocks, by their `data-voyage` name, and where they start. */
// Build .205: the Errands block went into the Hold; a saved layout that still names it drops it (clean()).
// Phase 6c: the Crew block, under the ship.
// Build .353 (the user, 20 Oct 2026: "a place for full-width panel placement"): a full-width row above the two columns
// and one below them, empty by default.
// Build .367 (the user approved the canvas "Voyage page: panels and default layout", 21 Oct 2026): by weight and use,
// the plan and the crew on the left, the stores, the hold and the ship on the right; the hold and the ship start folded
// (their title rows say what they hold).
// Encounters (4.33, slice 3): the Deck block, under the ship, folded (build .452, the user).
// Standing routes (round 8): under the plan, there once the Route Book is owned.
export const DEFAULT = Object.freeze({ top: [], left: ['plan-block', 'routes-block', 'crew-block'], right: ['stores-block', 'hold-block', 'ship-block', 'deck-block'], bottom: [] });
export const DEFAULT_FOLDED = Object.freeze(['hold-block', 'ship-block', 'deck-block']);
export const BLOCKS = [...DEFAULT.left, ...DEFAULT.right];
/** Every place a block can sit, in page order; SIDES are the two half-width columns. */
export const COLUMNS = ['top', 'left', 'right', 'bottom'];
export const SIDES = ['left', 'right'];

/**
 * A saved layout made safe: `{ top, left, right, bottom, folded }` with every block once, unknown names dropped, and a block the
 * saved layout doesn't have (new in a later build) put back in its default column after the blocks that come before
 * it there by default, folded when it starts folded. Anything unreadable gives the default.
 */
export function clean(saved) {
  const out = { top: [], left: [], right: [], bottom: [], folded: [...DEFAULT_FOLDED] };
  const seen = new Set();
  if (saved !== null && typeof saved === 'object') {
    for (const col of COLUMNS) {
      if (!Array.isArray(saved[col])) continue;
      for (const id of saved[col]) {
        if (!BLOCKS.includes(id) || seen.has(id)) continue;
        seen.add(id);
        out[col].push(id);
      }
    }
    if (Array.isArray(saved.folded)) out.folded = [...new Set(saved.folded.filter((id) => BLOCKS.includes(id)))];
  }
  for (const col of COLUMNS) {
    DEFAULT[col].forEach((id, i) => {
      if (seen.has(id)) return;
      seen.add(id);
      if (DEFAULT_FOLDED.includes(id) && !out.folded.includes(id)) out.folded.push(id);
      // After the last of its default predecessors that sits in this column, else first.
      const before = DEFAULT[col].slice(0, i).filter((p) => out[col].includes(p));
      const at = before.length === 0 ? 0 : out[col].indexOf(before[before.length - 1]) + 1;
      out[col].splice(at, 0, id);
    });
  }
  return out;
}

/** True when `layout` (cleaned) is the default: the default orders and nothing folded. */
export const isDefault = (layout) => layout.folded.length === DEFAULT_FOLDED.length && DEFAULT_FOLDED.every((id) => layout.folded.includes(id))
  && COLUMNS.every((col) => layout[col].join() === DEFAULT[col].join());

/** `layout` with `id` folded or opened. */
export function setFolded(layout, id, folded) {
  const rest = layout.folded.filter((x) => x !== id);
  return { ...layout, folded: folded && BLOCKS.includes(id) ? [...rest, id] : rest };
}

/**
 * The phone's single column (build .367): the two columns taken in turn, left then right, so the blocks come by weight
 * (Plan, Stores, Crew, Hold, Ship by default); the row above first, the row below last. The routes take no turn of their
 * own: they come right after the block above them, so a page without them yet keeps its order.
 */
export function phoneOrder(layout) {
  const out = [...layout.top];
  const turns = (col) => layout[col].reduce((all, id, i) => {
    if (id === 'routes-block' && i > 0) all[all.length - 1].push(id);
    else all.push([id]);
    return all;
  }, []);
  const [left, right] = SIDES.map(turns);
  for (let i = 0; i < Math.max(left.length, right.length); i++) out.push(...(left[i] ?? []), ...(right[i] ?? []));
  return [...out, ...layout.bottom];
}

/**
 * The layout as shown (build .367): with no vessel yet and the layout as it came, the Ship block (where the dinghy is
 * built) leads the right column, open. A layout you have changed is shown as it is.
 */
export function situated(layout, { noVessel = false } = {}) {
  if (!noVessel || !isDefault(layout)) return layout;
  return { ...layout, right: ['ship-block', ...layout.right.filter((id) => id !== 'ship-block')], folded: layout.folded.filter((id) => id !== 'ship-block') };
}

/**
 * The layout to keep once there is a vessel: a fold saved while there was none also saved the Ship block at the top of
 * the right column, a place the page gave it and the player never chose. That order goes back to the default; the folds
 * stay. A layout with any move of the player's own is returned as it is.
 */
export function settled(layout) {
  const lead = situated(clean(null), { noVessel: true });
  return COLUMNS.every((col) => layout[col].join() === lead[col].join()) ? { ...layout, ...Object.fromEntries(COLUMNS.map((col) => [col, [...DEFAULT[col]]])) } : layout;
}

const columnOf = (layout, id) => COLUMNS.find((col) => layout[col].includes(id));
/**
 * The moves a block can make from the keyboard (build .367; dragging takes a pointer): 'up' and 'down' within its
 * column or row, 'side' to the other column (from a row across the page: the left column), 'wide' to the row above
 * the columns, 'low' to the row below them. `hidden`: the blocks not on the page now, which up and down step over.
 */
export function movesFor(layout, id, hidden = []) {
  const col = columnOf(layout, id);
  if (col === undefined) return [];
  const list = layout[col].filter((x) => x === id || !hidden.includes(x));
  const i = list.indexOf(id);
  const moves = [];
  if (i > 0) moves.push('up');
  if (i < list.length - 1) moves.push('down');
  moves.push('side');
  if (col !== 'top') moves.push('wide');
  if (col !== 'bottom') moves.push('low');
  return moves;
}
/** `layout` with `id` moved ('up', 'down', 'side', 'wide', 'low'); the same layout when that move isn't open to it. */
export function moveBlock(layout, id, how, hidden = []) {
  if (!movesFor(layout, id, hidden).includes(how)) return layout;
  const col = columnOf(layout, id);
  const out = { ...layout, ...Object.fromEntries(COLUMNS.map((c) => [c, [...layout[c]]])) };
  const list = out[col];
  const i = list.indexOf(id);
  if (how === 'up' || how === 'down') {
    const step = how === 'up' ? -1 : 1;
    let j = i + step;
    while (hidden.includes(list[j])) j += step;
    [list[i], list[j]] = [list[j], list[i]];
    return out;
  }
  list.splice(i, 1);
  const to = how === 'wide' ? 'top' : how === 'low' ? 'bottom' : col === 'left' ? 'right' : 'left';
  out[to].push(id);
  return out;
}
