import { Effect } from 'effect';
import type { ProfileStore } from '@/challenge/profile-store';
import { defaultRules, newProfile, type Profile, type ProfileState } from '@/challenge/profiles';
import type { RuleNode } from '@/challenge/types';

/**
 * The Profile collection as the options page edits it: the Profiles, which one is active, which one is being edited, and what is in storage.
 * It is plain data, so every edit makes a new collection. Invariants, kept by `editProfiles`: there is at least one Profile, and both the
 * active Profile and the one being edited exist.
 */
export interface ProfileCollection {
  readonly state: ProfileState;
  /** The Profile that is being edited, not necessarily the active one. */
  readonly currentId: string;
  /** What is in storage, to tell if there is anything to save. */
  readonly stored: string;
}

/** What can be done to a collection. Names are given by the caller, as they are translated. */
export type ProfileEdit =
  | { readonly type: 'select'; readonly id: string }
  | { readonly type: 'add'; readonly name: string }
  | { readonly type: 'duplicate'; readonly name: string }
  /** Never removes the last Profile. The active one is replaced by the first of those left. */
  | { readonly type: 'remove' }
  | { readonly type: 'rename'; readonly name: string }
  | { readonly type: 'setRules'; readonly ruleTree: RuleNode }
  /** Makes the Profile that is being edited the active one. */
  | { readonly type: 'activate' }
  /** Appends the Profiles and selects the first of them. */
  | { readonly type: 'import'; readonly profiles: ReadonlyArray<Profile> }
  /** Replaces the Rule tree of the Profile that is being edited with the default one. */
  | { readonly type: 'reset' };

const snapshot = (state: ProfileState) => JSON.stringify(state);

/** A collection of what was loaded from storage: nothing to save, the active Profile is the one being edited. */
export const openProfiles = (state: ProfileState): ProfileCollection => ({ state, currentId: state.activeId, stored: snapshot(state) });

export const currentProfile = (collection: ProfileCollection): Profile =>
  collection.state.profiles.find(profile => profile.id === collection.currentId) ?? collection.state.profiles[0];

/** True if there is anything that is not stored yet. */
export const isDirty = (collection: ProfileCollection): boolean => snapshot(collection.state) !== collection.stored;

const withProfiles = (collection: ProfileCollection, profiles: ReadonlyArray<Profile>, currentId: string): ProfileCollection => ({
  ...collection,
  state: { ...collection.state, profiles },
  currentId,
});

const editCurrent = (collection: ProfileCollection, f: (profile: Profile) => Profile): ProfileCollection =>
  withProfiles(
    collection,
    collection.state.profiles.map(profile => (profile.id === collection.currentId ? f(profile) : profile)),
    collection.currentId
  );

/** Applies one edit. An edit that does not apply (an unknown id, removing the last Profile, importing nothing) leaves the collection as it is. */
export const editProfiles = (collection: ProfileCollection, edit: ProfileEdit): ProfileCollection => {
  const { state, currentId } = collection;
  const current = currentProfile(collection);
  switch (edit.type) {
    case 'select':
      return state.profiles.some(profile => profile.id === edit.id) ? { ...collection, currentId: edit.id } : collection;
    case 'add': {
      const profile = newProfile(edit.name);
      return withProfiles(collection, [...state.profiles, profile], profile.id);
    }
    case 'duplicate': {
      const profile = newProfile(edit.name, current.ruleTree);
      return withProfiles(collection, [...state.profiles, profile], profile.id);
    }
    case 'remove': {
      if (state.profiles.length < 2) return collection;
      const profiles = state.profiles.filter(profile => profile.id !== currentId);
      const activeId = state.activeId === currentId ? profiles[0].id : state.activeId;
      return { ...collection, state: { activeId, profiles }, currentId: activeId };
    }
    case 'rename':
      return editCurrent(collection, profile => ({ ...profile, name: edit.name }));
    case 'setRules':
      return editCurrent(collection, profile => ({ ...profile, ruleTree: edit.ruleTree }));
    case 'activate':
      return { ...collection, state: { ...state, activeId: current.id } };
    case 'import':
      return edit.profiles.length === 0 ? collection : withProfiles(collection, [...state.profiles, ...edit.profiles], edit.profiles[0].id);
    case 'reset':
      return editCurrent(collection, profile => ({ ...profile, ruleTree: defaultRules() }));
  }
};

/**
 * Stores the collection and returns what was stored. Blank names would make a Profile impossible to tell apart in the lichess menu, so they
 * are replaced by `unnamed(n)` (n is the position, from 1). The active Profile may differ afterwards, see `ProfileStore.save`.
 */
export const saveCollection = (collection: ProfileCollection, store: ProfileStore['Service'], unnamed: (n: number) => string): Effect.Effect<ProfileCollection, Error> =>
  Effect.gen(function* () {
    const named = collection.state.profiles.map((profile, index) => ({ ...profile, name: profile.name.trim() || unnamed(index + 1) }));
    const state = yield* store.save({ ...collection.state, profiles: named });
    return { ...collection, state, stored: snapshot(state) };
  });
