import { describe, expect, it } from 'vitest';
import { fields, findField } from '@/challenge/fields';
import type { Rule, RuleValue } from '@/challenge/types';
import {
  comparison,
  readValue,
  relationsOf,
  replaceText,
  setFlag,
  setRangeEnd,
  startValue,
  toggleChoice,
  typedNumber,
  valueIssue,
  type Candidate,
  type Holds,
} from '@/challenge/value-kind';

const holdsOf = (id: string): Holds => {
  const field = findField(id);
  if (!field) throw new Error(`no field ${id}`);
  return field.holds;
};

const rule = (field: string, relation: string, value: RuleValue): Rule => ({ field, relation, value, silent: false });
const holds = (field: string, relation: string, value: RuleValue, candidate: Candidate) => comparison(rule(field, relation, value))(candidate);

describe('the kind of a value', () => {
  it('should follow from the field and the relation', () => {
    expect(readValue(rule('rating', 'greater', 1500))).toMatchObject({ kind: 'number', value: 1500 });
    expect(readValue(rule('rating', 'between', [1200, 1800]))).toMatchObject({ kind: 'range', value: [1200, 1800] });
    expect(readValue(rule('rated', 'equal', 1))).toEqual({ kind: 'flag', value: true });
    expect(readValue(rule('rated', 'equal', 0))).toEqual({ kind: 'flag', value: false });
    expect(readValue(rule('variant', 'in', ['atomic']))).toMatchObject({ kind: 'choices', value: ['atomic'] });
    expect(readValue(rule('user-id', 'equal', ' bob '))).toEqual({ kind: 'text', value: 'bob' });
    expect(readValue(rule('user-id', 'in', ' bob; ;alice'))).toEqual({ kind: 'textList', value: ['bob', 'alice'], raw: ' bob; ;alice' });
  });

  it('should carry what the form needs to show it', () => {
    expect(readValue(rule('rating', 'greater', 1500))).toMatchObject({ bounds: { min: 0 } });
    expect(readValue(rule('challengeColor', 'in', []))).toMatchObject({ choices: ['black', 'white', 'random'] });
  });

  it('should be none if the field has no value for the relation', () => {
    expect(readValue(rule('user-id', 'between', [1, 2]))).toEqual({ kind: 'none' });
    expect(readValue(rule('rating', 'in', '1;2'))).toEqual({ kind: 'none' });
    expect(readValue(rule('variant', 'equal', 'atomic'))).toEqual({ kind: 'none' });
  });

  it('should be none for a relation or a field that is not known', () => {
    expect(readValue(rule('rating', 'roughly', 1500))).toEqual({ kind: 'none' });
    expect(readValue(rule('rating', '', 1500))).toEqual({ kind: 'none' });
    expect(readValue(rule('nonsense', 'equal', 'x'))).toEqual({ kind: 'none' });
  });
});

describe('relations', () => {
  it('should be the ones of what the field holds', () => {
    expect(relationsOf(holdsOf('rating'))).toEqual(['less', 'less_or_equal', 'greater', 'greater_or_equal', 'between', 'equal']);
    expect(relationsOf(holdsOf('rated'))).toEqual(['equal']);
    expect(relationsOf(holdsOf('variant'))).toEqual(['in', 'not_in']);
    expect(relationsOf(holdsOf('team-name'))).toEqual(['equal', 'not_equal', 'not_in', 'in']);
  });

  it('should let every number be compared for equality, also encounters', () => {
    expect(relationsOf(holdsOf('encounters'))).toContain('equal');
    expect(holds('encountersToday', 'equal', 0, 0)).toBe(true);
  });

  it.each(fields.map(field => field.id))('%s should start every relation with a value of the right kind', id => {
    const holds = holdsOf(id);
    for (const relation of relationsOf(holds)) {
      expect(readValue(rule(id, relation, startValue(holds, relation))).kind).not.toBe('none');
    }
  });
});

