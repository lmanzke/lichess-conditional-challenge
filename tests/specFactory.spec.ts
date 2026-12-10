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
    expect(result).toMatchObject({ isSatisfied: false, silent: false, reason: DeclineReason.RULE_FAILED });
  });
});

describe('rules that name what is not known', () => {
  it('should never match for a field that is not known, and not be taken for team rules', async () => {
    const teamsOf = vi.fn(() => Effect.succeed([team('team1')]));
    const result = await runSpec(convertRule(rule({ field: 'nonsense', relation: 'in', value: 'team1', silent: true })), makeChallenge(), { teamsOf });

    expect(result).toMatchObject({ isSatisfied: false, silent: true, reason: DeclineReason.RULE_FAILED });
    expect(teamsOf).not.toHaveBeenCalled();
  });

  it('should never match for a relation that is not known, not even as an equal', async () => {
    const result = await runSpec(convertRule(rule({ field: 'rating', relation: 'nonsense', value: 1600 })), makeChallenge());

    expect(result).toMatchObject({ isSatisfied: false, silent: false, reason: DeclineReason.RULE_FAILED });
  });
});

describe('encounter rules', () => {
  it('should compare against the total number of games with the current user', async () => {
    const crosstable = vi.fn(() => Effect.succeed({ nbGames: 4, users: {} }));
    const overrides = { currentUserId: Effect.succeed('me'), crosstable };
    const encounters = (relation: string) => convertRule(rule({ field: 'encounters', relation, value: 3 }));

    await expect(runSpec(encounters('greater'), makeChallenge({ username: 'other' }), overrides)).resolves.toEqual({ isSatisfied: true });
    await expect(runSpec(encounters('less'), makeChallenge({ username: 'other' }), overrides)).resolves.toMatchObject({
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
    expect(result).toMatchObject({ isSatisfied: false, silent: true, reason: DeclineReason.ONLY_RATED });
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

  it.each([
    ['greater', DeclineReason.TOO_LITTLE_TIME],
    ['greater_or_equal', DeclineReason.TOO_LITTLE_TIME],
    ['less', DeclineReason.TOO_MUCH_TIME],
    ['less_or_equal', DeclineReason.TOO_MUCH_TIME],
    ['equal', DeclineReason.BAD_TIME],
    ['between', DeclineReason.BAD_TIME],
  ])('should decline a time limit rule with relation %s as %s', async (relation, reason) => {
    // The challenge has 300 seconds, so only a minimum above and a maximum below are failed.
    const value = { between: [1000, 2000], less: 100, less_or_equal: 100 }[relation] ?? 1000;
    const result = await runSpec(convertRule(rule({ field: 'limitSeconds', relation, value })), makeChallenge());
    expect(result).toMatchObject({ isSatisfied: false, reason });
  });

  it('should decline the increment and the type of the time control as a bad time control', async () => {
    const increment = rule({ field: 'incrementSeconds', relation: 'greater', value: 100 });
    const type = rule({ field: 'timecontrolType', relation: 'in', value: ['correspondence'] });

    expect(await runSpec(convertRule(increment), makeChallenge())).toMatchObject({ reason: DeclineReason.BAD_TIME });
    expect(await runSpec(convertRule(type), makeChallenge())).toMatchObject({ reason: DeclineReason.BAD_TIME });
  });

  it('should match bots by their title and decline with the reason of the flag', async () => {
    const bot = makeChallenge({ challenger: { rating: 2000, id: 'b', title: 'BOT' } });
    const human = makeChallenge({ challenger: { rating: 2000, id: 'h', title: 'GM' } });
    const untitled = makeChallenge();
    const onlyBots = convertRule(rule({ field: 'bot', value: 1 }));
    const noBots = convertRule(rule({ field: 'bot', value: 0 }));

    expect(await runSpec(onlyBots, bot)).toEqual({ isSatisfied: true });
    expect(await runSpec(noBots, human)).toEqual({ isSatisfied: true });
    expect(await runSpec(noBots, untitled)).toEqual({ isSatisfied: true });
    expect(await runSpec(onlyBots, human)).toMatchObject({ isSatisfied: false, reason: DeclineReason.ONLY_BOTS });
    expect(await runSpec(onlyBots, untitled)).toMatchObject({ isSatisfied: false, reason: DeclineReason.ONLY_BOTS });
    expect(await runSpec(noBots, bot)).toMatchObject({ isSatisfied: false, reason: DeclineReason.NO_BOTS });
  });

  it('should match the title of the challenger, someone without one being none of them', async () => {
    const master = makeChallenge({ challenger: { rating: 2500, id: 'm', title: 'IM' } });
    const untitled = makeChallenge();
    const in_ = convertRule(rule({ field: 'title', relation: 'in', value: ['GM', 'IM'] }));
    const notIn = convertRule(rule({ field: 'title', relation: 'not_in', value: ['GM', 'IM'] }));

    expect(await runSpec(in_, master)).toEqual({ isSatisfied: true });
    expect(await runSpec(in_, untitled)).toMatchObject({ isSatisfied: false });
    expect(await runSpec(notIn, untitled)).toEqual({ isSatisfied: true });
    expect(await runSpec(notIn, master)).toMatchObject({ isSatisfied: false });
  });

  it('should match the speed of the time control and decline other ones as a bad time control', async () => {
    const blitz = makeChallenge();
    const bullet = makeChallenge({ timeControl: { type: 'clock', limit: 60, increment: 0 } });
    const onlyBlitz = convertRule(rule({ field: 'speed', relation: 'in', value: ['blitz'] }));

    expect(await runSpec(onlyBlitz, blitz)).toEqual({ isSatisfied: true });
    expect(await runSpec(onlyBlitz, bullet)).toMatchObject({ isSatisfied: false, reason: DeclineReason.BAD_TIME });
    expect(await runSpec(convertRule(rule({ field: 'speed', relation: 'in', value: ['rapid'] })), makeChallenge({ speed: 'rapid' }))).toEqual({ isSatisfied: true });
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

describe('the rule that decided a failure', () => {
  const [passing, tooLow, tooHigh] = [
    rule({ relation: 'greater', value: 1000 }),
    rule({ relation: 'greater', value: 1700, silent: true }),
    rule({ relation: 'less', value: 1000 }),
  ];

  it('should be the rule that failed', async () => {
    expect(await runSpec(convertRule(tooHigh), makeChallenge())).toMatchObject({ rule: tooHigh });
  });

  it('should be the first failing rule of an AND', async () => {
    const result = await runSpec(convertRule(group('AND', [passing, tooLow, tooHigh])), makeChallenge());
    expect(result).toMatchObject({ isSatisfied: false, silent: true, rule: tooLow });
  });

  it('should be the last rule of an OR, which is as silent as it is', async () => {
    const result = await runSpec(convertRule(group('OR', [tooHigh, tooLow])), makeChallenge());
    expect(result).toMatchObject({ isSatisfied: false, silent: true, rule: tooLow });
  });

  it('should be found in a nested group', async () => {
    const result = await runSpec(convertRule(group('AND', [passing, group('OR', [tooHigh, tooHigh])])), makeChallenge());
    expect(result).toMatchObject({ rule: tooHigh });
  });

  it('should be the rule with a field or relation that is not known', async () => {
    const unknownField = rule({ field: 'nonsense' });
    const unknownRelation = rule({ relation: 'roughly' });

    expect(await runSpec(convertRule(unknownField), makeChallenge())).toMatchObject({ rule: unknownField });
    expect(await runSpec(convertRule(unknownRelation), makeChallenge())).toMatchObject({ rule: unknownRelation });
  });

  it('should be none for an empty OR', async () => {
    const result = await runSpec(convertRule(group('OR', [])), makeChallenge());
    expect(result).toEqual({ isSatisfied: false, silent: false, reason: DeclineReason.RULE_FAILED });
  });
});
