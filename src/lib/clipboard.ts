export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Modern kopyalama yöntemi çalışmazsa fallback'e geçiyoruz.
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  // The copy needs the focus for a moment; the button that was pressed gets it back.
  const pressed = document.activeElement;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';

  document.body.appendChild(textarea);

  try {
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (pressed instanceof HTMLElement) pressed.focus({ preventScroll: true });
  }
}
