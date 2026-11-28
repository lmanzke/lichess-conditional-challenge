import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { currentProfile, editProfiles, isDirty, openProfiles, saveCollection, type ProfileCollection, type ProfileEdit } from '@/challenge/profile-collection';
import { makeProfileStore } from '@/challenge/profile-store';
import { defaultRules, loadProfiles, newProfile } from '@/challenge/profiles';
import type { RuleNode } from '@/challenge/types';
import { fakeStorage } from './helpers';

const run = <A>(effect: Effect.Effect<A, Error>) => Effect.runPromise(effect);

const rules = (value: number): RuleNode => ({ combinator: 'AND', children: [{ field: 'rating', relation: 'greater', value, silent: false }] });

const edits = (collection: ProfileCollection, ...changes: ProfileEdit[]) => changes.reduce(editProfiles, collection);

const names = (collection: ProfileCollection) => collection.state.profiles.map(profile => profile.name);

const open = () => {
  const [a, b, c] = [newProfile('A', rules(1)), newProfile('B', rules(2)), newProfile('C', rules(3))];
  return { a, b, c, collection: openProfiles({ activeId: a.id, profiles: [a, b, c] }) };
};

describe('editing the collection', () => {
  it('should start with the active Profile selected and nothing to save', () => {
    const { a, collection } = open();

    expect(currentProfile(collection)).toBe(a);
    expect(isDirty(collection)).toBe(false);
  });

  it('should add a Profile with the default Rule tree and select it', () => {
    const { collection } = open();
    const added = editProfiles(collection, { type: 'add', name: 'New' });

    expect(names(added)).toEqual(['A', 'B', 'C', 'New']);
    expect(currentProfile(added)).toMatchObject({ name: 'New', ruleTree: defaultRules() });
    expect(added.state.activeId).toBe(collection.state.activeId);
    expect(isDirty(added)).toBe(true);
  });

  it('should duplicate the current Profile with its Rule tree and select the copy', () => {
    const { b, collection } = open();
    const copied = edits(collection, { type: 'select', id: b.id }, { type: 'duplicate', name: 'Copy of B' });

    expect(names(copied)).toEqual(['A', 'B', 'C', 'Copy of B']);
    expect(currentProfile(copied)).toMatchObject({ name: 'Copy of B', ruleTree: b.ruleTree });
    expect(currentProfile(copied).id).not.toBe(b.id);
  });

  it('should ignore selecting a Profile that does not exist', () => {
    const { collection } = open();

    expect(editProfiles(collection, { type: 'select', id: 'missing' })).toBe(collection);
  });

  it('should rename and replace the Rule tree of the current Profile only', () => {
    const { a, b, c, collection } = open();
    const edited = edits(collection, { type: 'select', id: b.id }, { type: 'rename', name: 'Bullet' }, { type: 'setRules', ruleTree: rules(9) });

    expect(edited.state.profiles).toEqual([a, { ...b, name: 'Bullet', ruleTree: rules(9) }, c]);
  });

  it('should make the current Profile the active one', () => {
    const { b, collection } = open();
    const activated = edits(collection, { type: 'select', id: b.id }, { type: 'activate' });

    expect(activated.state.activeId).toBe(b.id);
    expect(currentProfile(activated).id).toBe(b.id);
  });

  it('should reset the Rule tree of the current Profile to the default one', () => {
    const { a, b, collection } = open();
    const reset = edits(collection, { type: 'select', id: b.id }, { type: 'reset' });

    expect(reset.state.profiles).toEqual([a, { ...b, ruleTree: defaultRules() }, collection.state.profiles[2]]);
  });

  it('should keep the active Profile when another one is removed, and select it', () => {
    const { a, b, collection } = open();
    const removed = edits(collection, { type: 'select', id: b.id }, { type: 'remove' });

    expect(names(removed)).toEqual(['A', 'C']);
    expect(removed.state.activeId).toBe(a.id);
    expect(currentProfile(removed).id).toBe(a.id);
  });

  it('should make the first Profile left active when the active one is removed', () => {
    const { b, collection } = open();
    const removed = editProfiles(collection, { type: 'remove' });

    expect(names(removed)).toEqual(['B', 'C']);
    expect(removed.state.activeId).toBe(b.id);
    expect(currentProfile(removed).id).toBe(b.id);
  });

  it('should never remove the last Profile', () => {
    const { collection } = open();
    const single = edits(collection, { type: 'remove' }, { type: 'remove' });

    expect(single.state.profiles).toHaveLength(1);
    expect(editProfiles(single, { type: 'remove' })).toBe(single);
  });

  it('should append imported Profiles and select the first of them', () => {
    const { collection } = open();
    const [x, y] = [newProfile('X'), newProfile('Y')];
    const imported = editProfiles(collection, { type: 'import', profiles: [x, y] });

    expect(names(imported)).toEqual(['A', 'B', 'C', 'X', 'Y']);
    expect(currentProfile(imported)).toBe(x);
    expect(editProfiles(collection, { type: 'import', profiles: [] })).toBe(collection);
  });

  it('should import after the active Profile was removed', () => {
    const { b, collection } = open();
    const x = newProfile('X');
    const result = edits(collection, { type: 'remove' }, { type: 'import', profiles: [x] });

    expect(names(result)).toEqual(['B', 'C', 'X']);
    expect(result.state.activeId).toBe(b.id);
    expect(currentProfile(result)).toBe(x);
  });

  it('should be clean again when an edit is undone', () => {
    const { collection } = open();

    expect(isDirty(edits(collection, { type: 'rename', name: 'Other' }))).toBe(true);
    expect(isDirty(edits(collection, { type: 'rename', name: 'Other' }, { type: 'rename', name: 'A' }))).toBe(false);
  });
});

describe('saving the collection', () => {
  const stored = () => {
    const storage = fakeStorage();
    return { storage, store: makeProfileStore(storage) };
  };
  const unnamed = (n: number) => `Profile ${n}`;

  it('should trim names, replace blank ones by their position, and be clean afterwards', async () => {
    const { storage, store } = stored();
    const loaded = openProfiles(await run(store.load));
    const edited = edits(loaded, { type: 'rename', name: '  Main  ' }, { type: 'add', name: '   ' }, { type: 'add', name: 'Third' }, { type: 'select', id: loaded.currentId });

    const saved = await run(saveCollection(edited, store, unnamed));

    expect(names(saved)).toEqual(['Main', 'Profile 2', 'Third']);
    expect(isDirty(saved)).toBe(false);
    expect(saved.currentId).toBe(edited.currentId);
    expect((await run(loadProfiles(storage))).profiles.map(profile => profile.name)).toEqual(['Main', 'Profile 2', 'Third']);
  });

  it('should keep a Profile that was activated elsewhere in the meantime', async () => {
    const { storage, store } = stored();
    const [a, b] = [newProfile('A'), newProfile('B')];
    await run(store.save({ activeId: a.id, profiles: [a, b] }));
    const collection = openProfiles(await run(store.load));
    await run(makeProfileStore(storage).setActive(b.id));

    const saved = await run(saveCollection(editProfiles(collection, { type: 'rename', name: 'Edited' }), store, unnamed));

    expect(saved.state.activeId).toBe(b.id);
    expect(names(saved)).toEqual(['Edited', 'B']);
  });
});
