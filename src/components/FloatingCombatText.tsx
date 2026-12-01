import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { CombatEvent } from '../types/game';
import { combatTextLabel, COMBAT_TEXT_CONFIG, enqueueCombatTexts } from './floatingCombatTextQueue';
import type { FloatingTextItem } from './floatingCombatTextQueue';
import '../styles/combatText.css';

/** A mount is a presentation boundary: old/saved history is never replayed. */
export function FloatingCombatText({ events, targetId, targetType }: {
  readonly events: readonly CombatEvent[];
  readonly targetId: string;
  readonly targetType: 'ally' | 'enemy';
}) {
  const [queue, setQueue] = useState<readonly FloatingTextItem[]>([]);
  const seen = useRef(events.at(-1)?.id ?? 0);
  useEffect(() => {
    const fresh = events.filter(event => event.id > seen.current);
    seen.current = Math.max(seen.current, events.at(-1)?.id ?? 0);
    const texts = fresh.flatMap(event => event.combatText && event.combatText.targetId === targetId && event.combatText.targetType === targetType ? [event.combatText] : []);
    if (texts.length) setQueue(current => enqueueCombatTexts(current, texts, Date.now()));
  }, [events, targetId, targetType]);
  useEffect(() => {
    if (!queue.length) return;
    const timeout = window.setTimeout(() => setQueue(current => current.filter(item => item.expiresAt > Date.now())),
      Math.max(1, Math.min(...queue.map(item => item.expiresAt)) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [queue]);
  return <div className="floating-combat-text-layer" aria-hidden="true">
    {queue.map(item => <span key={item.event.id}
      className={`floating-combat-text floating-combat-text--${item.event.type} floating-combat-text--${targetType}${item.event.source === 'damage-over-time' ? ' floating-combat-text--dot' : ''}`}
      data-combat-text-id={item.event.id} data-combat-text-target={targetId} data-combat-text-source={item.event.source}
      style={{ '--text-x': `${targetType === 'enemy' ? 0 : (item.slot - 1) * 14}px`, '--text-y': `${item.slot * 26}px`,
        '--text-duration': `${COMBAT_TEXT_CONFIG.durationMs}ms`, animationDelay: `${item.delayMs}ms` } as CSSProperties}
      onAnimationEnd={() => setQueue(current => current.filter(entry => entry.event.id !== item.event.id))}>
      {combatTextLabel(item.event)}
    </span>)}
  </div>;
}
