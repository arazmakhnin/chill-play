import type { TournamentBundle } from './domain/types';
import { generateRoundRobin } from './domain/schedule';
import { winnerFromScore } from './domain/scoring';

const participants = ['Анна', 'Мария', 'София', 'Елена', 'Ольга', 'Ирина', 'Вера', 'Алиса', 'Дарья', 'Полина', 'Наталья', 'Ксения']
  .map((name, index) => ({ id: `player-${index + 1}`, name, active: true }));
const teams = [['Анна', 'Мария'], ['София', 'Елена'], ['Ольга', 'Ирина'], ['Вера', 'Алиса'], ['Дарья', 'Полина'], ['Наталья', 'Ксения']]
  .map(([first, second], index) => ({ id: `team-${index + 1}`, participantIds: [`player-${index * 2 + 1}`, `player-${index * 2 + 2}`] as [string, string], displayName: `${first} · ${second}`, letter: String.fromCharCode(65 + index), active: true }));
const date = '2026-08-28';
const tournament = { id: 'demo', name: 'Chill & Play', date, startTime: '10:00', timezone: 'Europe/Belgrade', status: 'in_progress' as const, visibility: 'public' as const, matchDurationMinutes: 45, turnaroundMinutes: 5, updatedAt: '2026-08-28T10:00:00+02:00' };
const matches = generateRoundRobin(teams, tournament);
const results = [{ gamesA: 6, gamesB: 3 }, { gamesA: 4, gamesB: 6 }, { gamesA: 5, gamesB: 5, tiebreakA: 5, tiebreakB: 3 }];
results.forEach((score, index) => {
  matches[index] = { ...matches[index], status: 'completed', score, winnerTeamId: winnerFromScore(score, matches[index].teamAId, matches[index].teamBId), actualEnd: `2026-08-28T${String(10 + index).padStart(2, '0')}:45:00+02:00` };
});
matches[3] = { ...matches[3], status: 'live', score: { gamesA: 4, gamesB: 3 }, actualStart: '2026-08-28T13:00:00+02:00' };
matches[4] = { ...matches[4], status: 'next' };
export const demoBundle: TournamentBundle = { tournament, participants, teams, matches };
