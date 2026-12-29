import { z } from 'zod';
import { MAX_MEETING_MINUTES, MIN_MEETING_MINUTES } from '@/lib/meetingDuration';

// Apart from meetingDuration.ts so that browser code asking when a meeting ends
// does not load zod with it (it put /portal over its JavaScript budget).

/** The field every create/update schema spreads — optional, validated the same way everywhere. */
export const durationMinutesField = z.number().int().min(MIN_MEETING_MINUTES).max(MAX_MEETING_MINUTES).optional();
