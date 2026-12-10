import type { Challenge } from '@/challenge/types';

/** The speeds lichess sorts games into, from fastest to slowest. */
export const speeds = ['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;
export type Speed = (typeof speeds)[number];

/**
 * The speed of a challenge: the one lichess names in the challenge if it does (assumption: the field `speed` may be present, it is not
 * verified against the real API), else computed with the rule of lichess. That is the estimated duration of a game, the time limit
 * plus 40 moves of increment, in seconds. Games without a clock are correspondence games.
 */
export const speedOf = ({ speed, timeControl }: Pick<Challenge, 'speed' | 'timeControl'>): string => {
  if (speed) return speed;
  if (timeControl.type === 'correspondence' || timeControl.type === 'unlimited') return 'correspondence';

  const estimatedSeconds = (timeControl.limit ?? 0) + 40 * (timeControl.increment ?? 0);
  if (estimatedSeconds < 30) return 'ultraBullet';
  if (estimatedSeconds < 180) return 'bullet';
  if (estimatedSeconds < 480) return 'blitz';
  if (estimatedSeconds < 1500) return 'rapid';
  return 'classical';
};
