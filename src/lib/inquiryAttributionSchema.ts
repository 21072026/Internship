import { z } from 'zod';

// Where a public form's visitor came from, as posted (#2569). Cleaned and capped
// by readInquiryAttribution(); these bounds only refuse absurd bodies.
const utmValue = z.string().max(300).optional();

export const attributionFields = {
  utm: z
    .object({ source: utmValue, medium: utmValue, campaign: utmValue, term: utmValue, content: utmValue })
    .optional(),
  referrer: z.string().max(2000).optional(),
  // Which of our own pages the visit started on; publicEntryPath() decides what is kept.
  entryPath: z.string().max(2000).optional(),
};
