import { Array, Context, Effect, Layer, Option } from 'effect';
import { LEGACY_RULES_KEY, currentLayout, isProfileKey, oldLayout, readLegacyRules, storedIndex, storedItems, type StorageLayout } from '@/challenge/profile-format';
import { defaultRules, getActiveProfile, type ProfileState } from '@/challenge/profiles';
import type { RuleNode } from '@/challenge/types';

type Items = { [key: string]: unknown };

/** The subset of `chrome.storage.StorageArea` that is needed here. */
export interface StorageArea {
  get(keys?: string | string[] | null): Promise<Items>;
  set(items: Items): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

/** The change events of the storage, as `chrome.storage.onChanged` has them. */
export interface StorageChanges {
  addListener(listener: (changes: Items, areaName: string) => void): void;
  removeListener(listener: (changes: Items, areaName: string) => void): void;
}

/**
 * The profiles of the player, kept in storage that is shared by the options page, every lichess tab and every device.
 * A store belongs to one page: it remembers which profile was active when the page last read or wrote the profiles.
 */
export class ProfileStore extends Context.Service<
  ProfileStore,
  {
    /**
     * All profiles. There is always at least one, and the active one always exists. Profiles of an earlier version of the extension
     * (or its rules from before profiles existed) are converted and stored on the first load; what the earlier version stored is left as it is.
     */
    load: Effect.Effect<ProfileState, Error>;
    /** The rule tree of the active profile. */
    activeRuleTree: Effect.Effect<RuleNode, Error>;
    /**
     * Stores profiles that were edited on this page, and returns what was stored. The active profile can be switched on lichess while the
     * page is open, which is kept unless it was changed on this page too.
     */
    save(edited: ProfileState): Effect.Effect<ProfileState, Error>;
    /** Switches the active profile, if there is one with this id. Only writes that, so it neither touches edits made elsewhere nor uses up sync write quota. */
    setActive(id: string): Effect.Effect<void, Error>;
    /** Calls `onChange` whenever the profiles were changed elsewhere. Returns how to stop. */
    subscribe(onChange: () => void): () => void;
  }
>()('team-challenge/ProfileStore') {
  /** The store of a storage area, with its change events (if changes made elsewhere are to be noticed). */
  static readonly make = (area: StorageArea, changes?: StorageChanges, areaName = 'sync'): ProfileStore['Service'] => makeProfileStore(area, changes, areaName);

  /** The store of the browser's synced storage. Made when needed, as the `chrome` object only exists inside the extension. */
  static readonly chrome = (): ProfileStore['Service'] => makeProfileStore(chrome.storage.sync, chrome.storage.onChanged, 'sync');

  /** Provides a store that the page also uses directly, so that there is only one of it. */
  static readonly layer = (store: ProfileStore['Service']) => Layer.succeed(ProfileStore, store);
}

const storageEffect = <A>(run: () => Promise<A>): Effect.Effect<A, Error> =>
  Effect.tryPromise({
    try: run,
    catch: cause => new Error(`storage access failed: ${String(cause)}`),
  });

/**
 * Picks the active id when saving from a page that was loaded earlier. The active profile can be switched
 * on lichess in the meantime, which must not be reverted by saving unless it was changed on this page too.
 */
const resolveActiveId = ({ loaded, local, stored, ids }: { loaded: string; local: string; stored: string; ids: ReadonlyArray<string> }): string =>
  local === loaded && ids.includes(stored) ? stored : local;

const makeProfileStore = (area: StorageArea, changes: StorageChanges | undefined, areaName: string): ProfileStore['Service'] => {
  let loadedActiveId = '';

  /** The profiles one version of the format has in storage, as far as they can be read. `None` if there is not any. */
  const readLayout = (layout: StorageLayout, indexes: Items): Effect.Effect<Option.Option<ProfileState>, Error> =>
    Effect.gen(function* () {
      const index = layout.readIndex(indexes[layout.indexKey]);
      if (Option.isNone(index) || index.value.ids.length === 0) {
        return Option.none();
      }
      const { activeId, ids } = index.value;
      const items = yield* storageEffect(() => area.get(ids.map(layout.profileKey)));
      const profiles = Array.getSomes(ids.map(id => layout.readProfile(items[layout.profileKey(id)])));
      if (!Array.isArrayNonEmpty(profiles)) {
        return Option.none();
      }
      return Option.some({ activeId: profiles.some(p => p.id === activeId) ? activeId : profiles[0].id, profiles });
    });

  const write = (state: ProfileState): Effect.Effect<void, Error> =>
    Effect.gen(function* () {
      const previous = currentLayout.readIndex((yield* storageEffect(() => area.get(currentLayout.indexKey)))[currentLayout.indexKey]);
      const removed = Option.match(previous, {
        onNone: (): string[] => [],
        onSome: index => index.ids.filter(id => !state.profiles.some(p => p.id === id)),
      });

      yield* storageEffect(() => area.set(storedItems(state)));
      if (removed.length > 0) {
        yield* storageEffect(() => area.remove(removed.map(currentLayout.profileKey)));
      }
    });

  const read: Effect.Effect<ProfileState, Error> = Effect.gen(function* () {
    const indexes = yield* storageEffect(() => area.get([currentLayout.indexKey, oldLayout.indexKey, LEGACY_RULES_KEY]));
    const current = yield* readLayout(currentLayout, indexes);
    if (Option.isSome(current)) {
      return current.value;
    }

    const migrated = Option.getOrElse(yield* readLayout(oldLayout, indexes), (): ProfileState => {
      const ruleTree = Option.getOrElse(readLegacyRules(indexes[LEGACY_RULES_KEY]), defaultRules);
      // A fixed id, so concurrent migrations (options page and lichess tab) end up with the same profile.
      return { activeId: 'default', profiles: [{ id: 'default', name: 'Default', ruleTree }] };
    });
    yield* write(migrated);
    return migrated;
  });

  return {
    load: read.pipe(Effect.tap(state => Effect.sync(() => void (loadedActiveId = state.activeId)))),
    activeRuleTree: Effect.map(read, state => getActiveProfile(state).ruleTree),
    save: edited =>
      Effect.gen(function* () {
        const stored = yield* read;
        const activeId = resolveActiveId({ loaded: loadedActiveId, local: edited.activeId, stored: stored.activeId, ids: edited.profiles.map(profile => profile.id) });
        const state = { ...edited, activeId };

        yield* write(state);
        loadedActiveId = activeId;
        return state;
      }),
    setActive: id =>
      Effect.gen(function* () {
        const state = yield* read;
        if (state.profiles.some(p => p.id === id)) {
          yield* storageEffect(() => area.set(storedIndex(id, state.profiles)));
        }
      }),
    subscribe: onChange => {
      const listener = (changed: Items, changedArea: string) => {
        if (changedArea === areaName && Object.keys(changed).some(isProfileKey)) onChange();
      };
      changes?.addListener(listener);
      return () => changes?.removeListener(listener);
    },
  };
};
