import { describe, expect, it } from "vitest";
import { addToSuperset, blocks, dropIndex, missedSets, moveBlock, removeFromSuperset, rounds, step, workingRounds } from "./supersets";

/** "A B1 C1 D" = A and D alone, B and C in superset 1. The id is the letter's index. */
const list = (t: string) => t.split(" ").map((x) => ({ id: x.charCodeAt(0) - 65, superset: x.length > 1 ? Number(x[1]) : null }));
const text = (items: { id: number; superset: number | null }[]) =>
  items.map((x) => String.fromCharCode(65 + x.id) + (x.superset ?? "")).join(" ");
const [A, B, C, D] = [0, 1, 2, 3];

describe("moving exercises", () => {
  it("moves a superset as one block", () => {
    expect(text(moveBlock(list("A B1 C1 D"), 1, 2))).toBe("A D B1 C1");
    expect(text(moveBlock(list("A B1 C1 D2 E2"), 2, 1))).toBe("A D2 E2 B1 C1");
  });

  it("steps past a whole superset, or swaps inside one", () => {
    expect(text(step(list("A B1 C1 D"), A, 1))).toBe("B1 C1 A D");
    expect(text(step(list("A B1 C1 D"), D, -1))).toBe("A D B1 C1");
    expect(text(step(list("A B1 C1 D"), C, -1))).toBe("A C1 B1 D");
    expect(text(step(list("A B1 C1 D"), C, 1))).toBe("A B1 C1 D");
    expect(text(step(list("A B"), A, -1))).toBe("A B");
  });

  it("lands past a block once its edge crosses the block's middle", () => {
    const rows = [
      { top: 0, height: 50 },
      { top: 60, height: 110 },
      { top: 180, height: 50 },
    ];
    expect(dropIndex(rows, 0, 60)).toBe(0); // bottom 110, middle of the superset 115
    expect(dropIndex(rows, 0, 70)).toBe(1);
    expect(dropIndex(rows, 0, 500)).toBe(2);
    expect(dropIndex(rows, 2, -60)).toBe(2); // top 120
    expect(dropIndex(rows, 2, -70)).toBe(1);
    expect(dropIndex(rows, 1, -500)).toBe(0);
  });
});

describe("making supersets", () => {
  it("moves picked exercises to right after the one you started from", () => {
    expect(text(addToSuperset(list("A B C D"), A, [D]))).toBe("A0 D0 B C");
    expect(text(addToSuperset(list("A B C D"), C, [A, D]))).toBe("B C0 A0 D0");
  });

  it("adds to an existing superset, and doesn't reuse another one's number", () => {
    expect(text(addToSuperset(list("A B1 C1 D"), B, [A]))).toBe("B1 C1 A1 D");
    expect(text(addToSuperset(list("A B0 C0 D"), A, [D]))).toBe("A1 D1 B0 C0");
  });

  it("takes one out to just after the group; a pair splits in place", () => {
    expect(text(removeFromSuperset(list("A1 B1 C1 D"), A))).toBe("B1 C1 A D");
    expect(text(removeFromSuperset(list("A1 B1 C"), A))).toBe("A B C");
    expect(blocks(removeFromSuperset(list("A1 B1 C1"), B))).toHaveLength(2);
  });
});

describe("rounds", () => {
  let id = 0;
  /** "W 1 D 1*": warm-up, set, drop set, ticked set. */
  const ex = (t: string) => ({
    sets: t.split(" ").map((x) => ({
      id: id++,
      name: x,
      set_type: { W: "warmup", D: "drop", F: "failure" }[x[0]] ?? "normal",
      completed: x.endsWith("*"),
    })),
  });
  const show = (...exs: ReturnType<typeof ex>[]) => rounds(exs).map((r) => r.map((x) => "ab c"[x.ex] + x.s.name).join(" "));

  it("pairs sets in order; an extra set is its own round", () => {
    expect(show(ex("1 2 3"), ex("1 2"))).toEqual(["a1 b1", "a2 b2", "a3"]);
    expect(show(ex("1"), ex("1 2"))).toEqual(["a1 b1", "b2"]);
  });

  it("pairs warm-ups with warm-ups, and keeps working sets lined up", () => {
    expect(show(ex("W 1 2"), ex("1 F"))).toEqual(["aW", "a1 b1", "a2 bF"]);
    expect(show(ex("W 1"), ex("W W 1"))).toEqual(["aW bW", "bW", "a1 b1"]);
  });

  it("keeps drop sets in their round", () => {
    expect(show(ex("1 D D 2"), ex("1 2"))).toEqual(["a1 aD aD b1", "a2 b2"]);
    expect(show(ex("D 1"), ex("1"))).toEqual(["aD b1", "a1"]);
    expect(workingRounds(ex("W 1 D 2").sets)).toBe(2);
  });

  it("works for three exercises", () => {
    expect(rounds([ex("1 2"), ex("1 2"), ex("1")]).map((r) => r.map((x) => x.ex))).toEqual([
      [0, 1, 2],
      [0, 1],
    ]);
  });

  it("flags unticked sets in a round that's partly done", () => {
    const [a, b] = [ex("1* 2* 3"), ex("1* 2 3")];
    expect([...missedSets([a, b])]).toEqual([b.sets[1].id]);
    expect(missedSets([ex("1 2"), ex("1 2")]).size).toBe(0);
  });
});
