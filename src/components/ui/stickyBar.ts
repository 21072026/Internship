/**
 * The bar with what to do with the ticked rows stays in sight while the reader
 * goes on ticking further down. Put it on a direct sibling of the list, or it
 * leaves with the box around it. The edge is a ring, not padding: the list does not
 * jump under the pointer at the first tick. Not on a phone, where the bar
 * wraps to half the screen. Under the menus (z-20), over a table head (z-10).
 */
export const STICKY_BAR = 'sticky-bar rounded-sm bg-white shadow-md ring-8 ring-white dark:bg-gray-900 dark:ring-gray-900 md:sticky md:top-16 md:z-[15] lg:top-3';

/**
 * The same for the save button of a form longer than the screen, at the foot of
 * the window. The result of saving belongs inside it, or it is written where the
 * reader is not looking. Direct child of the form.
 */
export const STICKY_SAVE = 'space-y-3 bg-white py-3 dark:bg-gray-900 md:sticky md:bottom-[var(--fixed-bottom-inset,0px)] md:z-[15] md:border-t md:border-gray-200 dark:md:border-gray-800 print:static';
