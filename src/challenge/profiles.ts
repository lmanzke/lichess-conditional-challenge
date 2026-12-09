import type { RuleNode } from '@/challenge/types';

/** An independent, named set of rules. Exactly one profile is active, that is the one used on lichess. */
export interface Profile {
  readonly id: string;
  readonly name: string;
  readonly ruleTree: RuleNode;
}

/** The profiles of the player. There is at least one, and the active one exists. */
export interface ProfileState {
  readonly activeId: string;
  readonly profiles: ReadonlyArray<Profile>;
}

export const defaultRules = (): RuleNode => ({ combinator: 'AND', children: [{ field: 'rating', relation: 'greater', value: 100, silent: false }] });

export const newProfile = (name: string, ruleTree: RuleNode = defaultRules()): Profile => ({ id: crypto.randomUUID(), name, ruleTree });

export const getActiveProfile = (state: ProfileState): Profile => state.profiles.find(p => p.id === state.activeId) ?? state.profiles[0];
