/**
 * Paper is white. A browser drops the dark page background when it prints but
 * keeps the text colours made for it, so a page printed in dark mode came out as
 * pale grey on white. The `dark` class is taken off for the print and put back
 * after it. An inline script beside the theme one: it has to work on every page,
 * signed in or not, and Ctrl+P goes through no component of ours.
 */
export const PRINT_LIGHT =
  "(function(){var c=document.documentElement.classList,was=false;" +
  "addEventListener('beforeprint',function(){if(c.contains('dark')){was=true;c.remove('dark');}});" +
  "addEventListener('afterprint',function(){if(was){was=false;c.add('dark');}});})();";
