import type { Predicate } from 'effect';
import { findField } from '@/challenge/fields';
import type { Translate } from '@/i18n';
import type { Rule, RuleValue } from '@/challenge/types';

// The Value of a Rule is stored loosely (a number, a string, 1 or 0, an array), and what it means depends on the Field and the Relation of
// the Rule. This module is the only place that reads the stored form. Everything else asks for the Value, which says what kind it is.

/** How relations are written down in stored rules. */
export type RelationCode = 'equal' | 'not_equal' | 'in' | 'not_in' | 'less' | 'less_or_equal' | 'greater' | 'greater_or_equal' | 'between';

/** What a Field reads from a Challenge, to be compared with a Value. */
export type Candidate = string | number | boolean;

interface NumberBounds {
  /** The smallest number that makes sense. */
  readonly min?: number;
  /** The numbers that actually occur. A rule outside of them is allowed, but pointless. */
  readonly plausible?: { readonly min: number; readonly max: number };
  /** What a new rule starts with (and the center of a new range), instead of 0. */
  readonly start?: number;
}

/** What a Field holds. Together with the Relation of a Rule this decides the kind of its Value. */
export type Holds =
  | ({ readonly kind: 'number' } & NumberBounds)
  | { readonly kind: 'flag' }
  /** One of the keys. Their labels are the messages `values.<field id>.<key>`. */
  | { readonly kind: 'choices'; readonly choices: ReadonlyArray<string> }
  | { readonly kind: 'text' };

/** The Value of a Rule, read from its stored form. */
export type Value =
  | { readonly kind: 'number'; readonly bounds: NumberBounds; readonly value: number }
  | { readonly kind: 'range'; readonly bounds: NumberBounds; readonly value: readonly [number, number] }
  | { readonly kind: 'flag'; readonly value: boolean }
  | { readonly kind: 'choices'; readonly choices: ReadonlyArray<string>; readonly value: ReadonlyArray<string> }
  | { readonly kind: 'text'; readonly value: string }
  /** `raw` is the list as it was typed, entries separated by ';'. */
  | { readonly kind: 'textList'; readonly value: ReadonlyArray<string>; readonly raw: string }
  /** There is no Value: the Field or the Relation of the Rule is not known, or they do not go together. Such a Rule is never satisfied. */
  | { readonly kind: 'none' };

/** Everything that can be wrong with the Value of a rule. */
export const valueIssues = ['unknownField', 'unknownRelation', 'noChoice', 'emptyValue', 'rangeReversed', 'belowMinimum', 'notInteger', 'implausible'] as const;
export type ValueIssue = (typeof valueIssues)[number];

const relationsOfKind: { readonly [K in Holds['kind']]: ReadonlyArray<RelationCode> } = {
  number: ['less', 'less_or_equal', 'greater', 'greater_or_equal', 'between', 'equal'],
  flag: ['equal'],
  choices: ['in', 'not_in'],
  text: ['equal', 'not_equal', 'not_in', 'in'],
};

const allRelations: ReadonlyArray<string> = Object.values(relationsOfKind).flat();

/** True for the code of a Relation that exists. A rule can hold one that does not: it may be from a newer version, or edited by hand. */
export const isRelation = (code: string): code is RelationCode => allRelations.includes(code);

/** The Relations that make sense for what a Field holds. A new Rule starts with the first. */
export const relationsOf = (holds: Holds): ReadonlyArray<RelationCode> => relationsOfKind[holds.kind];

const toNumber = (stored: unknown): number => {
  if (typeof stored === 'number') return stored;
  return typeof stored === 'string' && stored.trim() !== '' ? Number(stored) : Number.NaN;
};

const toText = (stored: RuleValue): string => {
  if (Array.isArray(stored)) return stored.join(';');
  return String(stored);
};

const parseList = (raw: string): string[] =>
  raw
    .split(';')
    .map(entry => entry.trim())
    .filter(entry => entry !== '');

const read = (holds: Holds | undefined, relation: string, stored: RuleValue): Value => {
  if (!holds || !isRelation(relation) || !relationsOf(holds).includes(relation)) {
    return { kind: 'none' };
  }
  switch (holds.kind) {
    case 'number':
      if (relation !== 'between') return { kind: 'number', bounds: holds, value: toNumber(stored) };
      return { kind: 'range', bounds: holds, value: Array.isArray(stored) ? [toNumber(stored[0]), toNumber(stored[1])] : [Number.NaN, Number.NaN] };
    case 'flag':
      return { kind: 'flag', value: !!stored };
    case 'choices':
      return { kind: 'choices', choices: holds.choices, value: Array.isArray(stored) ? stored.map(String) : [] };
    case 'text': {
      const raw = toText(stored);
      return relation === 'equal' || relation === 'not_equal' ? { kind: 'text', value: raw.trim() } : { kind: 'textList', value: parseList(raw), raw };
    }
  }
};

/** The Value of a rule. Its kind follows from the Field and the Relation of the rule. */
export const readValue = (rule: Rule): Value => read(findField(rule.field)?.holds, rule.relation, rule.value);

/** The stored value a new rule starts with. */
export const startValue = (holds: Holds, relation: RelationCode): RuleValue => {
  switch (holds.kind) {
    case 'number': {
      if (relation !== 'between') return holds.start ?? 0;
      return holds.start === undefined ? [0, 0] : [holds.start - 300, holds.start + 300];
    }
    case 'flag':
      return 1;
    case 'choices':
      return [];
    case 'text':
      return '';
  }
};

