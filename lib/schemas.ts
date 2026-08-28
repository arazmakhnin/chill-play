import { z } from 'zod';

const participant = z.object({ id: z.string(), name: z.string().min(1), active: z.boolean() });
const team = z.object({ id: z.string(), participantIds: z.tuple([z.string(), z.string()]), displayName: z.string().min(1), letter: z.string().regex(/^[A-Z]+$/).optional(), active: z.boolean().optional() });
const score = z.object({ gamesA: z.number().int().min(0).max(7), gamesB: z.number().int().min(0).max(7), tiebreakA: z.number().int().min(0).optional(), tiebreakB: z.number().int().min(0).optional() });
const match = z.object({ id: z.string(), round: z.number().int().positive(), order: z.number().int().positive(), teamAId: z.string(), teamBId: z.string(), status: z.enum(['scheduled', 'next', 'live', 'completed', 'cancelled']), score, plannedStart: z.string(), plannedStartLocked: z.boolean().optional(), actualStart: z.string().optional(), actualEnd: z.string().optional(), winnerTeamId: z.string().optional(), revision: z.number().int().min(0) });
const tournament = z.object({ id: z.string(), name: z.string().min(1), date: z.string(), startTime: z.string(), timezone: z.string(), status: z.enum(['draft', 'published', 'in_progress', 'completed']), visibility: z.literal('public'), matchDurationMinutes: z.number().int().positive(), turnaroundMinutes: z.number().int().min(0), updatedAt: z.string() });

export const tournamentBundleSchema = z.object({ tournament, participants: z.array(participant), teams: z.array(team), matches: z.array(match) });
