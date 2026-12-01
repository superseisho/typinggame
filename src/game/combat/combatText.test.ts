import { describe, expect, it } from 'vitest';
import { createCombatState } from './createCombatState';
import { startCombat, tickCombat, resolveReadyAllyAttacks } from './combatEngine';
import { resolveEnemyDamage } from './enemyDamage';
import { appendEvent } from './combatEvents';
import { executeEnemyAbility } from './enemyAbilityEngine';
import { resolveHealingAbility, resolveHealingPulse } from './healingAbility';
import { getEffectiveCharacter } from '../buffs/buffModifiers';
import { applyRunBuffs } from '../buffs/runBuffManager';
import { ENEMIES_BY_ID } from '../../data/enemies';
import type { CombatState, CharacterId, EnemySpecialAbility } from '../../types/game';
import type { RunBuff } from '../../types/buffs';
import { COMBAT_TEXT_CONFIG, combatTextLabel, enqueueCombatTexts } from '../../components/floatingCombatTextQueue';

function battle(buffs: readonly RunBuff[]=[]): CombatState {
  const s=startCombat(applyRunBuffs(createCombatState(['enemy_guardian','enemy_guardian','crypt-warden']),buffs),0);
  return {...s,enemies:s.enemies.map(e=>({...e,currentHp:10000,actionRemainingMs:50000,actionDurationMs:50000}))};
}
const texts=(s:CombatState)=>s.events.flatMap(e=>e.combatText?[e.combatText]:[]);
function normal(s:CombatState,id:CharacterId) {
  return resolveReadyAllyAttacks({...s,party:s.party.map(p=>({...p,attackCharge:p.definitionId===id?getEffectiveCharacter(s,id).attackThreshold:0}))},1);
}
function special(s:CombatState,ability:EnemySpecialAbility) {
  const r=executeEnemyAbility(s,s.enemies[0].instanceId,ability);
  return r.events.reduce((s,e)=>appendEvent(s,e.kind,e.message,e),r.state);
}

