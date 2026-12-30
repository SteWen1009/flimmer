// Verbindung zum Programm: WebView2 auf Windows, WebKit am Mac. Ohne Programm (Test im Browser)
// landen Nachrichten in window.__sent, und window.__recv() spielt den Absender.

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

// Am Mac gehören die F-Tasten dem System, dort gelten die gewohnten Befehle.
const MAC_KEYS = { F1: '⌘ K', F2: '⌘ S', F3: '⌘ O', F4: '⌘ W', F5: '⌘ R', F11: '⌃ ⌘ F', 'Strg + Tab': '⌃ ⇥' };
export const keyName = (k) => (isMac && MAC_KEYS[k]) || k;
