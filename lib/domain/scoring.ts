import type { MatchScore } from './types';

function isValidShortTiebreak(score: MatchScore) {
  const tieA = score.tiebreakA;
  const tieB = score.tiebreakB;
  if (tieA === undefined || tieB === undefined) return false;
  if (!Number.isInteger(tieA) || !Number.isInteger(tieB) || tieA < 0 || tieB < 0) return false;
  return Math.max(tieA, tieB) === 5 && Math.min(tieA, tieB) <= 4;
}

export function isValidCompletedScore(score: MatchScore) {
  const winner = Math.max(score.gamesA, score.gamesB);
  const loser = Math.min(score.gamesA, score.gamesB);
  const regularTiebreak = score.gamesA === 5 && score.gamesB === 5;
  const forcedTiebreak = score.forcedTiebreak === true
    && score.gamesA === score.gamesB
    && score.gamesA < 5;
  if (winner === 6 && loser <= 4) return true;
  return (regularTiebreak || forcedTiebreak) && isValidShortTiebreak(score);
}

export function winnerFromScore(score: MatchScore, teamAId: string, teamBId: string) {
  if (score.gamesA !== score.gamesB) return score.gamesA > score.gamesB ? teamAId : teamBId;
  if (score.tiebreakA === undefined || score.tiebreakB === undefined || score.tiebreakA === score.tiebreakB) return undefined;
  return score.tiebreakA > score.tiebreakB ? teamAId : teamBId;
}

export function resultGames(score: MatchScore) {
  if (score.gamesA !== score.gamesB || score.tiebreakA === undefined || score.tiebreakB === undefined || score.tiebreakA === score.tiebreakB) {
    return { gamesA: score.gamesA, gamesB: score.gamesB };
  }
  return score.tiebreakA > score.tiebreakB
    ? { gamesA: score.gamesA + 1, gamesB: score.gamesB }
    : { gamesA: score.gamesA, gamesB: score.gamesB + 1 };
}

export function changeGames(score: MatchScore, side: 'A' | 'B', delta: 1 | -1): MatchScore {
  if (score.forcedTiebreak || score.tiebreakA !== undefined || score.tiebreakB !== undefined) return score;
  if (delta === 1 && (isValidCompletedScore(score) || (score.gamesA === 5 && score.gamesB === 5))) return score;
  const field = side === 'A' ? 'gamesA' : 'gamesB';
  const next = { ...score, [field]: Math.max(0, Math.min(6, score[field] + delta)) };
  if (next.gamesA === 5 && next.gamesB === 5) return next;
  return { gamesA: next.gamesA, gamesB: next.gamesB };
}
