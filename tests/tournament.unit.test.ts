import { describe, expect, it } from 'vitest';
import { generateRoundRobin, recalculatePlannedTimes, reschedulePlannedTimes, scheduledStartIso } from '../lib/domain/schedule';
import { changeGames, isValidCompletedScore, resultGames, winnerFromScore } from '../lib/domain/scoring';
import { calculateStandings } from '../lib/domain/standings';
import { addTeamToBundle, nextTeamLetter, teamLetterFromIndex } from '../lib/domain/teams';
import type { Match, Team, TournamentBundle } from '../lib/domain/types';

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

describe('добавление пары', () => {
  const bundleWithFourTeams = (): TournamentBundle => {
    const activeTeams = teams(4).map((team) => ({ ...team, active: true }));
    return {
      tournament: { id: 'main', name: 'Chill & Play', date: '2026-08-28', startTime: '10:00', timezone: 'Europe/Belgrade', status: 'draft', visibility: 'public', matchDurationMinutes: 45, turnaroundMinutes: 5, updatedAt: '2026-08-28T08:00:00.000Z' },
      participants: activeTeams.flatMap((team, index) => team.participantIds.map((id, playerIndex) => ({ id, name: `Игрок ${index + 1}-${playerIndex + 1}`, active: true }))),
      teams: [{ ...teams(1)[0], id: 'archived', letter: 'E', active: false }, ...activeTeams],
      matches: [],
    };
  };

  it('добавляет пятую активную пару даже при наличии архивных пар', () => {
    let id = 0;
    const result = addTeamToBundle(bundleWithFourTeams(), 'Новый один', 'Новый два', () => `new-${++id}`);
    expect(result.teams.filter((team) => team.active !== false)).toHaveLength(5);
    expect(result.teams.at(-1)).toMatchObject({ letter: 'E', displayName: 'Новый один · Новый два', active: true });
    expect(result.participants.slice(-2)).toEqual([
      { id: 'new-1', name: 'Новый один', active: true },
      { id: 'new-2', name: 'Новый два', active: true },
    ]);
  });

  it('не добавляет игрока, который уже состоит в активной паре', () => {
    expect(() => addTeamToBundle(bundleWithFourTeams(), 'Игрок 1-1', 'Новый игрок'))
      .toThrow('Игрок с таким именем уже добавлен');
  });
});

