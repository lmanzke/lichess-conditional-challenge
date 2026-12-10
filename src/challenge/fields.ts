import { Effect, type Predicate } from 'effect';
import { Lichess } from '@/challenge/lichess-api';
import { speedOf, speeds } from '@/challenge/speed';
import { DeclineReason, type Challenge, type EncounterCount, type Matchup } from '@/challenge/types';
import type { Candidate, Holds, Value } from '@/challenge/value-kind';

/**
 * A Field is a property of a challenge that a rule can look at. What the extension knows about a Field is here: how to read it from a
 * challenge, what it holds (which decides the values and relations a rule about it can have) and what lichess is told about a decline.
 */
export interface FieldDefinition {
  readonly id: string;
  readonly holds: Holds;
  /** Whether `holds` is true for the value of this field in the challenge (for any of them, if there are several). May ask lichess. */
  readonly test: (challenge: Challenge, holds: Predicate.Predicate<Candidate>) => Effect.Effect<boolean, Error, Lichess>;
  /** What lichess is told when a challenge is declined because of this field, if there is a reason that fits better than none. */
  readonly declineReason?: (value: Value, relation: string) => DeclineReason;
}

/** Lichess ratings are not found outside of this range in practice. */
export const RATING_RANGE = { min: 100, max: 3000 };

export const extractNumEncounters = (match: Matchup): EncounterCount => ({
  total: match.nbGames,
  today: match.matchup ? match.matchup.nbGames : 0,
});

const getNumEncounters = (challenge: Challenge) =>
  Effect.gen(function* () {
    const lichess = yield* Lichess;
    const userId = yield* lichess.currentUserId;
    return extractNumEncounters(yield* lichess.crosstable(challenge.username, userId));
  });

const count: Holds = { kind: 'number', min: 0 };
const flag: Holds = { kind: 'flag' };
const text: Holds = { kind: 'text' };
const titles = ['GM', 'WGM', 'IM', 'WIM', 'FM', 'WFM', 'CM', 'WCM', 'NM', 'WNM', 'LM', 'BOT'];
const choices = (...keys: string[]): Holds => ({ kind: 'choices', choices: keys });

/** A field with a single value that is known from the challenge itself. */
const own =
  (select: (challenge: Challenge) => Candidate): FieldDefinition['test'] =>
  (challenge, holds) =>
    Effect.succeed(holds(select(challenge)));

const encounters =
  (select: (count: EncounterCount) => number): FieldDefinition['test'] =>
  (challenge, holds) =>
    getNumEncounters(challenge).pipe(Effect.map(count => holds(select(count))));

/** Whatever is wrong with the time control of a challenge, unless the rule says which way: then it is too fast or too slow. */
const timeReason = (_value: Value, relation: string): DeclineReason => {
  if (relation === 'greater' || relation === 'greater_or_equal') return DeclineReason.TOO_LITTLE_TIME;
  if (relation === 'less' || relation === 'less_or_equal') return DeclineReason.TOO_MUCH_TIME;
  return DeclineReason.BAD_TIME;
};

export const fields: ReadonlyArray<FieldDefinition> = [
  {
    id: 'team-name',
    holds: text,
    test: (challenge, holds) =>
      Effect.gen(function* () {
        const lichess = yield* Lichess;
        const teams = yield* lichess.teamsOf(challenge.username);
        return teams.some(team => holds(team.id));
      }),
  },
  { id: 'user-id', holds: text, test: own(challenge => challenge.challenger.id) },
  { id: 'encounters', holds: count, test: encounters(count => count.total) },
  { id: 'encountersToday', holds: count, test: encounters(count => count.today) },
  { id: 'rating', holds: { kind: 'number', min: 0, plausible: RATING_RANGE, start: 1500 }, test: own(challenge => challenge.challenger.rating) },
  {
    id: 'rated',
    holds: flag,
    test: own(challenge => challenge.rated),
    declineReason: value => (value.kind === 'flag' && value.value ? DeclineReason.ONLY_RATED : DeclineReason.ONLY_UNRATED),
  },
  {
    id: 'bot',
    holds: flag,
    // Assumption: lichess marks bot accounts with the title BOT.
    test: own(challenge => challenge.challenger.title === 'BOT'),
    declineReason: value => (value.kind === 'flag' && value.value ? DeclineReason.ONLY_BOTS : DeclineReason.NO_BOTS),
  },
  // Someone without a title is none of these, so `not in` holds for them.
  { id: 'title', holds: choices(...titles), test: own(challenge => challenge.challenger.title ?? '') },
  { id: 'provisional', holds: flag, test: own(challenge => challenge.challenger.provisional ?? false) },
  {
    id: 'variant',
    holds: choices('standard', 'chess960', 'crazyhouse', 'antichess', 'atomic', 'horde', 'kingOfTheHill', 'racingKings', 'threeCheck'),
    test: own(challenge => challenge.variant.key),
    declineReason: value => {
      if (value.kind !== 'choices' || value.value.length === 0) {
        return DeclineReason.RULE_FAILED;
      }
      return value.value.length === 1 && value.value[0] === 'standard' ? DeclineReason.NO_VARIANTS : DeclineReason.NOT_THIS_VARIANT;
    },
  },
  { id: 'speed', holds: choices(...speeds), test: own(speedOf), declineReason: () => DeclineReason.BAD_TIME },
  {
    id: 'timecontrolType',
    holds: choices('clock', 'correspondence', 'unlimited'),
    test: own(challenge => challenge.timeControl.type),
    declineReason: () => DeclineReason.BAD_TIME,
  },
  { id: 'limitSeconds', holds: count, test: own(challenge => challenge.timeControl.limit || 0), declineReason: timeReason },
  { id: 'incrementSeconds', holds: count, test: own(challenge => challenge.timeControl.increment || 0), declineReason: () => DeclineReason.BAD_TIME },
  { id: 'challengeColor', holds: choices('black', 'white', 'random'), test: own(challenge => challenge.color) },
];

/** The Field with this id, if there is one. A rule can name one that is not known: it may be from a newer version, or edited by hand. */
export const findField = (id: string): FieldDefinition | undefined => fields.find(field => field.id === id);