describe('resolved HP events supply Floating Combat Text',()=>{
  it.each(['warrior','mage','cleric','martial-artist'] as const)('%s normal Attack identifies its actual Enemy instance and final damage',id=>{
    const s=normal(battle(),id);
    const e=s.events.find(e=>e.kind==='ally-attack')!;
    expect(e.combatText).toMatchObject({id:e.id,sequence:e.id,targetId:s.enemies[0].instanceId,targetType:'enemy',type:'damage',amount:e.finalDamage,source:'normal-attack'});
    expect(combatTextLabel(e.combatText!)).toBe(String(e.finalDamage));
  });
  it('shows defense-adjusted overkill 120, preserving actual HP loss 20',()=>{
    let s=battle();
    s={...s,enemies:s.enemies.map((e,i)=>i?e:{...e,currentHp:20,defenseMultiplier:30/ENEMIES_BY_ID[e.definitionId].defense})};
    const next=resolveEnemyDamage(s,{targetIds:[s.enemies[0].instanceId],power:150,kind:'ally-attack',label:'test',directCharacterDamage:true});
    expect(next.enemies[0].currentHp).toBe(0);
    expect(next.events.find(e=>e.kind==='ally-attack')).toMatchObject({finalDamage:120,actualDamage:20,combatText:{amount:120}});
  });
  it('displays lethal Enemy ACTION damage before HP clamp and keeps GUARD explicit',()=>{
    const initial=battle();
    let s={...initial,party:initial.party.map((p,i)=>({...p,currentHp:i?0:30})),enemies:initial.enemies.map((e,i)=>i?e:{...e,nextActionSkillId:'skill_attack',actionRemainingMs:0,attackMultiplier:(100+getEffectiveCharacter(initial,'warrior').stats.defense)/ENEMIES_BY_ID[e.definitionId].attack})};
    const next=tickCombat(s,1,1);
    const hit=texts(next).find(e=>e.targetType==='ally')!;
    expect(hit).toMatchObject({targetId:'warrior',amount:100,source:'enemy-action'});
    expect(combatTextLabel(hit)).toBe('-100');
    expect(next.party[0].currentHp).toBe(0);
    s={...s,party:s.party.map((p,i)=>i?p:{...p,guardCharges:1,statuses:['ability:guard']})};
    const guarded=tickCombat(s,1,1);
    expect(texts(guarded).filter(e=>e.targetType==='ally')).toEqual([expect.objectContaining({type:'blocked',targetId:'warrior'})]);
    expect(guarded.party[0].currentHp).toBe(30);
  });
  it('shows shield-reduced Special damage and independent AoE targets, never HP-clamped amounts',()=>{
    const base=battle();
    const ability={...ENEMIES_BY_ID[base.enemies[0].definitionId].specialAbilities[0],effects:[{effectType:'damage',targetType:'allParty',value:100,valueType:'flat'}]} as EnemySpecialAbility;
    const s={...base,party:base.party.map(p=>({...p,currentHp:20})),buffResources:{...base.buffResources,shields:{warrior:.4}}};
    const next=special(s,ability);
    expect(texts(next).map(e=>e.amount)).toEqual([60,100,100,100]);
    expect(texts(next).map(e=>e.targetId)).toEqual(base.party.map(p=>p.definitionId));
    expect(texts(next).every(e=>e.source==='enemy-special')).toBe(true);
    expect(next.party.every(p=>p.currentHp===0)).toBe(true);
    const zero=appendEvent(base,'ally-damaged','zero',{targetId:'warrior',finalDamage:0,amount:0});
    expect(texts(zero)).toEqual([]);
  });
  it('keeps Mage AoE and redirected Cover hits on the actual receiver',()=>{
    let s=battle();
    const damage={targetIds:s.enemies.map(e=>e.instanceId),power:120,kind:'ally-ability-damage' as const,label:'Burst',actorId:'mage',directCharacterDamage:true};
    expect(texts(resolveEnemyDamage(s,damage))).toHaveLength(3);
    s={...s,enemies:s.enemies.map((e,i)=>i?e:{...e,cover:{remainingHits:3}})};
    const next=resolveEnemyDamage(s,damage);
    expect(texts(next)).toHaveLength(3);
    expect(texts(next).every(e=>e.targetId===s.enemies[0].instanceId)).toBe(true);
    expect(new Set(texts(next).map(e=>e.id)).size).toBe(3);
  });
  it('keeps every Fighter hit, auto retarget, AoE hit, and overkill separate',()=>{
    const base=battle([{buffId:'relentless-fists',stacks:2}]);
    const s={...base,typing:{...base.typing,currentCombo:80},enemies:base.enemies.map((e,i)=>i?e:{...e,currentHp:1})};
    const next=normal(s,'martial-artist');
    expect(texts(next).map(e=>e.targetId)).toEqual([s.enemies[0].instanceId,s.enemies[1].instanceId,s.enemies[1].instanceId]);
    expect(texts(next)[0].amount).toBeGreaterThan(1);
    const aoe=normal({...base,typing:{...base.typing,currentCombo:80},runBuffs:[...base.runBuffs,{buffId:'echoing-assault',stacks:1}],buffRngState:0},'martial-artist');
    expect(texts(aoe)).toHaveLength(9);
    expect(new Set(texts(aoe).map(e=>e.id)).size).toBe(9);
  });
  it('shows DoT ticks in a large delta, including a lethal tick without dead-target repeats',()=>{
    const initial=battle();
    const s={...initial,enemies:initial.enemies.map((e,i)=>i?e:{...e,currentHp:20,burn:{remainingMs:5000,untilTickMs:1000,intervalMs:1000,damage:12,actorId:'mage' as const}})};
    const next=tickCombat(s,2200,2200);
    expect(texts(next).map(e=>e.amount)).toEqual([12,12]);
    expect(texts(next).every(e=>e.source==='damage-over-time')).toBe(true);
    expect(next.enemies[0].currentHp).toBe(0);
    expect(texts(tickCombat(next,2000,4200))).toHaveLength(2);
  });
  it('uses actual healing, suppresses zero heal, and separates revive from the next pulse',()=>{
    const base=battle();
    const max=getEffectiveCharacter(base,'warrior').stats.maxHp;
    const near={...base,party:base.party.map((p,i)=>i?p:{...p,currentHp:max-20})};
    const healed=resolveHealingPulse(near,'cleric',['warrior'],100,1);
    expect(texts(healed)).toEqual([expect.objectContaining({type:'heal',amount:20})]);
    expect(texts(resolveHealingPulse(base,'cleric',['warrior'],100,1))).toEqual([]);
    const buffs=[{buffId:'resurrection',stacks:1},{buffId:'twin-miracle',stacks:1},{buffId:'mass-healing',stacks:1}];
    const down=applyRunBuffs({...base,party:base.party.map(p=>({...p,currentHp:p.definitionId==='cleric'?50:0}))},buffs);
    const next=resolveHealingAbility(down,'cleric',50);
    expect(texts(next)).toHaveLength(8);
    expect(texts(next).filter(e=>e.targetId==='warrior').map(e=>[e.type,e.amount])).toEqual([['revive',50],['heal',50]]);
    expect(texts(next).filter(e=>e.type==='revive')).toHaveLength(3);
  });
  it('emits a single explicit instant kill instead of numeric death duplicates, excluding Boss',()=>{
    const s=battle([{buffId:'reapers-blessing',stacks:1}]);
    let seed=0;
    while(((Math.imul(seed,1664525)+1013904223)>>>0)/4294967296>=.05) seed++;
    const next=normal({...s,buffRngState:seed},'warrior');
    expect(texts(next)).toHaveLength(1);
    expect(texts(next)[0].type).toBe('instant-kill');
    expect(combatTextLabel(texts(next)[0])).toBe('INSTANT KILL');
    const boss=normal({...s,buffRngState:seed,targetEnemyId:s.enemies[2].instanceId},'warrior');
    expect(texts(boss)[0].type).toBe('damage');
  });
  it('shows Enemy healing as its actual increase, without zero-heal numbers',()=>{
    const base=battle();
    const definition=ENEMIES_BY_ID[base.enemies[0].definitionId];
    const ability={...definition.specialAbilities[0],effects:[{effectType:'heal',targetType:'self',value:100,valueType:'flat'}]} as EnemySpecialAbility;
    const s={...base,enemies:base.enemies.map((e,i)=>i?e:{...e,currentHp:definition.maxHp-10})};
    const next=special(s,ability);
    expect(texts(next)).toEqual([expect.objectContaining({targetType:'enemy',type:'heal',amount:10,source:'enemy-special'})]);
    expect(texts(special({...s,enemies:s.enemies.map((e,i)=>i?e:{...e,currentHp:definition.maxHp})},ability))).toEqual([]);
  });
});