describe('comparison', () => {
  it.each([
    ['less', [true, false, false]],
    ['less_or_equal', [true, true, false]],
    ['greater', [false, false, true]],
    ['greater_or_equal', [false, true, true]],
    ['equal', [false, true, false]],
  ] as const)('%s should compare numbers below, at and above the value', (relation, expected) => {
    expect([2, 3, 4].map(candidate => holds('rating', relation, 3, candidate))).toEqual(expected);
  });

  it('should take both ends of a range in, in either order', () => {
    expect([0, 1, 2, 3, 4].map(candidate => holds('rating', 'between', [1, 3], candidate))).toEqual([false, true, true, true, false]);
    expect(holds('rating', 'between', [3, 1], 2)).toBe(true);
  });

  it('should compare flags with what is stored as 1 or 0', () => {
    expect(holds('rated', 'equal', 1, true)).toBe(true);
    expect(holds('rated', 'equal', 1, false)).toBe(false);
    expect(holds('rated', 'equal', 0, false)).toBe(true);
  });

  it('should look for a choice among the chosen ones', () => {
    expect(holds('variant', 'in', ['atomic', 'horde'], 'horde')).toBe(true);
    expect(holds('variant', 'in', ['atomic', 'horde'], 'standard')).toBe(false);
    expect(holds('variant', 'not_in', ['atomic', 'horde'], 'horde')).toBe(false);
    expect(holds('variant', 'not_in', ['atomic', 'horde'], 'standard')).toBe(true);
  });

  it('should compare a text as a whole', () => {
    expect(holds('user-id', 'equal', 'bob', 'bob')).toBe(true);
    expect(holds('user-id', 'equal', 'bob;alice', 'bob')).toBe(false);
    expect(holds('user-id', 'not_equal', 'bob', 'bob')).toBe(false);
    expect(holds('user-id', 'not_equal', 'bob', 'alice')).toBe(true);
  });

  it('should look for a text in a list separated by ;', () => {
    expect(holds('user-id', 'in', 'bob;alice', 'alice')).toBe(true);
    expect(holds('user-id', 'in', 'bob;alice', 'carol')).toBe(false);
    expect(holds('user-id', 'not_in', 'bob;alice', 'alice')).toBe(false);
    expect(holds('user-id', 'not_in', 'bob;alice', 'carol')).toBe(true);
  });

  it('should ignore the blanks around a text and around the entries of a list', () => {
    expect(holds('user-id', 'equal', ' bob ', 'bob')).toBe(true);
    expect(holds('team-name', 'in', 'lichess-swiss; my-club', 'my-club')).toBe(true);
    expect(holds('team-name', 'not_in', 'lichess-swiss; my-club', 'my-club')).toBe(false);
    expect(holds('team-name', 'in', 'a;;', '')).toBe(false);
  });

  it('should never hold for a relation or a field that is not known', () => {
    expect(holds('rating', 'roughly', 1500, 1500)).toBe(false);
    expect(holds('rating', '', 1500, 1500)).toBe(false);
    expect(holds('nonsense', 'equal', 'x', 'x')).toBe(false);
    expect(holds('nonsense', 'not_equal', 'x', 'y')).toBe(false);
  });

  it('should never hold if the field has no value for the relation', () => {
    expect(holds('user-id', 'between', [1, 2], 'bob')).toBe(false);
    expect(holds('rating', 'not_in', '1;2', 3)).toBe(false);
    expect(holds('rating', 'not_equal', 1, 3)).toBe(false);
    expect(holds('variant', 'equal', 'atomic', 'atomic')).toBe(false);
  });

  it('should never hold for a number that is none', () => {
    for (const relation of ['less', 'less_or_equal', 'greater', 'greater_or_equal', 'equal']) {
      expect(holds('rating', relation, 'many', 1500)).toBe(false);
      expect(holds('rating', relation, '', 1500)).toBe(false);
    }
    expect(holds('rating', 'between', 5, 5)).toBe(false);
  });

  it('should read numbers that were stored as text', () => {
    expect(holds('rating', 'greater', '1500', 1600)).toBe(true);
    expect(holds('rating', 'between', ['1200', '1800'], 1600)).toBe(true);
  });
});

describe('issues', () => {
  it('should not find any in a flag', () => {
    expect(valueIssue(rule('rated', 'equal', 0))).toBeUndefined();
  });

  it('should find a field that is not known', () => {
    expect(valueIssue(rule('nonsense', 'equal', 'x'))).toBe('unknownField');
    expect(valueIssue(rule('nonsense', 'nonsense', 'x'))).toBe('unknownField');
  });

  it('should find a relation that is not known, or not one of the field', () => {
    expect(valueIssue(rule('rating', 'nonsense', 5))).toBe('unknownRelation');
    expect(valueIssue(rule('rating', '', 5))).toBe('unknownRelation');
    expect(valueIssue(rule('user-id', 'between', ''))).toBe('unknownRelation');
    expect(valueIssue(rule('rating', 'not_equal', 5))).toBe('unknownRelation');
  });

  it('should find a number that is none', () => {
    expect(valueIssue(rule('rating', 'greater', 'many'))).toBe('notInteger');
  });
});

describe('edits of the form', () => {
  it('should toggle a choice', () => {
    const variants = rule('variant', 'in', ['atomic']);

    expect(toggleChoice(variants, 'horde')).toEqual(['atomic', 'horde']);
    expect(toggleChoice(variants, 'atomic')).toEqual([]);
  });

  it('should store a flag as 1 or 0', () => {
    expect(setFlag(true)).toBe(1);
    expect(setFlag(false)).toBe(0);
  });

  it('should take what is typed into a number as it is', () => {
    expect(typedNumber('1500.5')).toBe(1500.5);
    expect(typedNumber('')).toBe(0);
  });

  it('should set one end of a range', () => {
    const range = rule('rating', 'between', [1200, 1800]);

    expect(setRangeEnd(range, 0, '1000')).toEqual([1000, 1800]);
    expect(setRangeEnd(range, 1, '-')).toEqual([1200, Number.NaN]);
  });

  it('should replace an entry of a list and tidy it', () => {
    expect(replaceText(rule('team-name', 'in', 'Lichess Swiss; my-club;;lichess-swiss'), 'Lichess Swiss', 'lichess-swiss')).toBe('lichess-swiss;my-club');
  });

  it('should replace a single text only if it is the one', () => {
    expect(replaceText(rule('team-name', 'equal', ' Lichess Swiss '), 'Lichess Swiss', 'lichess-swiss')).toBe('lichess-swiss');
    expect(replaceText(rule('team-name', 'equal', 'other'), 'Lichess Swiss', 'lichess-swiss')).toBe('other');
  });
});
