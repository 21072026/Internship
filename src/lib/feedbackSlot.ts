// Where the "Report a problem" button goes when the page has no free corner for
// it. A chat on a phone fills the screen and its Send button sits in the bottom
// right corner, exactly where the floating button is, and nothing there scrolls
// out from under it. So the chat header offers a place (MessagesShell) and the
// widget puts its button there. The widget renders it, not the header: when it
// did not load there is no button, never a dead one.

let slot: HTMLElement | null = null;
const listeners = new Set<() => void>();

/** A ref callback: React calls it with the element, and with null when it goes. */
export function setFeedbackSlot(el: HTMLElement | null) {
  slot = el;
  listeners.forEach((l) => l());
}

export function getFeedbackSlot() {
  return slot;
}

export function subscribeFeedbackSlot(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
