export type TournamentStatus = 'draft' | 'published' | 'in_progress' | 'completed';
export type MatchStatus = 'scheduled' | 'next' | 'live' | 'completed' | 'cancelled';

export interface Tournament {
  id: string;
  name: string;
  date: string;
  startTime: string;
  timezone: string;
  status: TournamentStatus;
  visibility: 'public';
  matchDurationMinutes: number;
  turnaroundMinutes: number;
  updatedAt: string;
}

export interface Participant { id: string; name: string; active: boolean; }
export interface Team { id: string; participantIds: [string, string]; displayName: string; letter?: string; active?: boolean; }
export interface MatchScore { gamesA: number; gamesB: number; tiebreakA?: number; tiebreakB?: number; forcedTiebreak?: boolean; }

export interface Match {
  id: string;
  round: number;
  order: number;
  teamAId: string;
  teamBId: string;
  status: MatchStatus;
  score: MatchScore;
  plannedStart: string;
  plannedStartLocked?: boolean;
  actualStart?: string;
  actualEnd?: string;
  winnerTeamId?: string;
  revision: number;
}

export interface Standing {
  place: number;
  teamId: string;
  played: number;
  wins: number;
  losses: number;
  setsWon: number;
  setsLost: number;
  gamesWon: number;
  gamesLost: number;
  gameDifference: number;
  requiresTiebreak?: boolean;
}

export interface TournamentBundle {
  tournament: Tournament;
  participants: Participant[];
  teams: Team[];
  matches: Match[];
}

export interface AdminAction {
  id: string;
  tournamentId: string;
  actorUid: string;
  actorName: string;
  action: string;
  createdAt: string;
  payload?: Record<string, unknown>;
}

export interface AdminIdentity { uid: string; displayName: string; }
