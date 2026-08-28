import type { Match, Team } from './types';

const BYE = '__bye__';
const FIVE_TEAM_ORDER: Array<[number, number]> = [
  [0, 1], [2, 3], [0, 4], [1, 2], [3, 4],
  [0, 2], [1, 3], [2, 4], [0, 3], [1, 4],
];

function timeZoneOffset(instant: Date, timeZone: string) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant).map((part) => [part.type, part.value]));
  return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second)) - instant.getTime();
}

export function scheduledStartIso(date: string, time: string, timeZone = 'Europe/Belgrade') {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const utcTime = Date.UTC(year, month - 1, day, hour, minute);
  let instant = new Date(utcTime);
  let offset = timeZoneOffset(instant, timeZone);
  instant = new Date(utcTime - offset);
  const correctedOffset = timeZoneOffset(instant, timeZone);
  if (correctedOffset !== offset) {
    offset = correctedOffset;
    instant = new Date(utcTime - offset);
  }
  return instant.toISOString();
}

export function generateRoundRobin(
  teams: Team[],
  options: { date: string; startTime: string; timezone?: string; matchDurationMinutes: number; turnaroundMinutes: number },
): Match[] {
  if (teams.length < 2) return [];
  const ids = teams.map((team) => team.id);
  if (ids.length === 5) {
    const slotMinutes = options.matchDurationMinutes + options.turnaroundMinutes;
    const firstStart = new Date(scheduledStartIso(options.date, options.startTime, options.timezone)).getTime();
    return FIVE_TEAM_ORDER.map(([teamAIndex, teamBIndex], index) => ({
      id: `match-${index + 1}`,
      round: Math.floor(index / 2) + 1,
      order: index + 1,
      teamAId: ids[teamAIndex],
      teamBId: ids[teamBIndex],
      status: index === 0 ? 'next' : 'scheduled',
      score: { gamesA: 0, gamesB: 0 },
      plannedStart: new Date(firstStart + index * slotMinutes * 60_000).toISOString(),
      revision: 0,
    }));
  }
  if (ids.length % 2 !== 0) ids.push(BYE);
  const rotating = [...ids];
  const rounds: Array<Array<[string, string]>> = [];

  for (let round = 0; round < rotating.length - 1; round += 1) {
    const pairings: Array<[string, string]> = [];
    for (let index = 0; index < rotating.length / 2; index += 1) {
      const left = rotating[index];
      const right = rotating[rotating.length - 1 - index];
      if (left !== BYE && right !== BYE) pairings.push([left, right]);
    }
    rounds.push(pairings);
    rotating.splice(1, 0, rotating.pop() as string);
  }

  const ordered: Array<{ round: number; teams: [string, string] }> = [];
  let previous = new Set<string>();
  rounds.forEach((roundMatches, roundIndex) => {
    const remaining = [...roundMatches];
    while (remaining.length) {
      const restfulIndex = remaining.findIndex(([teamA, teamB]) => !previous.has(teamA) && !previous.has(teamB));
      const selectedIndex = restfulIndex >= 0 ? restfulIndex : 0;
      const teamsForMatch = remaining.splice(selectedIndex, 1)[0];
      ordered.push({ round: roundIndex + 1, teams: teamsForMatch });
      previous = new Set(teamsForMatch);
    }
  });

  const slotMinutes = options.matchDurationMinutes + options.turnaroundMinutes;
  return ordered.map(({ round, teams: [teamAId, teamBId] }, index) => ({
    id: `match-${index + 1}`,
    round,
    order: index + 1,
    teamAId,
    teamBId,
    status: index === 0 ? 'next' : 'scheduled',
    score: { gamesA: 0, gamesB: 0 },
    plannedStart: new Date(new Date(scheduledStartIso(options.date, options.startTime, options.timezone)).getTime() + index * slotMinutes * 60_000).toISOString(),
    revision: 0,
  }));
}

export function recalculatePlannedTimes(matches: Match[], matchDurationMinutes: number, turnaroundMinutes: number): Match[] {
  const sorted = [...matches].sort((a, b) => a.order - b.order);
  let nextStart: Date | undefined;
  return sorted.map((match, index) => {
    if (index === 0 || match.plannedStartLocked) nextStart = new Date(match.plannedStart);
    const plannedStart = nextStart?.toISOString() ?? match.plannedStart;
    const anchor = match.actualEnd ? new Date(match.actualEnd) : new Date(plannedStart);
    const duration = match.status === 'completed' ? turnaroundMinutes : matchDurationMinutes + turnaroundMinutes;
    nextStart = new Date(anchor.getTime() + duration * 60_000);
    return { ...match, plannedStart };
  });
}

export function reschedulePlannedTimes(matches: Match[], matchId: string, plannedStart: string, matchDurationMinutes: number, turnaroundMinutes: number): Match[] {
  const sorted = [...matches].sort((a, b) => a.order - b.order);
  const startIndex = sorted.findIndex((match) => match.id === matchId);
  if (startIndex < 0) throw new Error('Матч не найден');
  if (!['next', 'scheduled'].includes(sorted[startIndex].status) || sorted[startIndex].actualStart) throw new Error('Время можно изменить только до начала матча');

  const slotMilliseconds = (matchDurationMinutes + turnaroundMinutes) * 60_000;
  let nextStart = new Date(plannedStart);
  if (Number.isNaN(nextStart.getTime())) throw new Error('Укажите корректное время матча');

  return sorted.map((match, index) => {
    if (index < startIndex) return match;
    const next = {
      ...match,
      plannedStart: nextStart.toISOString(),
      plannedStartLocked: index === startIndex || undefined,
      revision: match.revision + 1,
    };
    nextStart = new Date(nextStart.getTime() + slotMilliseconds);
    return next;
  });
}