describe('bounded per-target presentation queue',()=>{
  const event=(id:number)=>({id,sequence:id,targetId:'enemy-1',targetType:'enemy' as const,type:'damage' as const,source:'normal-attack' as const,amount:50});
  it('retains identical numbers, stable positions, original expiry, and bounded pending waves',()=>{
    const queue=enqueueCombatTexts([],Array.from({length:9},(_,i)=>event(i+1)),0);
    expect(queue).toHaveLength(9);
    expect(queue.slice(0,3).map(i=>i.slot)).toEqual([0,1,2]);
    expect(queue.slice(3,6).every(i=>i.delayMs===900)).toBe(true);
    expect(queue.slice(0,3).every(i=>i.startsAt===0 && i.expiresAt===900)).toBe(true);
    expect(queue.slice(3,6).every(i=>i.startsAt===900 && i.expiresAt===1800)).toBe(true);
    const extended=enqueueCombatTexts(queue,[event(1),event(10)],100);
    expect(extended).toHaveLength(10);
    expect(extended[0].expiresAt).toBe(900);
    expect(enqueueCombatTexts(queue,[],900)).toHaveLength(6);
    expect(enqueueCombatTexts(queue,[],2700)).toHaveLength(0);
    expect(enqueueCombatTexts([],Array.from({length:100},(_,i)=>event(i)),0)).toHaveLength(COMBAT_TEXT_CONFIG.maxQueuedPerTarget);
  });
  it('formats receiver-relative signs and revive without duplicated healing',()=>{
    expect(combatTextLabel(event(1))).toBe('50');
    expect(combatTextLabel({...event(1),targetType:'ally'})).toBe('-50');
    expect(combatTextLabel({...event(1),type:'heal'})).toBe('+50');
    expect(combatTextLabel({...event(1),type:'revive'})).toBe('REVIVE +50');
  });
});
