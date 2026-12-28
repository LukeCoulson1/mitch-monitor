// Overview card arrangement: the default packing, the user's saved order, and moving a card.
// Pure functions so they can be unit-tested.

/** Greedy packing: each card goes to the currently shortest column. */
export function pack(ids: string[], n: number, height: (id: string) => number, gap = 14): string[][] {
  const cols = Array.from({ length: n }, () => ({ h: 0, ids: [] as string[] }));
  for (const id of ids) {
    const c = cols.reduce((a, b) => (b.h < a.h ? b : a));
    c.ids.push(id);
    c.h += height(id) + gap;
  }
  return cols.map((c) => c.ids);
}

/** What a card is, for swaps: any CPU replaces any CPU, any GPU any GPU (e.g. "/amdcpu/0" -> "/intelcpu/0"). */
function slotKind(id: string): string | undefined {
  if (/cpu/i.test(id)) return 'cpu';
  if (/gpu/i.test(id)) return 'gpu';
  return undefined;
}

/**
 * Apply a saved arrangement to the cards that exist now. Cards that disappeared (hardware
 * removed) are dropped. New cards (hardware added) take the place of a vanished card of the same
 * kind (a new GPU goes where the old GPU was), otherwise go where the default layout would put
 * them, or to the shortest column.
 */
export function applySaved(saved: string[][] | undefined, existing: string[], fallback: string[][], n: number): string[][] {
  const fb = Array.from({ length: n }, (_, i) => [...(fallback[i] ?? [])]);
  if (!saved || !saved.length) return fb;
  const have = new Set(existing);
  const savedIds = new Set(saved.flat());
  // keep the vanished cards as placeholders for now, so a replacement can take their slot
  const cols = Array.from({ length: n }, (_, i) => [...(saved[i] ?? [])]);
  const placed = new Set(cols.flat().filter((id) => have.has(id)));
  for (const id of existing) {
    if (placed.has(id) || savedIds.has(id)) continue;
    const kind = slotKind(id);
    if (!kind) continue;
    for (const c of cols) {
      const k = c.findIndex((x) => !have.has(x) && slotKind(x) === kind);
      if (k >= 0) { c[k] = id; placed.add(id); break; }
    }
  }
  for (let i = 0; i < n; i++) cols[i] = cols[i].filter((id) => have.has(id));
  for (const id of existing) {
    if (placed.has(id)) continue;
    const want = fb.findIndex((c) => c.includes(id));
    const target = want >= 0 ? want : cols.reduce((best, c, i) => (c.length < cols[best].length ? i : best), 0);
    cols[target].push(id);
    placed.add(id);
  }
  return cols;
}

/** Move a card to column `col`, position `idx` (index among the other cards in that column). */
export function moveCard(cols: string[][], id: string, col: number, idx: number): string[][] {
  const out = cols.map((c) => c.filter((x) => x !== id));
  const c = Math.max(0, Math.min(out.length - 1, col));
  out[c].splice(Math.max(0, Math.min(out[c].length, idx)), 0, id);
  return out;
}

/** Put a sensor at position `idx` (among the other rows) of a custom card, moving it if it's already there. */
export function placeRow(rows: string[], id: string, idx: number): string[] {
  const out = rows.filter((r) => r !== id);
  out.splice(Math.max(0, Math.min(out.length, idx)), 0, id);
  return out;
}
