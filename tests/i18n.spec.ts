import { describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';
import { fields } from '@/challenge/fields';
import { describeRule, describeRules, newGroup, newRule, ruleIssues } from '@/challenge/rule-tree';
import { relationsOf } from '@/challenge/value-kind';
import { de, en } from '@/i18n/messages';

const translator = (locale: 'en' | 'de') => {
  const i18n = createI18n({ legacy: false, locale, messages: { en, de } });
  return (key: string, named?: Record<string, unknown>) => i18n.global.t(key, named ?? {});
};

describe('describeRule', () => {
  it('should describe a rule tree in the chosen language', () => {
    const rule = { ...newGroup(), children: [{ ...newRule(), field: 'rated', relation: 'equal', value: 1, silent: true }] };

    expect(describeRule(rule, translator('en'))).toBe('All of:\n  • Rated equal Yes (declined silently)');
    expect(describeRule(rule, translator('de'))).toBe('Alle von:\n  • Gewertet gleich Ja (still abgelehnt)');
  });

  it('should name a field or a relation that is not known as it is stored', () => {
    const rule = { ...newGroup(), children: [{ field: 'nonsense', relation: 'roughly', value: 'x', silent: false }] };

    expect(describeRule(rule, translator('en'))).toBe('All of:\n  • nonsense roughly x');
  });

  it('should translate placeholders', () => {
    expect(translator('de')('profile.copyOf', { name: 'A' })).toBe('A (Kopie)');
  });
});

describe('describeRules', () => {
  const rated = { ...newRule('rated'), relation: 'equal', value: 1 };
  const bot = { ...newRule('bot'), relation: 'equal', value: 0, silent: true };

  it('should list the rules that all have to hold without a heading, but head a group in them', () => {
    const tree = { combinator: 'AND' as const, children: [rated, { combinator: 'OR' as const, children: [rated, bot] }] };

    expect(describeRules(tree, translator('en'))).toBe('Rated equal Yes\nAny of:\n  • Rated equal Yes\n  • Bot equal No (declined silently)');
  });

  it('should say when only one of the rules has to hold', () => {
    expect(describeRules({ combinator: 'OR', children: [rated, bot] }, translator('en'))).toBe('Any of:\n  • Rated equal Yes\n  • Bot equal No (declined silently)');
  });

  it('should describe a single rule', () => {
    expect(describeRules(rated, translator('en'))).toBe('Rated equal Yes');
  });
});

describe('messages', () => {
  const messageOf = (messages: unknown, key: string) =>
    key.split('.').reduce<unknown>((node, part) => (typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[part] : undefined), messages);

  const valueKeys = (id: string, holds: (typeof fields)[number]['holds']) => {
    if (holds.kind === 'choices') return holds.choices.map(choice => `values.${id}.${choice}`);
    return holds.kind === 'flag' ? [`values.${id}.1`, `values.${id}.0`] : [];
  };
  const needed = [
    ...fields.flatMap(({ id, holds }) => [`fields.${id}`, ...relationsOf(holds).map(relation => `relations.${relation}`), ...valueKeys(id, holds)]),
    ...ruleIssues.map(issue => `issues.${issue}`),
    ...['preview', 'previewNone', 'verdicts.match', 'verdicts.declined', 'verdicts.skipped', 'previewSummary'].map(key => `challenge.${key}`),
  ];

  it.each([
    ['en', en],
    ['de', de],
  ])('%s should have every message that fields, relations, values and issues need', (_locale, messages) => {
    expect(needed.filter(key => typeof messageOf(messages, key) !== 'string')).toEqual([]);
  });
});
