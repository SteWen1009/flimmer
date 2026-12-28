// Verbindung zum Windows-Programm. Ohne Programm (Test im Browser) landen
// Nachrichten in window.__sent, und window.__recv() spielt den Absender.

const wv = window.chrome && window.chrome.webview;
const listeners = [];

export function send(msg) {
  if (wv) wv.postMessage(msg);
  else (window.__sent = window.__sent || []).push(msg);
}

export function onMessage(fn) { listeners.push(fn); }

function deliver(msg) { for (const fn of listeners) fn(msg); }

if (wv) wv.addEventListener('message', (e) => deliver(e.data));
else window.__recv = deliver;