describe('счёт', () => {
  it.each([
    [{ gamesA: 6, gamesB: 0 }, true],
    [{ gamesA: 6, gamesB: 4 }, true],
    [{ gamesA: 4, gamesB: 3 }, false],
    [{ gamesA: 6, gamesB: 5 }, false],
    [{ gamesA: 5, gamesB: 5 }, false],
    [{ gamesA: 5, gamesB: 5, tiebreakA: 5, tiebreakB: 0 }, true],
    [{ gamesA: 5, gamesB: 5, tiebreakA: 5, tiebreakB: 4 }, true],
    [{ gamesA: 5, gamesB: 5, tiebreakA: 4, tiebreakB: 4 }, false],
    [{ gamesA: 5, gamesB: 5, tiebreakA: 6, tiebreakB: 4 }, false],
    [{ gamesA: 3, gamesB: 3, tiebreakA: 5, tiebreakB: 4 }, false],
    [{ gamesA: 3, gamesB: 3, tiebreakA: 5, tiebreakB: 4, forcedTiebreak: true }, true],
    [{ gamesA: 3, gamesB: 2, tiebreakA: 5, tiebreakB: 4, forcedTiebreak: true }, false],
    [{ gamesA: 7, gamesB: 5 }, false],
  ])('проверяет итог %j', (score, valid) => expect(isValidCompletedScore(score)).toBe(valid));

  it('определяет победителя по геймам', () => {
    expect(winnerFromScore({ gamesA: 4, gamesB: 6 }, 'a', 'b')).toBe('b');
  });

  it('определяет победителя тай-брейка при счёте 5:5', () => {
    expect(winnerFromScore({ gamesA: 5, gamesB: 5, tiebreakA: 4, tiebreakB: 5 }, 'a', 'b')).toBe('b');
  });

  it('определяет победителя принудительного тай-брейка', () => {
    expect(winnerFromScore({ gamesA: 3, gamesB: 3, tiebreakA: 5, tiebreakB: 2, forcedTiebreak: true }, 'a', 'b')).toBe('a');
  });

  it('считает выигранный тай-брейк одним итоговым геймом', () => {
    expect(resultGames({ gamesA: 5, gamesB: 5, tiebreakA: 4, tiebreakB: 5 })).toEqual({ gamesA: 5, gamesB: 6 });
    expect(resultGames({ gamesA: 4, gamesB: 4, tiebreakA: 5, tiebreakB: 3, forcedTiebreak: true })).toEqual({ gamesA: 5, gamesB: 4 });
  });

  it('определяет лидера при сохранении с любым неравным счётом', () => {
    expect(winnerFromScore({ gamesA: 4, gamesB: 3 }, 'a', 'b')).toBe('a');
    expect(winnerFromScore({ gamesA: 1, gamesB: 2 }, 'a', 'b')).toBe('b');
  });

  it('не назначает победителя при полностью равном сохранённом счёте', () => {
    expect(winnerFromScore({ gamesA: 4, gamesB: 4 }, 'a', 'b')).toBeUndefined();
  });

  it('не позволяет продолжить геймы после начала тай-брейка', () => {
    const score = { gamesA: 5, gamesB: 5 };
    expect(changeGames(score, 'A', 1)).toBe(score);
  });

  it('удаляет счёт тай-брейка при исправлении количества геймов', () => {
    const score = { gamesA: 5, gamesB: 5, tiebreakA: 5, tiebreakB: 4 };
    expect(changeGames(score, 'A', -1)).toBe(score);
  });

  it('блокирует изменение геймов после принудительного перехода в тай-брейк', () => {
    const score = { gamesA: 3, gamesB: 3, forcedTiebreak: true };
    expect(changeGames(score, 'A', 1)).toBe(score);
  });
});

