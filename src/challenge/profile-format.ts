import { Option, Schema } from 'effect';
import { newProfile, type Profile, type ProfileState } from '@/challenge/profiles';
import type { Combinator, RuleNode, RuleValue } from '@/challenge/types';

// How Profiles are written down, in storage and in exported documents, in every version there has been:
//   version 0 (1.x): a single rule tree in the old shape, as a JSON string under one key
//   version 1 (2.x): an index and one item per Profile, with rules in the old shape
//   version 2: the same layout under keys of its own, with rule trees, and a `version` in every item
// Only version 2 is written. See docs/adr/0001-versioned-profile-storage-under-new-keys.md.

/** The version of the format that is written. */
export const FORMAT_VERSION = 2;

const RuleValueSchema = Schema.Union([Schema.String, Schema.Number, Schema.Boolean, Schema.mutable(Schema.Array(Schema.String)), Schema.mutable(Schema.Array(Schema.Number))]);

// The current shape: a tree of rule groups and rules.
const StoredRuleSchema = Schema.Struct({ field: Schema.String, relation: Schema.String, value: RuleValueSchema, silent: Schema.Boolean });
const StoredGroupSchema = Schema.Struct({
  combinator: Schema.Literals(['AND', 'OR']),
  children: Schema.Array(Schema.suspend((): Schema.Codec<RuleNode> => StoredNodeSchema)),
});
const StoredNodeSchema: Schema.Codec<RuleNode> = Schema.Union([StoredGroupSchema, StoredRuleSchema]);

/**
 * Rules as the versions before the rename stored them (the jQuery QueryBuilder shape of 1.x, kept in 2.x). Groups and rules are the same
 * object: a group has a `condition`, `rules` and none of the rest, a rule has no `rules`. Everything is optional, as 1.x did not write all of it.
 */
interface OldStoredRule {
  readonly condition?: string;
  readonly rules?: ReadonlyArray<OldStoredRule>;
  readonly id?: string;
  readonly value?: RuleValue;
  readonly operator?: string;
  readonly silent?: boolean;
}

const OldStoredRuleSchema: Schema.Codec<OldStoredRule> = Schema.Struct({
  // JSON drops `undefined`, so the key is missing in stored rules without a condition.
  condition: Schema.optional(Schema.String),
  rules: Schema.optional(Schema.Array(Schema.suspend((): Schema.Codec<OldStoredRule> => OldStoredRuleSchema))),
  id: Schema.optional(Schema.String),
  value: Schema.optional(RuleValueSchema),
  operator: Schema.optional(Schema.String),
  silent: Schema.optional(Schema.Boolean),
});

/** Anything that is not 'AND' was an 'OR' before, as that is how the rules were evaluated. */
const toCombinator = (condition: string): Combinator => (condition === 'AND' ? 'AND' : 'OR');

/** Reads the old shape as a current rule tree. */
const migrateNode = (stored: OldStoredRule): RuleNode =>
  stored.condition !== undefined
    ? { combinator: toCombinator(stored.condition), children: (stored.rules ?? []).map(migrateNode) }
    : { field: stored.id ?? '', relation: stored.operator ?? '', value: stored.value ?? '', silent: stored.silent ?? false };

// Storage

export interface StoredIndex {
  readonly activeId: string;
  readonly ids: ReadonlyArray<string>;
}

/** Where one version keeps the Profiles in storage, and how it reads them. Malformed data counts as missing. */
export interface StorageLayout {
  readonly indexKey: string;
  readonly profileKey: (id: string) => string;
  readonly readIndex: (raw: unknown) => Option.Option<StoredIndex>;
  readonly readProfile: (raw: unknown) => Option.Option<Profile>;
}

const ids = Schema.mutable(Schema.Array(Schema.String));
const decodeIndex = Schema.decodeUnknownOption(Schema.Struct({ version: Schema.Literal(FORMAT_VERSION), activeId: Schema.String, ids }));
const decodeOldIndex = Schema.decodeUnknownOption(Schema.Struct({ activeId: Schema.String, ids }));
const decodeStoredProfile = Schema.decodeUnknownOption(
  Schema.Struct({ version: Schema.Literal(FORMAT_VERSION), id: Schema.String, name: Schema.String, ruleTree: StoredNodeSchema })
);
const decodeOldStoredProfile = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.String, name: Schema.String, rules: OldStoredRuleSchema }));
const decodeOldStoredRule = Schema.decodeUnknownOption(OldStoredRuleSchema);

