// The sales report's URL state, one writer: a link changes what it names and
// keeps the rest, so a period survives a click on a reason and back.
export interface SalesReportState {
  period: string;
  owner: string | null;
  result: string | null;
  reason: string | null;
}

export function salesReportHref(state: SalesReportState, change: Partial<SalesReportState> = {}, base = '/sales/reports'): string {
  const next = { ...state, ...change };
  const params = new URLSearchParams({ period: next.period });
  if (next.owner) params.set('owner', next.owner);
  if (next.result) params.set('result', next.result);
  if (next.reason) params.set('reason', next.reason);
  return `${base}?${params}`;
}