describe('таблица', () => {
  const makeMatch = (id: string, a: string, b: string, scoreA: number, scoreB: number, winnerTeamId = scoreA > scoreB ? a : b): Match => ({
    id, round: 1, order: Number(id), teamAId: a, teamBId: b, status: 'completed', score: { gamesA: scoreA, gamesB: scoreB }, plannedStart: new Date().toISOString(), winnerTeamId, revision: 1,
  });

  it('сортирует по победам и личной встрече', () => {
    const list = teams(3);
    const result = calculateStandings(list, [
      makeMatch('1', 'team-1', 'team-2', 6, 4),
      makeMatch('2', 'team-2', 'team-3', 6, 1),
    ]);
    expect(result[0].teamId).toBe('team-1');
    expect(result[0].wins).toBe(1);
  });

  it('при отсутствии личной встречи двух пар использует разницу геймов', () => {
    const result = calculateStandings(teams(4), [
      makeMatch('1', 'team-1', 'team-3', 6, 4),
      makeMatch('2', 'team-2', 'team-4', 6, 0),
    ]);

    expect(result.map((row) => row.teamId)).toEqual(['team-2', 'team-1', 'team-3', 'team-4']);
    expect(result.map((row) => row.gameDifference)).toEqual([6, 2, -2, -6]);
  });

  it('при отсутствии личной встречи и равной разнице использует выигранные геймы', () => {
    const result = calculateStandings(teams(4), [
      makeMatch('1', 'team-1', 'team-3', 6, 4),
      makeMatch('2', 'team-2', 'team-4', 4, 2),
    ]);

    expect(result.map((row) => row.teamId)).toEqual(['team-1', 'team-2', 'team-3', 'team-4']);
    expect(result.slice(0, 2).map((row) => row.gameDifference)).toEqual([2, 2]);
    expect(result.slice(0, 2).map((row) => row.gamesWon)).toEqual([6, 4]);
  });

  it('пересчитывает уже сохранённый тай-брейк в решающий гейм без изменения матча', () => {
    const legacyMatch = makeMatch('1', 'team-1', 'team-2', 5, 5, 'team-2');
    legacyMatch.score = { gamesA: 5, gamesB: 5, tiebreakA: 4, tiebreakB: 5 };
    const result = calculateStandings(teams(2), [legacyMatch]);
    const first = result.find((row) => row.teamId === 'team-1');
    const second = result.find((row) => row.teamId === 'team-2');

    expect(first).toMatchObject({ gamesWon: 5, gamesLost: 6, gameDifference: -1 });
    expect(second).toMatchObject({ gamesWon: 6, gamesLost: 5, gameDifference: 1 });
    expect(legacyMatch.score).toEqual({ gamesA: 5, gamesB: 5, tiebreakA: 4, tiebreakB: 5 });
  });

  it('для трёх пар сначала использует разницу геймов', () => {
    const result = calculateStandings(teams(3), [
      makeMatch('1', 'team-1', 'team-2', 6, 0),
      makeMatch('2', 'team-2', 'team-3', 6, 4),
      makeMatch('3', 'team-3', 'team-1', 6, 4),
    ]);
    expect(result.map((row) => row.teamId)).toEqual(['team-1', 'team-3', 'team-2']);
    expect(result.map((row) => row.gameDifference)).toEqual([4, 0, -4]);
  });

  it('после равной разницы геймов использует число выигранных геймов', () => {
    const result = calculateStandings(teams(3), [
      makeMatch('1', 'team-1', 'team-2', 6, 4),
      makeMatch('2', 'team-2', 'team-3', 4, 2),
      makeMatch('3', 'team-3', 'team-1', 2, 0),
    ]);
    expect(result.map((row) => row.teamId)).toEqual(['team-2', 'team-1', 'team-3']);
    expect(result.map((row) => row.gameDifference)).toEqual([0, 0, 0]);
    expect(result.map((row) => row.gamesWon)).toEqual([8, 6, 4]);
  });

  it('применяет личную встречу, если после разницы геймов остаются две пары', () => {
    const result = calculateStandings(teams(3), [
      makeMatch('1', 'team-1', 'team-2', 6, 4),
      makeMatch('2', 'team-2', 'team-3', 6, 5),
      makeMatch('3', 'team-3', 'team-1', 6, 3),
    ]);
    expect(result.map((row) => row.teamId)).toEqual(['team-3', 'team-1', 'team-2']);
    expect(result[1].gameDifference).toBe(result[2].gameDifference);
    expect(result[1].gamesWon).toBeLessThan(result[2].gamesWon);
  });

  it('применяет личную встречу, если после числа выигранных геймов остаются две пары', () => {
    const result = calculateStandings(teams(3), [
      makeMatch('1', 'team-1', 'team-2', 6, 4),
      makeMatch('2', 'team-2', 'team-3', 4, 2),
      makeMatch('3', 'team-3', 'team-1', 4, 2),
    ]);
    expect(result.map((row) => row.teamId)).toEqual(['team-1', 'team-2', 'team-3']);
    expect(result[0].gamesWon).toBe(result[1].gamesWon);
  });

  it('назначает одинаковое место и требует тай-брейк при полном равенстве трёх пар', () => {
    const result = calculateStandings(teams(3), [
      makeMatch('1', 'team-1', 'team-2', 6, 4),
      makeMatch('2', 'team-2', 'team-3', 6, 4),
      makeMatch('3', 'team-3', 'team-1', 6, 4),
    ]);
    expect(result.map((row) => row.place)).toEqual([1, 1, 1]);
    expect(result.every((row) => row.requiresTiebreak)).toBe(true);
  });

  it('не требует дополнительный тай-брейк до завершения полного круга', () => {
    const result = calculateStandings(teams(3), []);
    expect(result.map((row) => row.place)).toEqual([1, 1, 1]);
    expect(result.some((row) => row.requiresTiebreak)).toBe(false);
  });
});
