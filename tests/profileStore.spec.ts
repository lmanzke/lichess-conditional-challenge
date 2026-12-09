import { Effect } from 'effect';
import { describe, expect, it, vi } from 'vitest';
import { ProfileStore, type StorageChanges } from '@/challenge/profile-store';
import { defaultRules, getActiveProfile, newProfile } from '@/challenge/profiles';
import type { RuleGroup } from '@/challenge/types';
import { fakeStorage } from './helpers';

const run = <A>(effect: Effect.Effect<A, Error>) => Effect.runPromise(effect);

// The keys of the storage are part of the format (see ADR 0001), so they are spelled out here.
const INDEX_KEY = 'lichessProfiles2';
const OLD_INDEX_KEY = 'lichessProfiles';
const LEGACY_RULES_KEY = 'lichessTeamRules';

const rules = (value: number): RuleGroup => ({ combinator: 'AND', children: [{ field: 'rating', relation: 'greater', value, silent: false }] });

/** Two pages (like the options page and a lichess tab) that share one storage. */
const twoPages = () => {
  const storage = fakeStorage();
  const [a, b] = [newProfile('A', rules(1)), newProfile('B', rules(2))];
  return { storage, options: ProfileStore.make(storage), lichess: ProfileStore.make(storage), a, b };
};

describe('save', () => {
  it('should store the edits and return what was stored', async () => {
    const { options, a, b } = twoPages();
    await run(options.load);

    const saved = await run(options.save({ activeId: b.id, profiles: [a, b] }));

    expect(saved).toEqual({ activeId: b.id, profiles: [a, b] });
    expect(await run(options.load)).toEqual(saved);
  });

  it('should keep a profile that was switched on lichess in the meantime', async () => {
    const { options, lichess, a, b } = twoPages();
    await run(options.load);
    await run(options.save({ activeId: a.id, profiles: [a, b] }));
    await run(lichess.load);
    await run(options.load);

    await run(lichess.setActive(b.id));
    const saved = await run(options.save({ activeId: a.id, profiles: [a, { ...b, name: 'Edited' }] }));

    expect(saved.activeId).toBe(b.id);
    expect(saved.profiles[1].name).toBe('Edited');
  });

  it('should prefer a profile that was chosen on the page itself', async () => {
    const { options, lichess, a, b } = twoPages();
    await run(options.save({ activeId: a.id, profiles: [a, b] }));
    await run(options.load);

    await run(lichess.setActive(b.id));
    const saved = await run(options.save({ activeId: a.id, profiles: [a, b] }));

    expect(saved.activeId).toBe(b.id);
    const chosen = await run(options.save({ activeId: a.id, profiles: [a, b] }));
    expect(chosen.activeId).toBe(a.id);
  });

  it('should ignore a stored active profile that does not exist any more', async () => {
    const { options, lichess, a, b } = twoPages();
    await run(options.save({ activeId: b.id, profiles: [a, b] }));
    await run(options.load);

    await run(lichess.setActive(b.id));
    const saved = await run(options.save({ activeId: a.id, profiles: [a] }));

    expect(saved.activeId).toBe(a.id);
  });
});

describe('setActive', () => {
  it('should only write the index, and ignore unknown profiles', async () => {
    const { storage, options, a, b } = twoPages();
    await run(options.save({ activeId: a.id, profiles: [a, b] }));
    const set = vi.spyOn(storage, 'set');

    await run(options.setActive(b.id));
    expect(set).toHaveBeenCalledTimes(1);
    expect(Object.keys(set.mock.calls[0][0])).toEqual([INDEX_KEY]);

    await run(options.setActive('unknown'));
    expect((await run(options.load)).activeId).toBe(b.id);
  });
});

describe('activeRuleTree', () => {
  it('should be the rule tree of the active profile', async () => {
    const { options, a, b } = twoPages();
    await run(options.save({ activeId: b.id, profiles: [a, b] }));

    await expect(run(options.activeRuleTree)).resolves.toEqual(rules(2));
  });
});

