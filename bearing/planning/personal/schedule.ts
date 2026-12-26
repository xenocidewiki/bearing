import type { Block, Itinerary } from '../itinerary.ts';
import { isOpen, queue } from '../../../common/library/commands.ts';
import type { Context, Library, SmallBlock } from '../../../common/models/library.ts';

export const blockPrefix = 'personal:';
export function blockLabel(lib: Library, block: SmallBlock) {
  if (block.items.length > 1) return `Small tasks · ${block.items.length} items`;
  return queue(lib, block).items[0]?.title ?? 'Personal task';
}

/** Overlay explicit bookings only in open space. Never shift the work plan, meeting or routine. */
export function showBookings(plan: ReturnType<typeof Itinerary.layout>, lib: Library, date: string) {
  for (const booking of lib.blocks) {
    if (booking.date !== date || booking.stopped) continue;
    const { start, minutes } = booking;
    const end = start + minutes;
    const index = plan.blocks.findIndex((b) => b.kind === 'gap' && b.start <= start && b.end >= end);
    if (index < 0) continue; // visible in Upcoming with the conflict, including outside work hours
    const open = plan.blocks[index];
    const parts: Block[] = [];
    if (open.start < start) parts.push({ ...open, end: start });
    parts.push({ kind: 'work', ids: [blockPrefix + booking.id], title: blockLabel(lib, booking), start, end });
    if (open.end > end) parts.push({ ...open, start: end });
    plan.blocks.splice(index, 1, ...parts);
  }
  return plan;
}

export function collision(blocks: readonly Block[], lib: Library, ctx: Context, date: string, start: number, minutes: number, except?: string) {
  const end = start + minutes;
  const personal = lib.blocks.find((block) => block.id !== except && block.date === date && isOpen(block, ctx)
    && block.start < end && block.start + block.minutes > start);
  if (personal) return blockLabel(lib, personal);
  if (date !== ctx.date) return;
  const clash = blocks.find((b) => b.kind !== 'gap' && b.start < end && b.end > start);
  if (clash) return clash.kind === 'meeting' ? 'Calendar busy' : clash.title;
}

/** A start is explicit. Reaching the end of the budget isn't a completion. */
export function running(lib: Library, ctx: Context) {
  return lib.blocks.find((block) => block.started && block.date === ctx.date && block.start <= ctx.minute && isOpen(block, ctx));
}
