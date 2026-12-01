import type { CombatEvent, CombatState } from '../../types/game';
import type { CombatTextEvent, CombatTextSource } from '../../types/combatText';

/** Presentation metadata is emitted once at the existing resolved-effect event boundary. */
export function createCombatTextEvent(state: CombatState, event: CombatEvent): CombatTextEvent | undefined {
  if (!event.targetId) return;
  const targetType = state.party.some(p => p.definitionId === event.targetId) ? 'ally'
    : state.enemies.some(e => e.instanceId === event.targetId) ? 'enemy' : undefined;
  if (!targetType) return;
  const common = { id: event.id, sequence: event.id, targetId: event.targetId, targetType } as const;
  const source: CombatTextSource = event.combatTextSource ?? (event.kind === 'ally-attack' ? 'normal-attack'
    : event.kind === 'ally-ability-damage' ? 'ability'
    : event.kind === 'ally-damaged' || event.kind === 'enemy-heal' ? event.abilityId ? 'enemy-special' : 'enemy-action'
    : event.kind === 'ally-heal' ? event.actorId ? 'ability' : 'buff' : 'other');
  if (event.kind === 'ally-guard-consumed') return { ...common, type: 'blocked', source: 'enemy-action' };
  if (event.kind === 'ally-attack' || event.kind === 'ally-ability-damage' || event.kind === 'ally-damaged') {
    if (event.instantKill) return { ...common, type: 'instant-kill', source };
    const amount = event.finalDamage ?? event.amount ?? 0;
    if (amount > 0) return { ...common, type: 'damage', source, amount };
  }
  if (event.kind === 'ally-heal' || event.kind === 'enemy-heal' || event.wasRevived) {
    if ((event.amount ?? 0) > 0) return { ...common, type: event.wasRevived ? 'revive' : 'heal', source: event.wasRevived ? 'revive' : source, amount: event.amount };
  }
}