describe('subscribe', () => {
  const events = () => {
    const listeners = new Set<(changes: Record<string, unknown>, area: string) => void>();
    const changes: StorageChanges = { addListener: listener => void listeners.add(listener), removeListener: listener => void listeners.delete(listener) };
    return { changes, emit: (keys: string[], area = 'sync') => listeners.forEach(listener => listener(Object.fromEntries(keys.map(key => [key, {}])), area)), listeners };
  };

  it('should react to changes of the profiles in the synced storage only', () => {
    const { changes, emit } = events();
    const onChange = vi.fn();
    ProfileStore.make(fakeStorage(), changes).subscribe(onChange);

    emit([INDEX_KEY]);
    emit(['lichessProfile2:abc']);
    expect(onChange).toHaveBeenCalledTimes(2);

    emit(['other']);
    emit(['lichessProfile:abc']);
    emit([INDEX_KEY], 'local');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('should stop when unsubscribed', () => {
    const { changes, emit, listeners } = events();
    const onChange = vi.fn();
    const unsubscribe = ProfileStore.make(fakeStorage(), changes).subscribe(onChange);

    unsubscribe();
    emit([INDEX_KEY]);

    expect(onChange).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });
});

/** The same tree as `rules`, written the way versions before the rename stored it. */
const oldRules = (value: number) => ({
  condition: 'AND',
  rules: [{ id: 'rating', operator: 'greater', value, silent: false, rules: [], condition: undefined }],
  id: '',
  operator: '',
  value: '',
  silent: false,
});

describe('load', () => {
  it('should create a default profile without any stored data and persist it', async () => {
    const storage = fakeStorage();
    const state = await run(ProfileStore.make(storage).load);

    expect(state.profiles).toHaveLength(1);
    expect(state.activeId).toBe(state.profiles[0].id);
    expect(await run(ProfileStore.make(storage).load)).toEqual(state);
    expect(storage.data[INDEX_KEY]).toBeDefined();
  });

  it('should migrate the rules from before profiles and keep the old key', async () => {
    const legacy = JSON.stringify(oldRules(1500));
    const storage = fakeStorage({ [LEGACY_RULES_KEY]: legacy });
    const state = await run(ProfileStore.make(storage).load);

    expect(state.profiles).toEqual([{ id: 'default', name: 'Default', ruleTree: rules(1500) }]);
    expect(storage.data[LEGACY_RULES_KEY]).toBe(legacy);
  });

  it('should fall back to the first profile if the active one is gone', async () => {
    const storage = fakeStorage();
    const [a, b] = [newProfile('A'), newProfile('B')];
    await run(ProfileStore.make(storage).save({ activeId: b.id, profiles: [a, b] }));
    storage.data[INDEX_KEY] = { version: 2, activeId: 'missing', ids: [a.id, b.id] };

    expect(getActiveProfile(await run(ProfileStore.make(storage).load)).id).toBe(a.id);
  });
});

describe('save and load', () => {
  it('should round trip profiles and order, and remove deleted ones', async () => {
    const storage = fakeStorage();
    const [a, b, c] = [newProfile('A', rules(1)), newProfile('B', rules(2)), newProfile('C', rules(3))];

    await run(ProfileStore.make(storage).save({ activeId: b.id, profiles: [a, b, c] }));
    expect(await run(ProfileStore.make(storage).load)).toEqual({ activeId: b.id, profiles: [a, b, c] });

    await run(ProfileStore.make(storage).save({ activeId: a.id, profiles: [c, a] }));
    expect(await run(ProfileStore.make(storage).load)).toEqual({ activeId: a.id, profiles: [c, a] });
    expect(Object.keys(storage.data).filter(key => key.includes(b.id))).toEqual([]);
  });
});

describe('rules saved by version 1.x', () => {
  // jQuery QueryBuilder wrote groups without id/operator/value/silent and single rules without `rules`.
  const legacyRules = {
    condition: 'OR',
    rules: [
      { id: 'rating', field: 'rating', type: 'integer', input: 'text', operator: 'greater', value: 2000, silent: false },
      { condition: 'AND', rules: [{ id: 'team-name', operator: 'equal', value: 'x', silent: true }] },
    ],
    valid: true,
  };

  it('should be migrated into a complete rule tree', async () => {
    const state = await Effect.runPromise(ProfileStore.make(fakeStorage({ [LEGACY_RULES_KEY]: JSON.stringify(legacyRules) })).load);

    expect(state.profiles[0].ruleTree).toEqual({
      combinator: 'OR',
      children: [
        { field: 'rating', relation: 'greater', value: 2000, silent: false },
        { combinator: 'AND', children: [{ field: 'team-name', relation: 'equal', value: 'x', silent: true }] },
      ],
    });
  });

  it('should keep later edits instead of migrating again on the next load', async () => {
    const storage = fakeStorage({ [LEGACY_RULES_KEY]: JSON.stringify(legacyRules) });
    const first = await Effect.runPromise(ProfileStore.make(storage).load);
    await Effect.runPromise(ProfileStore.make(storage).save({ ...first, profiles: [{ ...first.profiles[0], name: 'Edited' }] }));

    expect((await Effect.runPromise(ProfileStore.make(storage).load)).profiles.map(p => p.name)).toEqual(['Edited']);
  });

  it('should fall back to the default rules if the old rules are garbage', async () => {
    const state = await Effect.runPromise(ProfileStore.make(fakeStorage({ [LEGACY_RULES_KEY]: '{"rules": 5' })).load);
    expect(state.profiles[0].ruleTree).toEqual(defaultRules());
  });
});

describe('profiles saved by version 2.x (before the rename)', () => {
  const oldStorage = () =>
    fakeStorage({
      [OLD_INDEX_KEY]: { activeId: 'b', ids: ['a', 'b'] },
      'lichessProfile:a': { id: 'a', name: 'A', rules: oldRules(1000) },
      'lichessProfile:b': { id: 'b', name: 'B', rules: oldRules(2000) },
      [LEGACY_RULES_KEY]: JSON.stringify(oldRules(1)),
    });

  it('should be migrated with their ids, names, order and active profile', async () => {
    const state = await run(ProfileStore.make(oldStorage()).load);

    expect(state).toEqual({
      activeId: 'b',
      profiles: [
        { id: 'a', name: 'A', ruleTree: rules(1000) },
        { id: 'b', name: 'B', ruleTree: rules(2000) },
      ],
    });
  });

  it('should store the migrated profiles in the current format, versioned, and never touch the old keys', async () => {
    const storage = oldStorage();
    const before = structuredClone(storage.data);
    await run(ProfileStore.make(storage).load);

    expect(storage.data[INDEX_KEY]).toEqual({ version: 2, activeId: 'b', ids: ['a', 'b'] });
    expect(storage.data['lichessProfile2:a']).toEqual({ version: 2, id: 'a', name: 'A', ruleTree: rules(1000) });
    expect(Object.fromEntries(Object.entries(storage.data).filter(([key]) => key in before))).toEqual(before);
  });

  it('should keep the old keys untouched when profiles are edited and deleted afterwards', async () => {
    const storage = oldStorage();
    const before = structuredClone(storage.data);
    const state = await run(ProfileStore.make(storage).load);
    await run(ProfileStore.make(storage).save({ activeId: 'a', profiles: [{ ...state.profiles[0], name: 'Renamed' }] }));

    expect(Object.fromEntries(Object.entries(storage.data).filter(([key]) => key in before))).toEqual(before);
    expect((await run(ProfileStore.make(storage).load)).profiles.map(p => p.name)).toEqual(['Renamed']);
  });

  it('should prefer profiles of the current format over the old ones', async () => {
    const storage = oldStorage();
    const mine = newProfile('Mine', rules(5));
    await run(ProfileStore.make(storage).save({ activeId: mine.id, profiles: [mine] }));

    expect(await run(ProfileStore.make(storage).load)).toEqual({ activeId: mine.id, profiles: [mine] });
  });

  it('should skip old profiles that are broken and use the legacy rules if none is left', async () => {
    const storage = fakeStorage({ [OLD_INDEX_KEY]: { activeId: 'a', ids: ['a'] }, 'lichessProfile:a': { id: 'a', rules: 5 }, [LEGACY_RULES_KEY]: JSON.stringify(oldRules(7)) });

    expect((await run(ProfileStore.make(storage).load)).profiles).toEqual([{ id: 'default', name: 'Default', ruleTree: rules(7) }]);
  });

  it('should not read a stored profile of the current format that is broken', async () => {
    const storage = fakeStorage({
      [INDEX_KEY]: { version: 2, activeId: 'a', ids: ['a'] },
      'lichessProfile2:a': { version: 2, id: 'a', name: 'A', ruleTree: { combinator: 'XOR' } },
    });

    expect((await run(ProfileStore.make(storage).load)).profiles).toEqual([{ id: 'default', name: 'Default', ruleTree: defaultRules() }]);
  });
});
