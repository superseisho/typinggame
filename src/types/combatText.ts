export type CombatTextType = 'damage' | 'heal' | 'revive' | 'blocked' | 'instant-kill';
export type CombatTextSource = 'normal-attack' | 'ability' | 'enemy-action' | 'enemy-special' | 'damage-over-time' | 'buff' | 'revive' | 'other';
export interface CombatTextEvent {
  readonly id: number;
  readonly sequence: number;
  readonly targetType: 'ally' | 'enemy';
  readonly targetId: string;
  readonly type: CombatTextType;
  readonly source: CombatTextSource;
  readonly amount?: number;
}
