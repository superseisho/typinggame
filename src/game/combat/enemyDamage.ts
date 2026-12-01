import { ENEMIES_BY_ID } from '../../data/enemies';
import type { CombatState } from '../../types/game';
import type { SoundId } from '../../types/audio';
import { appendEvent } from './combatEvents';
import { ensureValidEnemyTarget } from './enemyTarget';
import { getBuffEffectValue } from '../buffs/buffModifiers';
import { randomStep } from '../../utils/random';
import { syncGuardState } from './guardState';

export interface DamageRoute { readonly originalTargetId: string; readonly receiverId: string; readonly covered: boolean }

/** One guardian per attack, chosen in display order. Never chain or re-route hits. */
export function snapshotEnemyDamageRoutes(state: CombatState, targetIds: readonly string[]): readonly DamageRoute[] {
  const guardian = state.enemies.find(e => e.currentHp > 0 && (e.cover?.remainingHits ?? 0) > 0);
  return targetIds.filter(id => state.enemies.some(e => e.instanceId === id && e.currentHp > 0)).map(id => ({
    originalTargetId: id, receiverId: guardian?.instanceId ?? id,
    covered: !!guardian && guardian.instanceId !== id,
  }));
}

export function cleanupEnemyState(state: CombatState): CombatState {
  const ended = state.status === 'victory' || state.status === 'defeat';
  return syncGuardState({ ...state, enemies: state.enemies.map(e => ended || e.currentHp <= 0
    ? { ...e, pendingFrostDelayMs: 0, burn: null, nextActionSkillId: null, cover: null, actionDurationMs: 0, pendingSpecial: null, statuses: [], specialGauge: 0, actionRemainingMs: 0,
        attackMultiplier: 1, defenseMultiplier: 1, actionTimeMultiplier: 1, nextAttackEmpowerMultiplier: 1 }
    : e.cover && e.cover.remainingHits <= 0 ? { ...e, cover: null } : e) });
}

/** Synchronous attack transaction: snapshot -> individual hits -> cover/death cleanup. */
export interface AllyDamage {
  readonly targetIds: readonly string[]; readonly power: number;
  readonly kind: 'ally-attack' | 'ally-ability-damage'; readonly label: string;
  readonly actorId?: string; readonly abilityId?: string; readonly soundId?: SoundId;
  /** Explicitly opt in only for a character's own normal attack or damage ability, never Buff procs. */
  readonly directCharacterDamage?: boolean;
  readonly guaranteedAoe?: boolean;
  readonly echoResolved?: boolean;
  readonly hitIndex?: number;
  readonly hitCount?: number;
  readonly damageType?: 'direct' | 'dot';
}

export function resolveEnemyDamage(state: CombatState, attack: AllyDamage): CombatState {
  return resolveEnemyDamageWithHits(state, attack).state;
}

/** Actual receivers, not UI events or intended targets, are the source for on-hit effects. */
export function resolveNormalAttackMode(state: CombatState, guaranteedAoe: boolean) {
  const chance = guaranteedAoe ? 0 : getBuffEffectValue(state.runBuffs, 'normal-aoe');
  if (chance <= 0) return { state, aoe: guaranteedAoe };
  const roll = randomStep(state.buffRngState);
  return { state: { ...state, buffRngState: roll.seed }, aoe: roll.value < chance };
}

export function resolveEnemyDamageWithHits(state: CombatState, attack: AllyDamage): { state: CombatState; hitTargetIds: readonly string[]; hitReceiverIds: readonly string[] } {
  const hitTargetIds = new Set<string>();
  const hitReceiverIds: string[] = [];
  let targetIds = attack.targetIds;
  const direct = attack.directCharacterDamage && attack.damageType !== 'dot';
  if (direct && attack.kind === 'ally-attack' && !attack.echoResolved) {
    const mode = resolveNormalAttackMode(state, attack.guaranteedAoe ?? false);
    state = mode.state;
    if (mode.aoe) targetIds = state.enemies.filter(e => e.currentHp > 0).map(e => e.instanceId);
  }
  const routes = attack.damageType === 'dot'
    ? targetIds.filter(id => state.enemies.some(e => e.instanceId === id && e.currentHp > 0)).map(id => ({ originalTargetId: id, receiverId: id, covered: false }))
    : snapshotEnemyDamageRoutes(state, targetIds);
  const consumed = new Map<string, number>();
  const reaperChance = direct ? getBuffEffectValue(state.runBuffs, 'instant-kill') : 0;
  let next = state;
  for (const route of routes) {
    const receiver = next.enemies.find(e => e.instanceId === route.receiverId)!;
    const definition = ENEMIES_BY_ID[receiver.definitionId];
    if (route.covered) {
      consumed.set(receiver.instanceId, (consumed.get(receiver.instanceId) ?? 0) + 1);
      next = appendEvent(next, 'enemy-cover', `${definition.name}がCOVER！`, {
        actorId: receiver.instanceId, targetId: receiver.instanceId, originalTargetId: route.originalTargetId, skillId: 'skill_cover',
      });
    }
    let instantKill = false;
    // Cover redirects the entire hit (including on-hit procs) to the actual receiver.
    if (receiver.currentHp > 0 && !definition.boss && reaperChance > 0) {
      const roll = randomStep(next.buffRngState);
      next = { ...next, buffRngState: roll.seed };
      instantKill = roll.value < reaperChance;
    }
    const damage = instantKill ? receiver.currentHp : receiver.currentHp > 0 ? Math.max(1, Math.round(attack.power) - (attack.damageType === 'dot' ? 0 : Math.round(definition.defense * receiver.defenseMultiplier))) : 0;
    if (receiver.currentHp > 0 && damage > 0) {
      hitTargetIds.add(receiver.instanceId);
      hitReceiverIds.push(receiver.instanceId);
    }
    const hp = Math.max(0, receiver.currentHp - damage);
    next = appendEvent({ ...next, enemies: next.enemies.map(e => e.instanceId === receiver.instanceId ? { ...e, currentHp: hp } : e) },
      attack.kind, `${attack.label} · ${instantKill ? "Reaper's Blessing · 即死" : `${definition.name}へ ${damage} ダメージ。`}`, {
        actorId: attack.actorId, targetId: receiver.instanceId, originalTargetId: route.originalTargetId,
        amount: damage, actualDamage: receiver.currentHp - hp, targetHpAfter: hp, abilityId: attack.abilityId, soundId: attack.soundId,
        finalDamage: damage, instantKill,
        combatTextSource: attack.damageType === 'dot' ? 'damage-over-time' : !attack.directCharacterDamage ? 'buff' : attack.kind === 'ally-attack' ? 'normal-attack' : 'ability',
        hitIndex: attack.hitIndex, hitCount: attack.hitCount,
      });
  }
  next = { ...next, enemies: next.enemies.map(e => e.cover ? { ...e, cover: {
    remainingHits: Math.max(0, e.cover.remainingHits - (consumed.get(e.instanceId) ?? 0)),
  } } : e) };
  for (const enemy of next.enemies) {
    if (enemy.currentHp === 0 && state.enemies.some(e => e.instanceId === enemy.instanceId && e.currentHp > 0)) {
      next = appendEvent(next, 'enemy-defeated', `${ENEMIES_BY_ID[enemy.definitionId].name}を撃破した。`, { targetId: enemy.instanceId });
    }
  }
  return { state: ensureValidEnemyTarget(cleanupEnemyState(next)), hitTargetIds: [...hitTargetIds], hitReceiverIds };
}
