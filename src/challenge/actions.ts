import { Data, Effect, Random } from 'effect';
import { ChallengeInbox } from '@/challenge/inbox';
import type { Lichess } from '@/challenge/lichess-api';
import { ProfileStore } from '@/challenge/profile-store';
import { convertRule } from '@/challenge/spec';
import { judgeAll, triageAll, triageUntilMatch, type Declination, type Judgement } from '@/challenge/triage';

export class NoMatchingChallenge extends Data.TaggedError('NoMatchingChallenge')<{ readonly message: string }> {
  constructor() {
    super({ message: 'No matching challenge' });
  }
}

export type ActionResult = { readonly kind: 'accepted' } | { readonly kind: 'declined'; readonly count: number };

/** What the actions work with: the inbox of the page, the profiles of the player, and lichess for what the rules ask about a challenger. */
export type ActionNeeds = Lichess | ChallengeInbox | ProfileStore;

/** Reads the rule tree of the active profile and the challenges currently in the inbox. */
const loadSpecAndChallenges = Effect.gen(function* () {
  const ruleTree = yield* (yield* ProfileStore).activeRuleTree;
  const inbox = yield* ChallengeInbox;
  return { inbox, ruleTree, spec: convertRule(ruleTree), challenges: yield* inbox.incoming };
});

const decline = (declinations: ReadonlyArray<Declination>) =>
  Effect.gen(function* () {
    const inbox = yield* ChallengeInbox;
    yield* Effect.forEach(declinations, ({ challenge, reason }) => inbox.decline(challenge.id, reason));
  });

/**
 * Goes through the challenges in random order and accepts the first one that matches.
 * Non-matching challenges seen on the way are declined, unless the failed rule is silent.
 */
export const acceptMatchingChallenge: Effect.Effect<ActionResult, Error | NoMatchingChallenge, ActionNeeds> = Effect.gen(function* () {
  const { inbox, spec, challenges } = yield* loadSpecAndChallenges;
  const { match, declined } = yield* triageUntilMatch(spec, yield* Random.shuffle(challenges));

  yield* decline(declined);
  if (!match) {
    return yield* new NoMatchingChallenge();
  }
  yield* inbox.accept(match.id);
  return { kind: 'accepted' };
});

export const declineUnmatchingChallenges: Effect.Effect<ActionResult, Error, ActionNeeds> = Effect.gen(function* () {
  const { spec, challenges } = yield* loadSpecAndChallenges;
  const declined = yield* triageAll(spec, challenges);

  yield* decline(declined);
  return { kind: 'declined', count: declined.length };
});

/** What the rules would do with each challenge in the inbox, in its order. Strictly read-only: nothing is accepted or declined, so the inbox is only read. */
export const previewChallenges: Effect.Effect<ReadonlyArray<Judgement>, Error, ActionNeeds> = Effect.gen(function* () {
  const { spec, challenges } = yield* loadSpecAndChallenges;
  return yield* judgeAll(spec, challenges);
});

export const logInfo = Effect.gen(function* () {
  const { ruleTree, challenges } = yield* loadSpecAndChallenges;
  return { rules: ruleTree, challenges };
});
