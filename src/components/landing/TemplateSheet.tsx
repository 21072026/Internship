import type { SheetBlock } from '@/lib/publicTemplates';

// The sheet of a free template: ink on white in every theme, because it is
// what comes out of the printer. Real tables and headings, so a copy pasted
// into a word processor keeps its shape.

// Keeps an empty cell or line open when the sheet is pasted elsewhere.
const BLANK = '\u00a0';

const cell = 'border border-gray-400 px-1.5 py-1.5 sm:px-2 text-left align-top';

function Block({ block }: { block: SheetBlock }) {
  switch (block.kind) {
    case 'fields': {
      const rows = Array.from({ length: Math.ceil(block.labels.length / 2) }, (_, i) => block.labels.slice(i * 2, i * 2 + 2));
      return (
        <table className="w-full table-fixed border-collapse">
          <tbody>
            {rows.map((pair) => (
              <tr key={pair[0]}>
                {pair.map((label) => (
                  <td key={label} className="border-b border-gray-400 pb-1 pr-2 pt-4 text-left align-bottom">{label}:</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case 'table': {
      // Scores are narrow columns; a tasks column gets the room.
      const last = block.head.length - 1;
      const width = (i: number) => {
        if (last === 1) return i === 0 ? 'w-2/5' : '';
        if (block.wide === 'first') return i > 0 ? 'w-16 sm:w-32' : '';
        if (last > 2) return i > 0 ? 'w-10 sm:w-16' : '';
        return ['w-24 sm:w-32', '', 'w-10 sm:w-16'][i];
      };
      return (
        <table className="w-full border-collapse">
          <thead>
            <tr>
              {block.head.map((h, i) => (
                <th key={h} scope="col" className={`${cell} font-semibold ${width(i)}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row) => (
              <tr key={row} className="h-12">
                <th scope="row" className={`${cell} font-normal`}>{row}</th>
                {block.head.slice(1).map((h) => <td key={h} className={cell}>{BLANK}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case 'space':
      return (
        <div className="break-inside-avoid">
          <h3 className="font-semibold">{block.label}</h3>
          {Array.from({ length: block.lines }, (_, i) => <p key={i} className="h-7 border-b border-gray-400">{BLANK}</p>)}
        </div>
      );
    case 'text':
      return (
        <div className="break-inside-avoid">
          <h3 className="font-semibold">{block.label}</h3>
          <p className="mt-1 leading-relaxed">{block.body}</p>
        </div>
      );
    case 'guide':
      // On a phone the columns have fixed shares and long words hyphenate or
      // break, so the width never depends on the reader's font.
      return (
        <table className="w-full table-fixed border-collapse hyphens-auto break-words text-xs sm:table-auto sm:text-sm print:table-auto print:text-sm">
          <thead>
            <tr>{block.head.map((h) => <th key={h} scope="col" className={`${cell} font-semibold`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {block.rows.map(([first, ...rest]) => (
              <tr key={first}>
                <th scope="row" className={`${cell} font-medium`}>{first}</th>
                {rest.map((text, i) => <td key={i} className={`${cell} sm:last:[overflow-wrap:anywhere]`}>{text}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'sign':
      return (
        <table className="w-full table-fixed break-inside-avoid border-separate border-spacing-x-4">
          <tbody>
            <tr>
              {block.labels.map((label) => <td key={label} className="border-t border-gray-500 pt-1 text-left align-top text-xs">{label}</td>)}
            </tr>
          </tbody>
        </table>
      );
  }
}

export const TEMPLATE_SHEET_ID = 'template-sheet';

export function TemplateSheet({ title, blocks }: { title: string; blocks: readonly SheetBlock[] }) {
  return (
    <div id={TEMPLATE_SHEET_ID} data-testid="template-sheet" className="mx-auto max-w-3xl space-y-5 rounded-lg border border-gray-300 bg-white p-5 text-sm text-gray-900 shadow-lg dark:!bg-white dark:!text-gray-900 sm:p-10 print:max-w-none print:border-0 print:p-0 print:shadow-none">
      <h2 className="text-xl font-bold">{title}</h2>
      {blocks.map((block, i) => (
        <div key={i} className={block.kind === 'sign' ? 'pt-10' : undefined}>
          <Block block={block} />
        </div>
      ))}
    </div>
  );
}
