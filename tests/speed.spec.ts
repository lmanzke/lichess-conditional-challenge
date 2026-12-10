import { describe, expect, it } from 'vitest';
import { speedOf } from '@/challenge/speed';

const clock = (limit: number, increment: number) => ({ timeControl: { type: 'clock', limit, increment } });

describe('speedOf', () => {
  it.each([
    [0, 0, 'ultraBullet'],
    [15, 0, 'ultraBullet'],
    [29, 0, 'ultraBullet'],
    [30, 0, 'bullet'],
    [60, 2, 'bullet'],
    [179, 0, 'bullet'],
    [180, 0, 'blitz'],
    [300, 3, 'blitz'],
    [479, 0, 'blitz'],
    [480, 0, 'rapid'],
    [600, 5, 'rapid'],
    [1499, 0, 'rapid'],
    [1500, 0, 'classical'],
    [1800, 20, 'classical'],
  ])('should estimate a game of %s seconds and %s increment as %s', (limit, increment, speed) => {
    expect(speedOf(clock(limit, increment))).toBe(speed);
  });

  it('should count 40 moves of increment', () => {
    // 60 + 40 * 3 = 180
    expect(speedOf(clock(60, 3))).toBe('blitz');
    expect(speedOf(clock(60, 2))).toBe('bullet');
  });

  it('should treat a missing limit or increment as 0', () => {
    expect(speedOf({ timeControl: { type: 'clock' } })).toBe('ultraBullet');
  });

  it('should name games without a clock correspondence', () => {
    expect(speedOf({ timeControl: { type: 'correspondence', daysPerTurn: 3 } })).toBe('correspondence');
    expect(speedOf({ timeControl: { type: 'unlimited' } })).toBe('correspondence');
  });

  it('should prefer the speed lichess names', () => {
    expect(speedOf({ speed: 'rapid', ...clock(15, 0) })).toBe('rapid');
  });
});
