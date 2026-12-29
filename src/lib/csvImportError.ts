/** A file the import refuses as a whole; `column` names the header at fault. */
export class CsvImportError extends Error {
  constructor(public code: string, public column?: string) {
    super(code);
  }
}