const numbersIssue = (bounds: NumberBounds, numbers: ReadonlyArray<number>): ValueIssue | undefined => {
  const { min, plausible } = bounds;
  if (numbers.some(n => !Number.isInteger(n))) return 'notInteger';
  if (min !== undefined && numbers.some(n => n < min)) return 'belowMinimum';
  if (plausible && numbers.some(n => n < plausible.min || n > plausible.max)) return 'implausible';
  return undefined;
};

/** What is wrong with the Value of a rule. Such a rule is saved anyway, but can never match or never fail as intended. */
export const valueIssue = (rule: Rule): ValueIssue | undefined => {
  const value = readValue(rule);
  switch (value.kind) {
    case 'number':
      return numbersIssue(value.bounds, [value.value]);
    case 'range':
      return numbersIssue(value.bounds, value.value) ?? (value.value[0] > value.value[1] ? 'rangeReversed' : undefined);
    case 'choices':
      return value.value.length > 0 ? undefined : 'noChoice';
    case 'text':
      return value.value !== '' ? undefined : 'emptyValue';
    case 'textList':
      return value.value.length > 0 ? undefined : 'emptyValue';
    case 'flag':
      return undefined;
    case 'none':
      // The relation is not known, or it is not one of this field.
      return findField(rule.field) ? 'unknownRelation' : 'unknownField';
  }
};

/** The Value of a rule as it reads in the outline of a rule tree. */
export const describeValue = (rule: Rule, t: Translate): string => {
  const value = readValue(rule);
  const label = (key: string | number) => t(`values.${rule.field}.${key}`);
  switch (value.kind) {
    case 'number':
      return String(value.value);
    case 'range':
      return value.value.join(` ${t('rule.and')} `);
    case 'flag':
      return label(value.value ? 1 : 0);
    case 'choices':
      return value.value.map(label).join(', ');
    case 'text':
      return value.value;
    case 'textList':
      return value.raw;
    case 'none':
      return toText(rule.value);
  }
};

const never = () => false;

const numberComparisons: { readonly [K in RelationCode]?: (candidate: number, value: number) => boolean } = {
  less: (candidate, value) => candidate < value,
  less_or_equal: (candidate, value) => candidate <= value,
  greater: (candidate, value) => candidate > value,
  greater_or_equal: (candidate, value) => candidate >= value,
  equal: (candidate, value) => candidate === value,
};

/**
 * Whether the Relation of the rule holds between what a Field read from a Challenge and the Value of the rule.
 * A Value that cannot be read (like a number that is none) holds for nothing.
 */
export const comparison = (rule: Rule): Predicate.Predicate<Candidate> => {
  const value = readValue(rule);
  const relation = rule.relation;
  const negated = relation === 'not_equal' || relation === 'not_in';
  switch (value.kind) {
    case 'number': {
      const compare = (isRelation(relation) ? numberComparisons[relation] : undefined) ?? never;
      return candidate => typeof candidate === 'number' && compare(candidate, value.value);
    }
    case 'range': {
      const [from, to] = [Math.min(...value.value), Math.max(...value.value)];
      return candidate => typeof candidate === 'number' && candidate >= from && candidate <= to;
    }
    case 'flag':
      return candidate => candidate === value.value;
    case 'text':
      return candidate => (String(candidate) === value.value) !== negated;
    case 'choices':
    case 'textList':
      return candidate => value.value.includes(String(candidate)) !== negated;
    case 'none':
      return never;
  }
};

// Edits of the form. Each returns the stored value the rule has afterwards.

/** Adds the choice to the chosen ones, or takes it away if it is among them. */
export const toggleChoice = (rule: Rule, key: string): RuleValue => {
  const value = readValue(rule);
  if (value.kind !== 'choices') return rule.value;
  return value.value.includes(key) ? value.value.filter(chosen => chosen !== key) : [...value.value, key];
};

export const setFlag = (on: boolean): RuleValue => (on ? 1 : 0);

/** What was typed into a number input, as it is. It is only made a valid number by `settleNumbers`. */
export const typedNumber = (typed: string): RuleValue => Number(typed);

/** Sets the start (0) or the end (1) of a range to what was typed. */
export const setRangeEnd = (rule: Rule, index: 0 | 1, typed: string): RuleValue => {
  const value = readValue(rule);
  const range = value.kind === 'range' ? [...value.value] : [0, 0];
  range[index] = Number(typed);
  return range;
};

const settle = (bounds: NumberBounds, n: number): number => {
  const whole = Number.isFinite(n) ? Math.round(n) : 0;
  return bounds.min === undefined ? whole : Math.max(bounds.min, whole);
};

/**
 * Rounds the numbers of a rule and keeps them within the minimum. This is only done once an input is left, as typing passes through
 * values that are not allowed (like a minus sign).
 */
export const settleNumbers = (rule: Rule): RuleValue => {
  const value = readValue(rule);
  if (value.kind === 'number') return settle(value.bounds, value.value);
  if (value.kind === 'range') return value.value.map(n => settle(value.bounds, n));
  return rule.value;
};

/** Replaces a text, or every entry of a list that is this text, by another. A list is tidied on the way: no blanks, nothing twice. */
export const replaceText = (rule: Rule, from: string, to: string): RuleValue => {
  const value = readValue(rule);
  if (value.kind === 'text') return value.value === from ? to : rule.value;
  if (value.kind !== 'textList') return rule.value;
  return [...new Set(value.value.map(entry => (entry === from ? to : entry)))].join(';');
};
