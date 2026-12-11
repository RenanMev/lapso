import type { Item } from "@lapso/core";
import { agenda, freeSlots } from "./plan";
import { durationOf } from "./views";

const MIN_BLOCK = 30;
const DAY_END = 20 * 60;

export interface Block {
  item: Item;
  start: number;
  end: number;
  lane: number;
  lanes: number;
}

export interface Timeline {
  from: number;
  to: number;
  blocks: Block[];
  free: Array<{ start: number; end: number; min: number }>;
  freeMin: number;
}

const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes();

function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h! * 60 + m!;
}

function inLanes(items: Item[]): Block[] {
  const blocks: Block[] = [];
  let group: Block[] = [];
  for (const item of items) {
    const start = toMinutes(item.time!);
    if (!group.some((b) => b.end > start)) group = [];
    const taken = new Set(group.filter((b) => b.end > start).map((b) => b.lane));
    let lane = 0;
    while (taken.has(lane)) lane++;
    const block = { item, start, end: start + Math.max(MIN_BLOCK, durationOf(item)), lane, lanes: 1 };
    group.push(block);
    blocks.push(block);
    const lanes = Math.max(...group.map((b) => b.lane)) + 1;
    for (const b of group) b.lanes = lanes;
  }
  return blocks;
}

export function timeline(items: Item[], now: Date): Timeline {
  const blocks = inLanes(agenda(items, now));
  const slots = freeSlots(items, now).map((s) => {
    const start = minutes(s.start);
    const end = minutes(s.end);
    return { start, end, min: end - start };
  });
  const free = slots
    .map((s) => ({ ...s, start: Math.max(s.start, ...blocks.filter((b) => b.start < s.start).map((b) => b.end)) }))
    .filter((s) => s.end - s.start >= MIN_BLOCK);

  const hour = now.getHours();
  const first = Math.min(hour - 1, ...blocks.map((b) => Math.floor(b.start / 60)));
  const last = Math.max(DAY_END, (hour + 2) * 60, ...blocks.map((b) => b.end));
  return {
    from: Math.max(0, first) * 60,
    to: Math.ceil(last / 60) * 60,
    blocks,
    free,
    freeMin: slots.reduce((sum, s) => sum + s.min, 0),
  };
}
