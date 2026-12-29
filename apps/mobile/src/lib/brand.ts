import { useMemo } from 'react';
import { readableOn } from './contrast';
import { INTERNSHIP_PRODUCT } from './products';
import { useSession } from './session';
import { useAppTheme } from './theme';

/**
 * The product's colour in its two uses: `tint` fills a button that carries
 * white text; `accent` is the same colour as text or an icon on the screen,
 * lightened in dark mode so that it can be read.
 */
export function useBrand(): { tint: string; accent: string } {
  const { product } = useSession();
  const { c } = useAppTheme();
  const tint = product?.color ?? INTERNSHIP_PRODUCT.color;
  // Against the card: in dark mode the lighter of the two surfaces it sits on.
  return useMemo(() => ({ tint, accent: readableOn(tint, c.card) }), [tint, c.card]);
}
