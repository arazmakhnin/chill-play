import type { Match, Standing, Team } from './types';
import { resultGames } from './scoring';

type StandingWithoutPlace = Omit<Standing, 'place'>;
type RankedSegment = { rows: StandingWithoutPlace[]; requiresTiebreak: boolean };

function groupByValue(rows: StandingWithoutPlace[], value: (row: StandingWithoutPlace) => number) {
  const groups = new Map<number, StandingWithoutPlace[]>();
  rows.forEach((row) => groups.set(value(row), [...(groups.get(value(row)) ?? []), row]));
  return [...groups.entries()].sort(([left], [right]) => right - left).map(([, group]) => group);
}

export function calculateStandings(teams: Team[], matches: Match[]): Standing[] {
  const table = new Map<string, StandingWithoutPlace>();
  teams.forEach((team) => table.set(team.id, { teamId: team.id, played: 0, wins: 0, losses: 0, setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, gameDifference: 0 }));
  const completed = matches.filter((match) => match.status === 'completed' && match.winnerTeamId);
  completed.forEach((match) => {
    const teamA = table.get(match.teamAId);
    const teamB = table.get(match.teamBId);
    if (!teamA || !teamB) return;
    const games = resultGames(match.score);
    teamA.played += 1; teamB.played += 1;
    teamA.gamesWon += games.gamesA; teamA.gamesLost += games.gamesB;
    teamB.gamesWon += games.gamesB; teamB.gamesLost += games.gamesA;
    if (match.winnerTeamId === match.teamAId) {
      teamA.wins += 1; teamA.setsWon += 1; teamB.losses += 1; teamB.setsLost += 1;
    } else {
      teamB.wins += 1; teamB.setsWon += 1; teamA.losses += 1; teamA.setsLost += 1;
    }
  });
  const rows = [...table.values()].map((row) => ({ ...row, gameDifference: row.gamesWon - row.gamesLost }));
  const roundRobinComplete = rows.every((row) => row.played === Math.max(0, teams.length - 1));
  const headToHeadWinner = (left: Standing, right: Standing) => completed.find((match) =>
    (match.teamAId === left.teamId && match.teamBId === right.teamId)
    || (match.teamAId === right.teamId && match.teamBId === left.teamId),
  )?.winnerTeamId;

  const resolveHeadToHead = (group: StandingWithoutPlace[]): RankedSegment[] => {
    if (group.length !== 2) return [{ rows: group, requiresTiebreak: roundRobinComplete && group.length > 1 }];
    const winner = headToHeadWinner(group[0] as Standing, group[1] as Standing);
    if (!winner) return [{ rows: group, requiresTiebreak: roundRobinComplete }];
    return winner === group[0].teamId
      ? [{ rows: [group[0]], requiresTiebreak: false }, { rows: [group[1]], requiresTiebreak: false }]
      : [{ rows: [group[1]], requiresTiebreak: false }, { rows: [group[0]], requiresTiebreak: false }];
  };

  const resolveMultiple = (group: StandingWithoutPlace[], criterionIndex = 0): RankedSegment[] => {
    if (group.length <= 1) return [{ rows: group, requiresTiebreak: false }];
    if (group.length === 2) return resolveHeadToHead(group);
    const criteria = [(row: StandingWithoutPlace) => row.gameDifference, (row: StandingWithoutPlace) => row.gamesWon];
    if (criterionIndex >= criteria.length) {
      const stable = [...group].sort((left, right) => left.teamId.localeCompare(right.teamId, 'en'));
      return [{ rows: stable, requiresTiebreak: roundRobinComplete }];
    }
    return groupByValue(group, criteria[criterionIndex]).flatMap((subgroup) => {
      if (subgroup.length === 2) return resolveHeadToHead(subgroup);
      return resolveMultiple(subgroup, criterionIndex + 1);
    });
  };

  const segments = groupByValue(rows, (row) => row.wins).flatMap((group) =>
    group.length === 2 ? resolveHeadToHead(group) : resolveMultiple(group),
  );
  let nextPlace = 1;
  return segments.flatMap((segment) => {
    const place = nextPlace;
    nextPlace += segment.rows.length;
    return segment.rows.map((row) => ({ ...row, place, requiresTiebreak: segment.requiresTiebreak || undefined }));
  });
}
