import { Effect } from 'effect';
import { findField } from '@/challenge/fields';
import { DeclineReason, isRuleGroup, type Combinator, type Rule, type RuleNode, type Spec } from '@/challenge/types';
import { comparison, readValue } from '@/challenge/value-kind';

export const anySpec: Spec = () => Effect.succeed({ isSatisfied: true });
export const noneSpec: Spec = () => Effect.succeed({ isSatisfied: false, silent: false, reason: DeclineReason.RULE_FAILED });

/** Short-circuits: `second` only runs (and only causes requests) if `first` is satisfied. */
export const andSpec =
  (first: Spec, second: Spec): Spec =>
  challenge =>
    Effect.flatMap(first(challenge), result => (result.isSatisfied ? second(challenge) : Effect.succeed(result)));

/** Short-circuits: `second` only runs if `first` is not satisfied. */
export const orSpec =
  (first: Spec, second: Spec): Spec =>
  challenge =>
    Effect.flatMap(first(challenge), result => (result.isSatisfied ? Effect.succeed(result) : second(challenge)));

/** Folds specs with the combinator. Empty AND is always satisfied, empty OR never. */
export const combineSpecs = (combinator: Combinator, specs: Spec[]): Spec => (combinator === 'AND' ? specs.reduce(andSpec, anySpec) : specs.reduce(orSpec, noneSpec));

/** A rule is satisfied if the relation holds between the field of the challenge and the value of the rule. A rule about a field that is not known never is. */
const ruleSpec = (rule: Rule): Spec => {
  const field = findField(rule.field);
  if (!field) {
    // Nothing is known about such a challenge, so nothing is asked either.
    return () => Effect.succeed({ isSatisfied: false, silent: rule.silent, reason: DeclineReason.RULE_FAILED, rule });
  }
  const holds = comparison(rule);
  const reason = field.declineReason?.(readValue(rule), rule.relation) ?? DeclineReason.RULE_FAILED;

  return challenge => Effect.map(field.test(challenge, holds), satisfied => (satisfied ? { isSatisfied: true } : { isSatisfied: false, silent: rule.silent, reason, rule }));
};

export const convertRule = (node: RuleNode): Spec => (isRuleGroup(node) ? combineSpecs(node.combinator, node.children.map(convertRule)) : ruleSpec(node));
