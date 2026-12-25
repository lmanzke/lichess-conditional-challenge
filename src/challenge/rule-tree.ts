import { fields, findField } from '@/challenge/fields';
import type { Translate } from '@/i18n';
import { isRuleGroup, type Combinator, type Rule, type RuleGroup, type RuleNode, type RuleValue } from '@/challenge/types';
import { describeValue, isRelation, relationsOf, settleNumbers, startValue, valueIssue, valueIssues, type RelationCode } from '@/challenge/value-kind';

export const newRule = (fieldId = 'rating'): Rule => {
  const field = findField(fieldId) ?? fields[0];
  const relation = relationsOf(field.holds)[0];
  return { field: field.id, relation, value: startValue(field.holds, relation), silent: false };
};

export const newGroup = (): RuleGroup => ({ combinator: 'AND', children: [newRule()] });

// Editing. Nodes are immutable, so every operation returns the changed node.

/** Another field starts over with the value of its own, only the silent flag is kept. */
export const setField = (rule: Rule, fieldId: string): Rule => ({ ...newRule(fieldId), silent: rule.silent });

/** Another relation starts over with a value that fits it. */
export const setRelation = (rule: Rule, relation: RelationCode): Rule => {
  const field = findField(rule.field);
  return { ...rule, relation, value: field ? startValue(field.holds, relation) : rule.value };
};

export const setValue = (rule: Rule, value: RuleValue): Rule => ({ ...rule, value });

/** Makes the numbers of a rule valid ones, which is only done once the input is left, as typing passes through values that are not allowed. */
export const settle = (rule: Rule): Rule => setValue(rule, settleNumbers(rule));

export const setSilent = (rule: Rule, silent: boolean): Rule => ({ ...rule, silent });

export const setCombinator = (group: RuleGroup, combinator: Combinator): RuleGroup => ({ ...group, combinator });

export const addChild = (group: RuleGroup, child: RuleNode): RuleGroup => ({ ...group, children: [...group.children, child] });

export const removeChild = (group: RuleGroup, index: number): RuleGroup => ({ ...group, children: group.children.filter((_, i) => i !== index) });

export const replaceChild = (group: RuleGroup, index: number, next: RuleNode): RuleGroup => ({
  ...group,
  children: group.children.map((child, i) => (i === index ? next : child)),
});

/** A plain text outline of a rule tree, as bullet lines. A challenge is accepted if the outline holds. */
export const describeRule = (node: RuleNode, t: Translate, depth = 0): string => {
  const indent = '  '.repeat(depth);
  if (!isRuleGroup(node)) {
    // What is not known has no name, so it is called what the rule calls it.
    const field = findField(node.field) ? t(`fields.${node.field}`) : node.field;
    const relation = isRelation(node.relation) ? t(`relations.${node.relation}`) : node.relation;
    const silent = node.silent ? ` (${t('describe.silent')})` : '';
    return `${indent}• ${field} ${relation} ${describeValue(node, t)}${silent}`;
  }
  const head = `${indent}${depth === 0 ? '' : '• '}${t(node.combinator === 'OR' ? 'describe.anyOf' : 'describe.allOf')}:`;
  return [head, ...node.children.map(child => describeRule(child, t, depth + 1))].join('\n');
};

/** The outline of what a profile asks for, one rule per line. That all of them have to hold goes without saying, so only an OR has a heading. */
export const describeRules = (tree: RuleNode, t: Translate): string => {
  if (isRuleGroup(tree) && tree.combinator === 'OR') return describeRule(tree, t);
  const rules = isRuleGroup(tree) ? tree.children : [tree];
  return rules.map(rule => describeRule(rule, t).replace(/^• /, '')).join('\n');
};

/** Everything that can be wrong with a node of a rule tree. Each has a message `issues.<issue>`. */
export const ruleIssues = ['emptyGroup', ...valueIssues] as const;
export type RuleIssue = (typeof ruleIssues)[number];

/** What is wrong with this node itself (not with its children). Such a rule is saved anyway, but can never match or never fail as intended. */
export const ruleIssue = (node: RuleNode): RuleIssue | undefined => {
  if (isRuleGroup(node)) {
    return node.children.length === 0 ? 'emptyGroup' : undefined;
  }
  return valueIssue(node);
};

export const countIssues = (node: RuleNode): number => (ruleIssue(node) ? 1 : 0) + (isRuleGroup(node) ? node.children.reduce((sum, child) => sum + countIssues(child), 0) : 0);
