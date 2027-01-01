import { z } from 'zod';
import { SOURCE_NAME_MAX } from '@/lib/leadSourceName';

/** What the admin's source form sends, for a new source and for an edited one. */
export const sourceSchema = z.object({
  name: z.string().trim().min(1).max(SOURCE_NAME_MAX),
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.email().max(160).optional().or(z.literal('')),
});
