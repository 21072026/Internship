import { z } from 'zod';

/**
 * A web link somebody typed and somebody else will click. `z.url()` alone takes
 * any scheme, `javascript:` included.
 */
export const httpUrl = () => z.url({ protocol: /^https?$/ });
