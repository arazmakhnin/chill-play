import type { TournamentBundle } from './domain/types';

export const productionBundle: TournamentBundle = {
  tournament: {
    id: 'main',
    name: 'Chill & Play',
    date: '2026-08-28',
    startTime: '10:00',
    timezone: 'Europe/Belgrade',
    status: 'draft',
    visibility: 'public',
    matchDurationMinutes: 45,
    turnaroundMinutes: 5,
    updatedAt: '2026-08-28T10:00:00+02:00',
  },
  participants: [],
  teams: [],
  matches: [],
};
