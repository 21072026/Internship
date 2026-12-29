// Files a web page makes itself (#2775): recovery codes, the calendar's .ics, a
// CSV export. The page builds a Blob and clicks an <a download> on it, which a
// web view ignores without a word: Android's download manager cannot read a
// `blob:` address and iOS has nowhere to put it. The page hands the bytes to the
// app instead. Printing is the same story: `print()` does nothing here, so the
// app says so and offers the browser. Dependency-free so `npm test` pins it.

/** Above this the text of the message itself would strain the phone; no page makes a file near it. */
export const MAX_PAGE_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Injected before the page's own scripts. A page revokes the address right after
 * the click, and usually clicks a link that is not in the document, so the blob
 * is looked up at the click itself and `click()` is wrapped as well.
 */
export const FILE_HOOK_JS = `
  (function () {
    if (window.__internCrmFileHook) return;
    window.__internCrmFileHook = true;
    var blobs = new Map();
    var create = URL.createObjectURL;
    var revoke = URL.revokeObjectURL;
    URL.createObjectURL = function (object) {
      var url = create.apply(URL, arguments);
      if (object instanceof Blob) blobs.set(url, object);
      return url;
    };
    URL.revokeObjectURL = function (url) {
      blobs.delete(String(url));
      return revoke.apply(URL, arguments);
    };
    function post(message) {
      window.ReactNativeWebView.postMessage(JSON.stringify(message));
    }
    function take(a) {
      var blob = a.hasAttribute('download') ? blobs.get(a.href) : null;
      if (!blob) return false;
      if (blob.size > ${MAX_PAGE_FILE_BYTES}) {
        post({ type: 'file', failed: true });
        return true;
      }
      var name = a.getAttribute('download') || '';
      var reader = new FileReader();
      reader.onload = function () {
        var url = String(reader.result);
        post({ type: 'file', name: name, mime: blob.type, data: url.slice(url.indexOf(',') + 1) });
      };
      reader.onerror = function () { post({ type: 'file', failed: true }); };
      reader.readAsDataURL(blob);
      return true;
    }
    var click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!take(this)) click.call(this);
    };
    window.print = function () { post({ type: 'print' }); };
    // A blank window is opened to write a printable page into. This view has only
    // the one window, so the page the person is on would be overwritten.
    var open = window.open;
    window.open = function (url, name, features) {
      if (url && url !== 'about:blank') return open.apply(window, arguments);
      // The small floating window of a call asks for a popup; it copes without one.
      if (!/popup/.test(features || '')) post({ type: 'print' });
      return null;
    };
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
      if (a && take(a)) e.preventDefault();
    }, true);
  })();
  true;
`;

export type PageFile = { name: string; type: string; bytes: Uint8Array<ArrayBuffer> };

/** A file the page handed over, 'failed' when it could not be read, null for any other message. */
export function parsePageFile(data: string): PageFile | 'failed' | null {
  try {
    const msg = JSON.parse(data) as { type?: unknown; failed?: unknown; name?: unknown; mime?: unknown; data?: unknown };
    if (msg.type !== 'file') return null;
    if (msg.failed === true || typeof msg.data !== 'string') return 'failed';
    let text: string;
    try {
      text = atob(msg.data);
    } catch {
      return 'failed';
    }
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return {
      name: typeof msg.name === 'string' && msg.name ? msg.name : 'file',
      // "text/csv;charset=utf-8" is not a type the phone knows an app for.
      type: typeof msg.mime === 'string' ? msg.mime.split(';')[0].trim() : '',
      bytes,
    };
  } catch {
    return null;
  }
}

export function isPrintMessage(data: string): boolean {
  try {
    return (JSON.parse(data) as { type?: unknown } | null)?.type === 'print';
  } catch {
    return false;
  }
}
