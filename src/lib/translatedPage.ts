/**
 * Keeps a page alive that the browser is translating.
 *
 * Chrome's translation (and the extensions like it) takes each text node out of
 * the page and puts a <font> with the translated words in its place. React still
 * holds the old node: the next time it removed that text or put something in
 * front of it, the DOM threw a NotFoundError and the whole page became "Something
 * went wrong". A visitor who reads the product in a language we do not offer met
 * that on the first mistyped password (facebook/react#11538).
 *
 * Only a TEXT node that is no longer where React left it is let through: it is
 * gone already, so removing it is done, and what was to stand in front of it goes
 * to the end of the same parent. Every other misplaced node still throws, because
 * that is a mistake of ours. The translated words can stay until the next change
 * of that element; they are not ours to find.
 */
export const TRANSLATED_PAGE =
  '(function(){var p=Node.prototype,rm=p.removeChild,ins=p.insertBefore;' +
  'var gone=function(parent,n){return !!n&&n.nodeType===3&&n.parentNode!==parent;};' +
  'p.removeChild=function(n){return gone(this,n)?n:rm.apply(this,arguments);};' +
  'p.insertBefore=function(n,ref){return gone(this,ref)?ins.call(this,n,null):ins.apply(this,arguments);};})();';
