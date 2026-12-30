import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { blocks, dropIndex, moveBlock, step } from "../supersets";

export interface ReorderItem {
  id: number;
  name: string;
  superset: number | null;
}

/** A card being held: the list opens with it already under this finger. */
export interface Grab {
  id: number;
  y: number;
  pointerId: number;
}

const HOLD_MS = 400;

/**
 * Holding a `[data-hold="<exercise id>"]` card (not a box or button on it) calls `onHold`. Put the
 * returned ref on the element around the cards.
 */
export function useHoldToDrag(onHold: (g: Grab) => void) {
  const cb = useRef(onHold);
  cb.current = onHold;
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    let timer = 0;
    let held = false;
    let at = { x: 0, y: 0 };
    const cancel = () => {
      clearTimeout(timer);
      timer = 0;
    };
    const down = (e: PointerEvent) => {
      cancel();
      const target = e.target as HTMLElement;
      const card = target.closest<HTMLElement>("[data-hold]");
      if (!card || !e.isPrimary || e.button !== 0 || target.closest("input, textarea, select, button, a, label")) return;
      at = { x: e.clientX, y: e.clientY };
      timer = window.setTimeout(() => {
        timer = 0;
        held = true;
        navigator.vibrate?.(20);
        // Rendered right away, so the list can't miss the finger lifting.
        flushSync(() => cb.current({ id: Number(card.dataset.hold), y: at.y, pointerId: e.pointerId }));
      }, HOLD_MS);
    };
    const move = (e: PointerEvent) => {
      if (timer && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 8) cancel();
    };
    const end = () => {
      cancel();
      held = false;
    };
    // Once held, the finger drags the card: don't let it scroll the page or open a menu.
    const block = (e: Event) => held && e.preventDefault();
    el.addEventListener("pointerdown", down);
    el.addEventListener("touchmove", block, { passive: false });
    el.addEventListener("contextmenu", block);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      cancel();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("touchmove", block);
      el.removeEventListener("contextmenu", block);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);
}

/**
 * The exercises as a list of names to drag into order; supersets move as one block. With `grab`
 * it closes when the finger lifts, otherwise it stays open until Done.
 */
export function ReorderDialog({
  items: initial,
  grab,
  onDone,
}: {
  items: ReorderItem[];
  grab?: Grab;
  /** `null` when nothing moved. */
  onDone: (items: ReorderItem[] | null) => void;
}) {
  const [items, setItems] = useState(initial);
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number; height: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Where the drag started; `y` follows the finger.
  const live = useRef({ pointerId: 0, from: 0, startY: 0, startScroll: 0, y: 0, rows: [] as { top: number; height: number }[] });
  const groups = blocks(items);

  const start = (from: number, y: number, pointerId: number) => {
    const rows = [...list.current!.children].map((r) => ({ top: (r as HTMLElement).offsetTop, height: (r as HTMLElement).offsetHeight }));
    live.current = { pointerId, from, startY: y, startScroll: scroller.current!.scrollTop, y, rows };
    setDrag({ from, to: from, dy: 0, height: rows[from].height });
  };

  const finish = (next: ReorderItem[]) => onDone(next.some((x, i) => x.id !== initial[i].id) ? next : null);

  // Opened by holding a card: line the list up so its row is under the finger.
  useLayoutEffect(() => {
    if (!grab) return;
    const box = scroller.current!;
    const from = blocks(initial).findIndex((b) => b.items.some((e) => e.id === grab.id));
    list.current!.style.marginTop = "0";
    list.current!.style.marginBottom = `${box.clientHeight}px`;
    box.scrollTop = 0;
    const r = list.current!.children[from].getBoundingClientRect();
    const gap = grab.y - (r.top + r.height / 2);
    if (gap > 0) list.current!.style.marginTop = `${gap}px`;
    else box.scrollTop = -gap;
    start(from, grab.y, grab.pointerId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dragging = drag !== null;
  useLayoutEffect(() => {
    if (!dragging) return;
    const d = live.current;
    const box = scroller.current!;
    const offset = () => d.y - d.startY + box.scrollTop - d.startScroll;
    const update = () => {
      const dy = offset();
      setDrag({ from: d.from, to: dropIndex(d.rows, d.from, dy), dy, height: d.rows[d.from].height });
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== d.pointerId) return;
      d.y = e.clientY;
      update();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== d.pointerId) return;
      const next = e.type === "pointerup" ? moveBlock(items, d.from, dropIndex(d.rows, d.from, offset())) : items;
      if (grab) return finish(next);
      setItems(next);
      setDrag(null);
    };
    // Near the top or bottom edge, scroll while there are more exercises that way.
    let frame = 0;
    const scroll = () => {
      const view = box.getBoundingClientRect();
      const rows = list.current!.getBoundingClientRect();
      const edge = 70;
      const before = box.scrollTop;
      if (d.y < view.top + edge && rows.top < view.top + 10) box.scrollTop -= Math.min(12, (view.top + edge - d.y) / 5);
      else if (d.y > view.bottom - edge && rows.bottom > view.bottom - 10) box.scrollTop += Math.min(12, (d.y - view.bottom + edge) / 5);
      if (box.scrollTop !== before) update();
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && finish(items);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const shift = (i: number) => {
    if (!drag) return undefined;
    if (i === drag.from) return `translateY(${drag.dy}px)`;
    const by = drag.height + 8; // the gap between rows
    if (i > drag.from && i <= drag.to) return `translateY(${-by}px)`;
    if (i < drag.from && i >= drag.to) return `translateY(${by}px)`;
    return undefined;
  };

  return (
    <div className="reorder-screen" role="dialog" aria-label="Reorder exercises">
      <header className="reorder-head">
        <h2>{grab ? "Drop it where you want it" : "Reorder"}</h2>
        {!grab && (
          <button className="button primary" onClick={() => finish(items)}>
            Done
          </button>
        )}
      </header>
      <div className="reorder-scroll" ref={scroller}>
        <div className={drag ? "reorder-list dragging" : "reorder-list"} ref={list}>
          {groups.map((g, gi) => (
            <div
              key={g.items[0].id}
              className={drag?.from === gi ? "reorder-row superset-row dragging" : "reorder-row superset-row"}
              data-group={g.superset ?? undefined}
              style={{ transform: shift(gi) }}
            >
              <span
                className="handle"
                aria-hidden="true"
                onPointerDown={(e) => {
                  if (drag || e.button !== 0) return;
                  e.preventDefault();
                  start(gi, e.clientY, e.pointerId);
                }}
              >
                ≡
              </span>
              <div className="reorder-names">
                {g.items.map((it) => (
                  <div key={it.id} className="reorder-name">
                    <span>{it.name}</span>
                    <button className="icon-btn" onClick={() => setItems(step(items, it.id, -1))} aria-label={`Move ${it.name} up`}>
                      ↑
                    </button>
                    <button className="icon-btn" onClick={() => setItems(step(items, it.id, 1))} aria-label={`Move ${it.name} down`}>
                      ↓
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
