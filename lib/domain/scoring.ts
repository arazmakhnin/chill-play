import type { MatchScore } from './types';

export function isValidCompletedScore(score: MatchScore) {
  const winner = Math.max(score.gamesA, score.gamesB);
  const loser = Math.min(score.gamesA, score.gamesB);
  if (winner === 6 && loser <= 4) return true;
  if (winner === 7 && loser === 5) return true;
  if (winner === 7 && loser === 6) {
    const tieA = score.tiebreakA;
    const tieB = score.tiebreakB;
    if (tieA === undefined || tieB === undefined) return false;
    const high = Math.max(tieA, tieB);
    const low = Math.min(tieA, tieB);
    return high >= 7 && high - low >= 2;
  }
  return false;
}

export function winnerFromScore(score: MatchScore, teamAId: string, teamBId: string) {
  if (!isValidCompletedScore(score)) return undefined;
  return score.gamesA > score.gamesB ? teamAId : teamBId;
}

export function changeGames(score: MatchScore, side: 'A' | 'B', delta: 1 | -1): MatchScore {
  const field = side === 'A' ? 'gamesA' : 'gamesB';
  return { ...score, [field]: Math.max(0, Math.min(7, score[field] + delta)) };
}
