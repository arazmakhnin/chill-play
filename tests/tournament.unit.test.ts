import { describe, expect, it } from 'vitest';
import { generateRoundRobin, recalculatePlannedTimes, reschedulePlannedTimes, scheduledStartIso } from '../lib/domain/schedule';
import { isValidCompletedScore, winnerFromScore } from '../lib/domain/scoring';
import { calculateStandings } from '../lib/domain/standings';
import { nextTeamLetter, teamLetterFromIndex } from '../lib/domain/teams';
import type { Match, Team } from '../lib/domain/types';

const teams = (count: number): Team[] => Array.from({ length: count }, (_, index) => ({
  id: `team-${index + 1}`,
  participantIds: [`p-${index * 2 + 1}`, `p-${index * 2 + 2}`],
  displayName: `Пара ${index + 1}`,
  letter: String.fromCharCode(65 + index),
}));

const options = { date: '2026-08-28', startTime: '10:00', matchDurationMinutes: 45, turnaroundMinutes: 5 };

describe('круговое расписание', () => {
  it.each([[5, 10], [6, 15]])('создаёт полный круг для %i пар', (count, expected) => {
    const result = generateRoundRobin(teams(count), options);
    expect(result).toHaveLength(expected);
    const pairs = new Set(result.map((match) => [match.teamAId, match.teamBId].sort().join(':')));
    expect(pairs.size).toBe(expected);
    expect(result.map((match) => match.order)).toEqual(Array.from({ length: expected }, (_, index) => index + 1));
  });

  it('не назначает ту же пару в двух соседних матчах, когда это возможно', () => {
    const result = generateRoundRobin(teams(6), options);
    for (let index = 1; index < result.length; index += 1) {
      const previous = new Set([result[index - 1].teamAId, result[index - 1].teamBId]);
      expect(previous.has(result[index].teamAId) || previous.has(result[index].teamBId)).toBe(false);
    }
  });

  it('всегда создаёт одинаковый порядок', () => {
    const first = generateRoundRobin(teams(6), options);
    const second = generateRoundRobin(teams(6), options);
    const signature = (matches: Match[]) => matches.map((match) => `${match.teamAId}:${match.teamBId}`).join('|');
    expect(signature(first)).toBe(signature(second));
  });

  it('создаёт заданный порядок для пяти пар', () => {
    const result = generateRoundRobin(teams(5), options);
    expect(result.map((match) => `${match.teamAId}:${match.teamBId}`)).toEqual([
      'team-1:team-2', 'team-3:team-4', 'team-1:team-5', 'team-2:team-3', 'team-4:team-5',
      'team-1:team-3', 'team-2:team-4', 'team-3:team-5', 'team-1:team-4', 'team-2:team-5',
    ]);
  });

  it('переносит следующий матч и все матчи после него', () => {
    const original = generateRoundRobin(teams(5), options);
    const plannedStart = scheduledStartIso(options.date, '12:15', 'Europe/Belgrade');
    const result = reschedulePlannedTimes(original, original[1].id, plannedStart, options.matchDurationMinutes, options.turnaroundMinutes);

    expect(result[0].plannedStart).toBe(original[0].plannedStart);
    expect(result[1]).toMatchObject({ plannedStart, plannedStartLocked: true, revision: 1 });
    expect(new Date(result[2].plannedStart).getTime() - new Date(result[1].plannedStart).getTime()).toBe(50 * 60_000);
    expect(result[2].plannedStartLocked).toBeUndefined();
  });

  it('сохраняет вручную выбранное время при пересчёте расписания', () => {
    const original = generateRoundRobin(teams(5), options);
    const plannedStart = scheduledStartIso(options.date, '13:30', 'Europe/Belgrade');
    const shifted = reschedulePlannedTimes(original, original[1].id, plannedStart, options.matchDurationMinutes, options.turnaroundMinutes);
    shifted[0] = { ...shifted[0], status: 'completed', actualEnd: scheduledStartIso(options.date, '10:20', 'Europe/Belgrade') };

    expect(recalculatePlannedTimes(shifted, options.matchDurationMinutes, options.turnaroundMinutes)[1].plannedStart).toBe(plannedStart);
  });

  it('создаёт время турнира в указанном часовом поясе', () => {
    expect(scheduledStartIso('2026-08-28', '10:00', 'Europe/Belgrade')).toBe('2026-08-28T08:00:00.000Z');
  });
});

describe('буквы пар', () => {
  it('продолжает обозначения после Z', () => {
    expect(teamLetterFromIndex(0)).toBe('A');
    expect(teamLetterFromIndex(25)).toBe('Z');
    expect(teamLetterFromIndex(26)).toBe('AA');
  });

  it('использует первую свободную букву среди активных пар', () => {
    const list = teams(3);
    list[1] = { ...list[1], active: false };
    expect(nextTeamLetter(list)).toBe('B');
  });
});

describe('счёт', () => {
  it.each([
    [{ gamesA: 6, gamesB: 0 }, true],
    [{ gamesA: 6, gamesB: 4 }, true],
    [{ gamesA: 6, gamesB: 5 }, false],
    [{ gamesA: 7, gamesB: 5 }, true],
    [{ gamesA: 7, gamesB: 6 }, false],
    [{ gamesA: 7, gamesB: 6, tiebreakA: 7, tiebreakB: 4 }, true],
  ])('проверяет итог %j', (score, valid) => expect(isValidCompletedScore(score)).toBe(valid));

  it('определяет победителя', () => {
    expect(winnerFromScore({ gamesA: 4, gamesB: 6 }, 'a', 'b')).toBe('b');
  });
});

describe('таблица', () => {
  it('сортирует по победам и личной встрече', () => {
    const list = teams(3);
    const makeMatch = (id: string, a: string, b: string, scoreA: number, scoreB: number): Match => ({
      id, round: 1, order: 1, teamAId: a, teamBId: b, status: 'completed', score: { gamesA: scoreA, gamesB: scoreB }, plannedStart: new Date().toISOString(), winnerTeamId: scoreA > scoreB ? a : b, revision: 1,
    });
    const result = calculateStandings(list, [
      makeMatch('1', 'team-1', 'team-2', 6, 4),
      makeMatch('2', 'team-2', 'team-3', 6, 1),
    ]);
    expect(result[0].teamId).toBe('team-1');
    expect(result[0].wins).toBe(1);
  });
});
