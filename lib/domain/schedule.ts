import type { Match, Team } from './types';

const BYE = '__bye__';

function toIso(date: string, time: string, offsetMinutes: number) {
  const start = new Date(`${date}T${time}:00`);
  start.setMinutes(start.getMinutes() + offsetMinutes);
  return start.toISOString();
}

export function generateRoundRobin(
  teams: Team[],
  options: { date: string; startTime: string; matchDurationMinutes: number; turnaroundMinutes: number },
  random: () => number = Math.random,
): Match[] {
  if (teams.length < 2) return [];
  const ids = teams.map((team) => team.id);
  for (let index = ids.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [ids[index], ids[target]] = [ids[target], ids[index]];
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
    plannedStart: toIso(options.date, options.startTime, index * slotMinutes),
    revision: 0,
  }));
}

export function recalculatePlannedTimes(matches: Match[], matchDurationMinutes: number, turnaroundMinutes: number): Match[] {
  const sorted = [...matches].sort((a, b) => a.order - b.order);
  let nextStart: Date | undefined;
  return sorted.map((match, index) => {
    if (index === 0) nextStart = new Date(match.plannedStart);
    const plannedStart = nextStart?.toISOString() ?? match.plannedStart;
    const anchor = match.actualEnd ? new Date(match.actualEnd) : new Date(plannedStart);
    const duration = match.status === 'completed' ? turnaroundMinutes : matchDurationMinutes + turnaroundMinutes;
    nextStart = new Date(anchor.getTime() + duration * 60_000);
    return { ...match, plannedStart };
  });
}
