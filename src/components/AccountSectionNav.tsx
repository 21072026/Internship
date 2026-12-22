/**
 * The table of contents of the settings page (#4155), which is a dozen cards
 * long: plain anchors, so a link to one section can be shared and works before
 * the page has hydrated. One scrolling row on a phone, wrapped from `sm` up.
 */
export function AccountSectionNav({ label, sections }: { label: string; sections: { id: string; label: string }[] }) {
  return (
    <nav
      aria-label={label}
      className="-mx-4 mb-6 flex max-w-4xl gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0"
      data-testid="account-sections"
    >
      {sections.map((s) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-gray-300 bg-white px-4 text-sm text-gray-700 hover:bg-gray-50 sm:min-h-9 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
        >
          {s.label}
        </a>
      ))}
    </nav>
  );
}