const PROFILE_KEY_PREFIX = 'lichessProfile2:';

/** Version 2. It has keys of its own, as an older reader would take new rules for broken ones and replace them. */
export const currentLayout: StorageLayout = {
  indexKey: 'lichessProfiles2',
  profileKey: id => `${PROFILE_KEY_PREFIX}${id}`,
  readIndex: raw => decodeIndex(raw).pipe(Option.map(({ activeId, ids }) => ({ activeId, ids }))),
  readProfile: raw => decodeStoredProfile(raw).pipe(Option.map(({ id, name, ruleTree }) => ({ id, name, ruleTree }))),
};

/** Version 1. Only read, never written, so that devices that did not update yet keep working. */
export const oldLayout: StorageLayout = {
  indexKey: 'lichessProfiles',
  profileKey: id => `lichessProfile:${id}`,
  readIndex: decodeOldIndex,
  readProfile: raw => decodeOldStoredProfile(raw).pipe(Option.map(({ id, name, rules }) => ({ id, name, ruleTree: migrateNode(rules) }))),
};

/** Version 0: before profiles existed, the rules were a single JSON string under this key. */
export const LEGACY_RULES_KEY = 'lichessTeamRules';

export const readLegacyRules = (raw: unknown): Option.Option<RuleNode> => {
  if (typeof raw !== 'string' || raw === '') return Option.none();
  try {
    return decodeOldStoredRule(JSON.parse(raw)).pipe(Option.map(migrateNode));
  } catch {
    return Option.none();
  }
};

/** The storage items of a state in the current version. Every profile is a separate item, as chrome.storage.sync limits the size of a single item. */
export const storedItems = (state: ProfileState): Record<string, unknown> => ({
  ...storedIndex(state.activeId, state.profiles),
  ...Object.fromEntries(state.profiles.map(p => [currentLayout.profileKey(p.id), { version: FORMAT_VERSION, id: p.id, name: p.name, ruleTree: p.ruleTree }])),
});

/** The storage item of the index alone. */
export const storedIndex = (activeId: string, profiles: ReadonlyArray<Profile>): Record<string, unknown> => ({
  [currentLayout.indexKey]: { version: FORMAT_VERSION, activeId, ids: profiles.map(p => p.id) },
});

/** True if a storage item with this key is part of the profiles of the current version. */
export const isProfileKey = (key: string): boolean => key === currentLayout.indexKey || key.startsWith(PROFILE_KEY_PREFIX);

// Export documents. They are versioned like the storage: version 1 holds rules in the old shape, version 2 rule trees.

const EXPORT_FORMAT = 'lichess-conditional-challenge-profiles';
const decodeExportV1 = Schema.decodeUnknownOption(
  Schema.Struct({
    format: Schema.Literal(EXPORT_FORMAT),
    version: Schema.Literal(1),
    profiles: Schema.Array(Schema.Struct({ name: Schema.String, rules: OldStoredRuleSchema })),
  })
);
const decodeExportV2 = Schema.decodeUnknownOption(
  Schema.Struct({
    format: Schema.Literal(EXPORT_FORMAT),
    version: Schema.Literal(2),
    profiles: Schema.Array(Schema.Struct({ name: Schema.String, ruleTree: StoredNodeSchema })),
  })
);

/** The profiles as a JSON document for backups or sharing. */
export const exportProfiles = (profiles: ReadonlyArray<Profile>): string =>
  JSON.stringify({ format: EXPORT_FORMAT, version: FORMAT_VERSION, profiles: profiles.map(({ name, ruleTree }) => ({ name, ruleTree })) }, null, 2);

/** Reads a document made by `exportProfiles` (of any version) as new profiles (with new ids). Anything else is `None`. */
export const parseImport = (text: string): Option.Option<ReadonlyArray<Profile>> => {
  try {
    const json: unknown = JSON.parse(text);
    const entries = decodeExportV2(json).pipe(
      Option.map(document => document.profiles.map(({ name, ruleTree }) => ({ name, ruleTree }))),
      Option.orElse(() => decodeExportV1(json).pipe(Option.map(document => document.profiles.map(({ name, rules }) => ({ name, ruleTree: migrateNode(rules) }))))),
      Option.filter(profiles => profiles.length > 0)
    );
    return entries.pipe(Option.map(profiles => profiles.map(({ name, ruleTree }) => newProfile(name.trim() || 'Profile', ruleTree))));
  } catch {
    return Option.none();
  }
};
