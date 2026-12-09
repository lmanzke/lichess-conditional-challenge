import { Option } from 'effect';
import { describe, expect, it } from 'vitest';
import { exportProfiles, parseImport } from '@/challenge/profile-format';
import { newProfile } from '@/challenge/profiles';
import type { RuleGroup, RuleNode } from '@/challenge/types';

const rules = (value: number): RuleGroup => ({ combinator: 'AND', children: [{ field: 'rating', relation: 'greater', value, silent: false }] });

/** The same tree as `rules`, written the way versions before the rename stored it. */
const oldRules = (value: number) => ({
  condition: 'AND',
  rules: [{ id: 'rating', operator: 'greater', value, silent: false, rules: [], condition: undefined }],
  id: '',
  operator: '',
  value: '',
  silent: false,
});

describe('export and import', () => {
  it('should round trip profiles with new ids', () => {
    const profiles = [newProfile('Bullet', rules(1)), newProfile('Correspondence', rules(2))];
    const imported = Option.getOrThrow(parseImport(exportProfiles(profiles)));

    expect(imported.map(({ name, ruleTree }) => ({ name, ruleTree }))).toEqual(profiles.map(({ name, ruleTree }) => ({ name, ruleTree })));
    expect(imported.every((profile, index) => profile.id !== profiles[index].id)).toBe(true);
  });

  it('should reject anything that is not an export', () => {
    for (const text of ['', 'not json', '{}', '[]', '{"format":"other","version":1,"profiles":[]}']) {
      expect(Option.isNone(parseImport(text))).toBe(true);
    }
    expect(Option.isNone(parseImport(exportProfiles([])))).toBe(true);
    expect(Option.isNone(parseImport(JSON.stringify({ format: 'lichess-conditional-challenge-profiles', version: 1, profiles: [{ name: 'x', rules: { rules: 5 } }] })))).toBe(true);
  });

  it('should complete rules of an export of version 1 and name blank profiles', () => {
    const text = JSON.stringify({
      format: 'lichess-conditional-challenge-profiles',
      version: 1,
      profiles: [{ name: ' ', rules: { condition: 'AND', rules: [{ id: 'rating', operator: 'greater', value: 1 }] } }],
    });
    const [profile] = Option.getOrThrow(parseImport(text));

    expect(profile.name).toBe('Profile');
    expect(profile.ruleTree).toEqual({ combinator: 'AND', children: [{ field: 'rating', relation: 'greater', value: 1, silent: false }] });
  });
});

describe('export of version 2', () => {
  it('should be written with the current format version and the new rule shape', () => {
    const document = JSON.parse(exportProfiles([newProfile('A', rules(1))]));

    expect(document).toEqual({ format: 'lichess-conditional-challenge-profiles', version: 2, profiles: [{ name: 'A', ruleTree: rules(1) }] });
  });

  it('should import an export of version 1 like one of version 2', () => {
    const v1 = JSON.stringify({ format: 'lichess-conditional-challenge-profiles', version: 1, profiles: [{ name: 'A', rules: oldRules(1) }] });
    const v2 = JSON.stringify({ format: 'lichess-conditional-challenge-profiles', version: 2, profiles: [{ name: 'A', ruleTree: rules(1) }] });
    const trees = (text: string) => Option.getOrThrow(parseImport(text)).map((profile): RuleNode => profile.ruleTree);

    expect(trees(v1)).toEqual(trees(v2));
  });

  it('should reject a version it does not know', () => {
    expect(Option.isNone(parseImport(JSON.stringify({ format: 'lichess-conditional-challenge-profiles', version: 3, profiles: [{ name: 'A', ruleTree: rules(1) }] })))).toBe(true);
  });
});
