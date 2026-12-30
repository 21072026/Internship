import { roleHome } from '@/lib/roleHome';
import { landsOnSalesAfterSignIn, SALES_HOME } from '@/lib/salesSurface';
import { verticalCapabilities } from '@/lib/verticals';

/** Where a person lands right after signing in: the role's home, a sales rep's being /sales (#3647). */
export function homeAfterSignIn(role: string | null | undefined, vertical: Parameters<typeof verticalCapabilities>[0]): string {
  return landsOnSalesAfterSignIn(role, verticalCapabilities(vertical)) ? SALES_HOME : roleHome(role);
}
