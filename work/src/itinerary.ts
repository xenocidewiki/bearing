export type Kind = 'work' | 'meeting' | 'close' | 'break';
interface Span {
  start: number;
  end: number;
}
export type Meeting = Readonly<Span & { id: string; title: string; kind: 'meeting' }>;
export interface Item extends Span {
  id: string;
  kind: Exclude<Kind, 'meeting'>;
  title: string;
  project?: string;
  /** Explicit permission to bring a future booking forward on project finish. */
  flexible?: boolean;
  anchored?: boolean;
}
export interface Plan extends Span {
  items: Item[];
  pad: number;
}
export interface Block extends Span {
  kind: Kind | 'gap' | 'pad';
  title: string;
  ids: string[];
  project?: string;
}

// Old snapshots could include hand-entered meetings. They cannot establish
// current availability; only a calendar response can do that.
export function restoreBookings(items: (Item | Meeting)[]): Item[] {
  return items.filter((item) => item.kind !== 'meeting');
}

export const Itinerary = (() => {
  function gap(start: number, end: number): Block {
    return { kind: 'gap', start, end, title: 'Open', ids: [] };
  }

  function partition(start: number, end: number, layers: Block[][]) {
    // Highest priority first. Each stack exposes its earliest remaining interval.
    for (const layer of layers) layer.reverse();
    const blocks: Block[] = [];
    while (start < end) {
      let next = end;
      let active;
      for (const layer of layers) {
        while (layer.length && layer[layer.length - 1].end <= start) layer.pop();
        const first = layer[layer.length - 1];
        if (!first) continue;
        if (first.start > start) {
          next = Math.min(next, first.start);
          continue;
        }
        // Only an upcoming higher-priority interval can interrupt this one.
        active = first;
        next = Math.min(next, first.end);
        break;
      }
      const previous = blocks[blocks.length - 1];
      if (active?.kind === 'pad' && previous?.kind === 'pad') previous.end = next;
      else blocks.push(active ? { ...active, start, end: next } : gap(start, next));
      start = next;
    }
    return blocks;
  }

  function place(blocks: Block[], item: Item) {
    const duration = item.end - item.start;
    for (let i = 0; i < blocks.length; i++) {
      const open = blocks[i];
      if (open.kind !== 'gap') continue;
      const start = Math.max(open.start, item.start);
      if (item.anchored && open.start > item.start) return false;
      const end = item.anchored ? Math.min(open.end, item.end) : start + duration;
      if (end > open.end || end <= start) continue;

      const work: Block = { kind: 'work', start, end, title: item.title, ids: [item.id] };
      if (item.project !== undefined) work.project = item.project;
      const replacement = [work];
      if (open.start < start) replacement.unshift(gap(open.start, start));
      if (end < open.end) replacement.push(gap(end, open.end));
      blocks.splice(i, 1, ...replacement);
      return true;
    }
    return false;
  }

  function layout({ start, end, pad, items }: Plan, meetings: readonly Meeting[] = []) {
    const fixed: Record<Exclude<Kind, 'work'>, Block[]> = { meeting: [], close: [], break: [] };
    const work: Item[] = [];
    // Stable sort keeps input order for equal requests without editing the plan.
    const ordered: (Item | Meeting)[] = items.filter((item) => item.start < item.end);
    for (const event of meetings) if (event.start < event.end) ordered.push(event);
    ordered.sort((a, b) => a.start - b.start);
    for (const item of ordered) {
      const { kind, id, title, start, end } = item;
      if (kind === 'work') {
        work.push(item);
        continue;
      }
      const layer = fixed[kind];
      const last = layer[layer.length - 1];
      if (kind === 'meeting' && last && start <= last.end) {
        last.end = Math.max(last.end, end);
        last.ids.push(id);
        last.title = 'Meeting';
      } else {
        layer.push({ kind, start, end, title, ids: [id] });
      }
    }

    // Expand each union once, before clipping to the day. Actual events win over padding.
    const padding: Block[] = [];
    if (pad) {
      for (const meeting of fixed.meeting) {
        padding.push({
          kind: 'pad',
          start: meeting.start - pad,
          end: meeting.end + pad,
          title: 'Transition',
          ids: [],
        });
      }
    }
    const blocks = partition(start, end, [fixed.meeting, fixed.close, fixed.break, padding]);
    const unplaced: string[] = [];
    // Work already under way keeps its start before any flexible task competes for that slot.
    for (const anchored of [true, false]) {
      for (const item of work) {
        if (Boolean(item.anchored) === anchored && !place(blocks, item)) unplaced.push(item.id);
      }
    }
    return { blocks, unplaced };
  }

  function room(blocks: Block[], t: number) {
    for (const block of blocks) {
      if (block.end <= t) continue;
      if (block.start > t || (block.kind !== 'gap' && block.kind !== 'work')) break;
      t = block.end;
    }
    return t;
  }

  function startedWork(blocks: Block[], minute: number) {
    const started = new Map<string, Block>();
    for (const block of blocks) {
      if (block.kind === 'work' && block.start < minute) started.set(block.ids[0], block);
    }
    return started;
  }

  function refit(started: Map<string, Block>, requested: Plan, minute: number, original?: Item): Plan {
    // Compare requests, not placements: a meeting may already have displaced this booking.
    const items = requested.items.map((item) => {
      if (item.kind !== 'work') return item;
      const editing = original?.id === item.id;
      const moved = editing && original.start !== item.start;
      const actual = moved ? undefined : started.get(item.id);
      const duration = item.end - item.start;
      if (actual) {
        const resized = editing && original.end - original.start !== duration;
        const start = actual.start;
        const end = actual.end <= minute && !resized ? actual.end : start + duration;
        return { ...item, start, end, anchored: true };
      }
      // A later busy range can completely hide an already-started block.
      // Its absence from the rendered map isn't a new request for that work.
      if (!moved && item.anchored) return item;
      if (!moved && editing && original.anchored) return { ...item, anchored: true };
      if (item.start >= minute && !item.anchored) return item;
      const start = Math.max(minute, item.start);
      return { ...item, start, end: start + duration, anchored: false };
    });
    return { ...requested, items };
  }

  function atEdit(previous: Block[], requested: Plan, minute: number, original?: Item) {
    return refit(startedWork(previous, minute), requested, minute, original);
  }

  function undoPoint(previous: Block[], plan: Plan, minute: number) {
    // Remember elapsed work, not the calendar. A deletion or move removes its
    // evidence from the new layout; unrelated work may start before Undo.
    const before = startedWork(previous, minute);
    return (current: Block[], now: number) => {
      const started = startedWork(current, now);
      for (const [id, block] of before) started.set(id, block);
      return refit(started, plan, now);
    };
  }

  return { layout, room, atEdit, undoPoint };
})();
