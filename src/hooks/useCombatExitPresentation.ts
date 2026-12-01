import { useLayoutEffect, useRef, useState } from 'react';
import type { DungeonRunState } from '../types/dungeon';
import { COMBAT_TEXT_CONFIG } from '../components/floatingCombatTextQueue';

/** Hold only the terminal picture; combat/rewards are already resolved by the engine. */
export function useCombatExitPresentation(run: DungeonRunState | null): boolean {
  const identity = run ? `${run.id}:${run.currentFloor}:${run.combat.stats.startedAt}` : null;
  const previousBattle = useRef<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const active = run?.runStatus === 'battle';
  const terminal = run?.combat.status === 'victory' || run?.combat.status === 'defeat';
  const starting = !active && terminal && previousBattle.current === identity && identity !== null;
  useLayoutEffect(() => {
    if (active) { previousBattle.current = identity; setHeld(null); return; }
    if (!starting) return;
    previousBattle.current = null;
    setHeld(identity);
  }, [active, identity, starting]);
  useLayoutEffect(() => {
    if (!held) return;
    const timer = window.setTimeout(() => setHeld(null), COMBAT_TEXT_CONFIG.durationMs);
    return () => window.clearTimeout(timer);
  }, [held]);
  return !!identity && !active && terminal && (starting || held === identity);
}
