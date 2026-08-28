import type { Match, Standing, Team } from './types';

export function calculateStandings(teams: Team[], matches: Match[]): Standing[] {
  const table = new Map<string, Omit<Standing, 'place'>>();
  teams.forEach((team) => table.set(team.id, { teamId: team.id, played: 0, wins: 0, losses: 0, setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, gameDifference: 0 }));
  const completed = matches.filter((match) => match.status === 'completed' && match.winnerTeamId);
  completed.forEach((match) => {
    const teamA = table.get(match.teamAId);
    const teamB = table.get(match.teamBId);
    if (!teamA || !teamB) return;
    teamA.played += 1; teamB.played += 1;
    teamA.gamesWon += match.score.gamesA; teamA.gamesLost += match.score.gamesB;
    teamB.gamesWon += match.score.gamesB; teamB.gamesLost += match.score.gamesA;
    if (match.winnerTeamId === match.teamAId) {
      teamA.wins += 1; teamA.setsWon += 1; teamB.losses += 1; teamB.setsLost += 1;
    } else {
      teamB.wins += 1; teamB.setsWon += 1; teamA.losses += 1; teamA.setsLost += 1;
    }
  });
  const rows = [...table.values()].map((row) => ({ ...row, gameDifference: row.gamesWon - row.gamesLost }));
  const headToHeadWinner = (left: Standing, right: Standing) => completed.find((match) =>
    (match.teamAId === left.teamId && match.teamBId === right.teamId)
    || (match.teamAId === right.teamId && match.teamBId === left.teamId),
  )?.winnerTeamId;
  rows.sort((left, right) => {
    if (right.wins !== left.wins) return right.wins - left.wins;
    const tiedCount = rows.filter((row) => row.wins === left.wins).length;
    if (tiedCount === 2) {
      const winner = headToHeadWinner(left as Standing, right as Standing);
      if (winner === left.teamId) return -1;
      if (winner === right.teamId) return 1;
    }
    const leftSetDiff = left.setsWon - left.setsLost;
    const rightSetDiff = right.setsWon - right.setsLost;
    if (rightSetDiff !== leftSetDiff) return rightSetDiff - leftSetDiff;
    if (right.gameDifference !== left.gameDifference) return right.gameDifference - left.gameDifference;
    return teams.find((team) => team.id === left.teamId)!.displayName.localeCompare(teams.find((team) => team.id === right.teamId)!.displayName, 'ru');
  });
  return rows.map((row, index) => ({ ...row, place: index + 1 }));
}
