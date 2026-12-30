/** Supersets and exercise order: grouping, moving and pairing up sets by round. */

interface Slot {
  id: number;
  superset: number | null;
}

/** Runs of exercises in the same superset; a standalone exercise is a block of one. */
export function blocks<T extends { superset: number | null }>(items: T[]): { superset: number | null; items: T[] }[] {
  const out: { superset: number | null; items: T[] }[] = [];
  for (const e of items) {
    const last = out[out.length - 1];
    if (e.superset !== null && last && last.superset === e.superset) last.items.push(e);
    else out.push({ superset: e.superset, items: [e] });
  }
  return out;
}

/** Moves a whole block (indexes into `blocks`), so a superset stays together and nothing lands inside one. */
export function moveBlock<T extends Slot>(items: T[], from: number, to: number): T[] {
  const b = blocks(items);
  const [moved] = b.splice(from, 1);
  b.splice(to, 0, moved);
  return b.flatMap((x) => x.items);
}

/** One step up (-1) or down (1): inside its superset, or past the whole neighbouring block. */
export function step<T extends Slot>(items: T[], id: number, dir: -1 | 1): T[] {
  const b = blocks(items);
  const from = b.findIndex((x) => x.items.some((e) => e.id === id));
  const group = b[from].items;
  if (group.length === 1) return b[from + dir] ? moveBlock(items, from, from + dir) : items;
  const i = group.findIndex((e) => e.id === id);
  if (!group[i + dir]) return items;
  [group[i], group[i + dir]] = [group[i + dir], group[i]];
  return b.flatMap((x) => x.items);
}

/** Where a block dragged by `dy` lands, given each block's top and height in the list. */
export function dropIndex(rows: { top: number; height: number }[], from: number, dy: number): number {
  const top = rows[from].top + dy;
  const bottom = top + rows[from].height;
  const mid = (r: { top: number; height: number }) => r.top + r.height / 2;
  let to = from;
  while (to > 0 && top < mid(rows[to - 1])) to--;
  if (to === from) while (to < rows.length - 1 && bottom > mid(rows[to + 1])) to++;
  return to;
}

/** Supersets the `picked` exercises with `id` (or adds them to its superset), moving them right after it. */
export function addToSuperset<T extends Slot>(items: T[], id: number, picked: number[]): T[] {
  const g = items.find((e) => e.id === id)!.superset ?? Math.max(-1, ...items.map((e) => e.superset ?? -1)) + 1;
  const joining = items.filter((e) => picked.includes(e.id)).map((e) => ({ ...e, superset: g }));
  return blocks(items.filter((e) => !picked.includes(e.id))).flatMap((b) =>
    b.items.some((e) => e.id === id) ? [...b.items.map((e) => ({ ...e, superset: g })), ...joining] : b.items,
  );
}

/** Takes an exercise out of its superset, to just after the group. A pair simply splits up in place. */
export function removeFromSuperset<T extends Slot>(items: T[], id: number): T[] {
  return blocks(items).flatMap((b) => {
    const out = b.items.find((e) => e.id === id);
    if (!out) return b.items;
    if (b.items.length <= 2) return b.items.map((e) => ({ ...e, superset: null }));
    return [...b.items.filter((e) => e !== out), { ...out, superset: null }];
  });
}

interface SetLike {
  set_type: string;
}

/**
 * The sets of a superset by round: warm-ups with warm-ups, then the nth working set of each
 * exercise. Drop sets belong to the round of the set before them. `ex` is the exercise's index.
 */
export function rounds<S extends SetLike>(exercises: { sets: S[] }[]): { ex: number; s: S }[][] {
  const warm: { ex: number; s: S }[][] = [];
  const work: { ex: number; s: S }[][] = [];
  exercises.forEach((e, ex) => {
    let w = 0;
    let n = 0;
    for (const s of e.sets) {
      if (s.set_type === "warmup") (warm[w++] ??= []).push({ ex, s });
      else {
        if (s.set_type !== "drop" || n === 0) n++;
        (work[n - 1] ??= []).push({ ex, s });
      }
    }
  });
  return [...warm, ...work];
}

/** How many rounds of working sets an exercise has. */
export const workingRounds = (sets: SetLike[]) => rounds([{ sets }]).filter((r) => r[0].s.set_type !== "warmup").length;

/** Unticked sets whose round is already partly done: easy to miss, so they're highlighted. */
export function missedSets(exercises: { sets: (SetLike & { id: number; completed: boolean })[] }[]): Set<number> {
  const partly = rounds(exercises).filter((r) => r.some((x) => x.s.completed));
  return new Set(partly.flatMap((r) => r.filter((x) => !x.s.completed).map((x) => x.s.id)));
}
