/** What became of a save, where the form is: a refusal reads as one and is announced at once. */
export interface SaveResult {
  ok: boolean;
  text: string;
}

export function SaveMessage({ result, className = 'mt-2', testId }: { result: SaveResult | null; className?: string; testId?: string }) {
  if (!result) return null;
  return (
    <p role={result.ok ? 'status' : 'alert'} className={`text-sm ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'} ${className}`} data-testid={testId}>
      {result.text}
    </p>
  );
}
