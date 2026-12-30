// Connection to the host program: WebView2 on Windows, WebKit on the Mac. Without it (browser tests)
// messages end up in window.__sent, and window.__recv() plays the sender.

const wv = window.chrome && window.chrome.webview;
const wk = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.flimmer;
const listeners = [];

export const isMac = !!wk;

export function send(msg) {
  if (wk) wk.postMessage(msg);
  else if (wv) wv.postMessage(msg);
  else (window.__sent = window.__sent || []).push(msg);
}

export function onMessage(fn) { listeners.push(fn); }

function deliver(msg) { for (const fn of listeners) fn(msg); }

if (wv) wv.addEventListener('message', (e) => deliver(e.data));
else window.__recv = deliver;

// On the Mac the F keys belong to the system, so the usual commands apply there.
const MAC_KEYS = { F1: '⌘ K', F2: '⌘ S', F3: '⌘ O', F4: '⌘ W', F5: '⌘ R', F11: '⌃ ⌘ F', 'Strg + Tab': '⌃ ⇥' };
export const keyName = (k) => (isMac && MAC_KEYS[k]) || k;
