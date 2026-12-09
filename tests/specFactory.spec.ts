import { Effect } from 'effect';
import { describe, expect, it, vi } from 'vitest';
import { convertRule } from '@/challenge/spec';
import { DeclineReason, type Combinator, type Rule, type RuleGroup, type Team } from '@/challenge/types';
import { makeChallenge, runSpec } from './helpers';

const team = (id: string): Team => ({ id, name: id, nbMembers: 1 });

const rule = (overrides: Partial<Rule>): Rule => ({ field: 'rating', relation: 'equal', value: '', silent: false, ...overrides });
const group = (combinator: Combinator, children: RuleGroup['children']): RuleGroup => ({ combinator, children });

describe('team rules', () => {
  it('should work for an IN relation', async () => {
    const teamsOf = vi.fn(() => Effect.succeed([team('team1')]));
    await expect(runSpec(convertRule(rule({ field: 'team-name', relation: 'in', value: 'team1' })), makeChallenge({ username: 'someone' }), { teamsOf })).resolves.toEqual({
      isSatisfied: true,
    });
    expect(teamsOf).toHaveBeenCalledWith('someone');
  });

  it('should fail for teams that do not match', async () => {
    const result = await runSpec(convertRule(rule({ field: 'team-name', relation: 'in', value: 'team2' })), makeChallenge(), { teamsOf: () => Effect.succeed([team('team1')]) });
    expect(result).toEqual({ isSatisfied: false, silent: false, reason: DeclineReason.RULE_FAILED });
  });
});

describe('rules that name what is not known', () => {
  it('should never match for a field that is not known, and not be taken for team rules', async () => {
    const teamsOf = vi.fn(() => Effect.succeed([team('team1')]));
    const result = await runSpec(convertRule(rule({ field: 'nonsense', relation: 'in', value: 'team1', silent: true })), makeChallenge(), { teamsOf });

    expect(result).toEqual({ isSatisfied: false, silent: true, reason: DeclineReason.RULE_FAILED });
    expect(teamsOf).not.toHaveBeenCalled();
  });

  it('should never match for a relation that is not known, not even as an equal', async () => {
    const result = await runSpec(convertRule(rule({ field: 'rating', relation: 'nonsense', value: 1600 })), makeChallenge());

    expect(result).toEqual({ isSatisfied: false, silent: false, reason: DeclineReason.RULE_FAILED });
  });
});

describe('encounter rules', () => {
  it('should compare against the total number of games with the current user', async () => {
    const crosstable = vi.fn(() => Effect.succeed({ nbGames: 4, users: {} }));
    const overrides = { currentUserId: Effect.succeed('me'), crosstable };
    const encounters = (relation: string) => convertRule(rule({ field: 'encounters', relation, value: 3 }));

    await expect(runSpec(encounters('greater'), makeChallenge({ username: 'other' }), overrides)).resolves.toEqual({ isSatisfied: true });
    await expect(runSpec(encounters('less'), makeChallenge({ username: 'other' }), overrides)).resolves.toEqual({
      isSatisfied: false,
      silent: false,
      reason: DeclineReason.RULE_FAILED,
    });
    expect(crosstable).toHaveBeenCalledWith('other', 'me');
  });

  it('should compare against the games of the day for encountersToday', async () => {
    const overrides = { currentUserId: Effect.succeed('me'), crosstable: () => Effect.succeed({ nbGames: 4, matchup: { nbGames: 1 }, users: {} }) };

    await expect(runSpec(convertRule(rule({ field: 'encountersToday', relation: 'equal', value: 1 })), makeChallenge(), overrides)).resolves.toEqual({ isSatisfied: true });
  });
});

describe('convertRule', () => {
  it('should decline rated rules with the matching reason and keep the silent flag', async () => {
    const result = await runSpec(convertRule(rule({ field: 'rated', value: 1, silent: true })), makeChallenge({ rated: false }));
    expect(result).toEqual({ isSatisfied: false, silent: true, reason: DeclineReason.ONLY_RATED });
  });

  it('should match challengers by their provisional rating, a missing flag meaning established', async () => {
    const provisional = rule({ field: 'provisional', value: 1 });
    const established = rule({ field: 'provisional', value: 0 });
    const newcomer = makeChallenge({ challenger: { rating: 1500, id: 'new', provisional: true } });
    const regular = makeChallenge({ challenger: { rating: 1500, id: 'old', provisional: false } });
    const unknown = makeChallenge();

    expect(await runSpec(convertRule(provisional), newcomer)).toEqual({ isSatisfied: true });
    expect(await runSpec(convertRule(provisional), regular)).toMatchObject({ isSatisfied: false });
    expect(await runSpec(convertRule(established), regular)).toEqual({ isSatisfied: true });
    expect(await runSpec(convertRule(established), unknown)).toEqual({ isSatisfied: true });
    expect(await runSpec(convertRule(established), newcomer)).toMatchObject({ isSatisfied: false });
  });

  it('should decline variants depending on the allowed variants', async () => {
    const challenge = makeChallenge({ variant: { key: 'atomic' } });
    expect(await runSpec(convertRule(rule({ field: 'variant', relation: 'in', value: ['standard'] })), challenge)).toMatchObject({ reason: DeclineReason.NO_VARIANTS });
    expect(await runSpec(convertRule(rule({ field: 'variant', relation: 'in', value: ['standard', 'horde'] })), challenge)).toMatchObject({
      reason: DeclineReason.NOT_THIS_VARIANT,
    });
  });

  it('should parse string values of numeric rules', async () => {
    const result = await runSpec(convertRule(rule({ field: 'rating', relation: 'between', value: ['1500', '1700'] })), makeChallenge());
    expect(result).toEqual({ isSatisfied: true });
  });

  it('should not request anything for the second operand of a satisfied OR', async () => {
    const either = group('OR', [rule({ relation: 'greater', value: '1000' }), rule({ field: 'team-name', value: 'x' })]);
    await expect(runSpec(convertRule(either), makeChallenge())).resolves.toEqual({ isSatisfied: true });
  });

  it('should combine AND groups, failing with the first unsatisfied rule', async () => {
    const both = group('AND', [rule({ relation: 'greater', value: '1000' }), rule({ relation: 'less', value: '1000' }), rule({ field: 'team-name', value: 'x' })]);
    await expect(runSpec(convertRule(both), makeChallenge())).resolves.toMatchObject({ isSatisfied: false });
  });
});
