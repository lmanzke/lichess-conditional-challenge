import type { Effect } from 'effect';
import type { LiChessChallenge } from '@/challenge/lichess-schemas';
import type { Lichess } from '@/challenge/lichess-api';

export enum DeclineReason {
  RULE_FAILED = 'ruleFailed',
  TOO_LITTLE_TIME = 'toofast',
  TOO_MUCH_TIME = 'tooslow',
  BAD_TIME = 'timecontrol',
  ONLY_RATED = 'rated',
  ONLY_UNRATED = 'casual',
  NO_VARIANTS = 'standard',
  NOT_THIS_VARIANT = 'variant',
  NO_BOTS = 'nobot',
  ONLY_BOTS = 'onlybot',
}

/** The value of a rule as it is stored. What it means depends on the field and the relation of the rule, see the value kind module. */
export type RuleValue = string | number | boolean | string[] | number[];

export type SatisfiedSpecResult = { isSatisfied: true };
/** `rule` is the Rule that decided the failure. An empty OR has none, as it fails without looking at any Rule. */
export type UnsatisfiedSpecResult = { isSatisfied: false; silent: boolean; reason: DeclineReason; rule?: Rule };
export type SpecResult = SatisfiedSpecResult | UnsatisfiedSpecResult;

export type Spec = (challenge: Challenge) => Effect.Effect<SpecResult, Error, Lichess>;

export type { Challenger, DasherInfo, LiChessChallenge, Matchup, Team, TimeControl, Variant } from '@/challenge/lichess-schemas';

/** A challenge as lichess describes it, plus the name of the challenger. */
export type Challenge = LiChessChallenge & { readonly username: string };

export interface EncounterCount {
  total: number;
  today: number;
}

/** A leaf of the rule tree: compares one field of a challenge with a value. */
export type Rule = {
  readonly field: string;
  /** The code of a relation. With one that is not known, the rule is never satisfied. */
  readonly relation: string;
  readonly value: RuleValue;
  readonly silent: boolean;
};

export type Combinator = 'AND' | 'OR';

/** An inner node of the rule tree: joins its children with a combinator. */
export type RuleGroup = {
  readonly combinator: Combinator;
  readonly children: ReadonlyArray<RuleNode>;
};

export type RuleNode = Rule | RuleGroup;

export const isRuleGroup = (node: RuleNode): node is RuleGroup => 'combinator' in node;
