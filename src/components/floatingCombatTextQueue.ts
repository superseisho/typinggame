import type { CombatTextEvent } from '../types/combatText';

export const COMBAT_TEXT_CONFIG = { durationMs: 900, visibleSlots: 3, maxQueuedPerTarget: 48 } as const;
export interface FloatingTextItem {
  readonly event: CombatTextEvent;
  readonly slot: number;
  readonly delayMs: number;
  readonly startsAt: number;
  readonly expiresAt: number;
}
/** Stable slots and independent lifetimes: a new hit never replaces or restarts an old one. */
export function enqueueCombatTexts(queue: readonly FloatingTextItem[], events: readonly CombatTextEvent[], now: number): readonly FloatingTextItem[] {
  const next = queue.filter(item => item.expiresAt > now);
  const ends = Array<number>(COMBAT_TEXT_CONFIG.visibleSlots).fill(now);
  for (const item of next) ends[item.slot] = Math.max(ends[item.slot], item.expiresAt);
  const known = new Set(next.map(item => item.event.id));
  for (const event of events) {
    if (known.has(event.id) || next.length >= COMBAT_TEXT_CONFIG.maxQueuedPerTarget) continue;
    const slot = ends.indexOf(Math.min(...ends));
    const delayMs = Math.max(0, ends[slot] - now);
    const expiresAt = now + delayMs + COMBAT_TEXT_CONFIG.durationMs;
    next.push({ event, slot, delayMs, startsAt: now + delayMs, expiresAt });
    ends[slot] = expiresAt;
    known.add(event.id);
  }
  return next;
}

export function combatTextLabel(event: CombatTextEvent): string {
  if (event.type === 'blocked') return 'BLOCK';
  if (event.type === 'instant-kill') return 'INSTANT KILL';
  if (event.type === 'revive') return `REVIVE +${event.amount}`;
  if (event.type === 'heal') return `+${event.amount}`;
  return `${event.targetType === 'ally' ? '-' : ''}${event.amount}`;
}
