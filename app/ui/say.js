// All texts of Flimmer in five languages. One file per language in lang/, also read by the
// Windows and Mac programs. To add a language: new file there, one more line here.

import de from './lang/de.js';
import en from './lang/en.js';
import fr from './lang/fr.js';
import es from './lang/es.js';
import ru from './lang/ru.js';

export const LANGUAGES = { en, de, fr, es, ru };
const CLOCK = { en: 'en-GB', de: 'de-AT', fr: 'fr-FR', es: 'es-ES', ru: 'ru-RU' };

let lang = 'en';
let system = [];

const base = (tag) => String(tag || '').toLowerCase().split(/[-_]/)[0];

/** The first language of the system that Flimmer speaks, otherwise English. */
export const systemLang = () => (system.length ? system : navigator.languages).map(base).find((l) => LANGUAGES[l]) || 'en';

/** choice: 'auto' or a language, languages: what the system prefers, best first. */
export function setLang(choice, languages) {
  if (Array.isArray(languages)) system = languages;
  lang = LANGUAGES[choice] ? choice : systemLang();
  document.documentElement.lang = lang;
  for (const n of document.querySelectorAll('[data-say]')) n.textContent = say(n.dataset.say);
  for (const n of document.querySelectorAll('[data-label]')) n.setAttribute('aria-label', say(n.dataset.label));
  return lang;
}

export function say(key, values = {}) {
  const text = LANGUAGES[lang][key] ?? en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, k) => (k in values ? values[k] : all));
}

export const currentLang = () => lang;

/** Time of day the way people write it: their own region if it speaks the language. */
export function clock(date) {
  const own = (system.length ? system : [...navigator.languages]).find((l) => base(l) === lang && /[-_]/.test(l));
  let tag = CLOCK[lang];
  try { if (own) tag = Intl.getCanonicalLocales(own.replace('_', '-'))[0]; } catch { /* odd tag, keep the default */ }
  return new Intl.DateTimeFormat(tag, { timeStyle: 'short' }).format(date);
}
