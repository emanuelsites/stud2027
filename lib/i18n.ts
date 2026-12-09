import dictionaries from './content/translations.json';

export type Locale = 'pt' | 'en' | 'es' | 'fr';
const languageNames: Record<Locale, string> = {pt: 'Português', en: 'English', es: 'Español', fr: 'Français'};
const dictionariesByLocale = dictionaries as Record<Exclude<Locale, 'pt'>, Record<string, string>>;

const decodeEntities = (value: string) => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|rsquo|lsquo|rdquo|ldquo|ndash|mdash|hellip);/gi, (match, entity: string) => {
  if (entity[0] === '#') {
    const hex = entity[1]?.toLowerCase() === 'x';
    const n = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return Number.isFinite(n) ? String.fromCodePoint(n) : match;
  }
  return ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…'} as Record<string, string>)[entity.toLowerCase()] ?? match;
});

const escapeHTML = (value: string) => value.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));
const escapeAttribute = (value: string) => escapeHTML(value);

function translatedText(value: string, dictionary: Record<string, string>) {
  const decoded = decodeEntities(value);
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(decoded);
  if (!match) return value;
  const [, leading, text, trailing] = match;
  const key = text.replace(/\s+/g, ' ').trim();
  let translated: string | undefined = dictionary[key];
  if (translated === undefined) {
    translated = key;
    for (const source of Object.keys(dictionary).filter(item => item.length >= 4 && item !== dictionary[item]).sort((a, b) => b.length - a.length)) {
      if (translated.includes(source)) translated = translated.split(source).join(dictionary[source]);
    }
    if (translated === key) translated = undefined;
  }
  return translated === undefined ? value : leading + escapeHTML(translated) + trailing;
}

function localizedHref(value: string, locale: Exclude<Locale, 'pt'>) {
  if (!value.startsWith('/') || value.startsWith('//')) return value;
  const match = /^([^?#]*)([?#][\s\S]*)?$/.exec(value)!;
  const path = match[1];
  if (path === `/${locale}` || path.startsWith(`/${locale}/`)) return value;
  if (/^\/(?:assets|media|api|admin|_next|favicon|i18n)(?:\/|$)/i.test(path) || /\.[a-z\d]{1,8}$/i.test(path)) return value;
  return `/${locale}${path === '/' ? '/' : path}${match[2] || ''}`;
}

function translateTag(tag: string, dictionary: Record<string, string>, locale: Exclude<Locale, 'pt'>) {
  if (/^<html\b/i.test(tag)) tag = tag.replace(/\blang=(['"])[^'"]*\1/i, 'lang="' + locale + '"');
  const languageAnchor = /^<a\b/i.test(tag) ? /\blang=(['"])(pt-BR|en|es|fr)\1/i.exec(tag) : null;
  if (languageAnchor) {
    const linkLocale = languageAnchor[2] === 'pt-BR' ? 'pt' : languageAnchor[2];
    tag = tag.replace(/\saria-current=(['"])[^'"]*\1/gi, '');
    if (linkLocale === locale) tag = tag.replace(/>$/, ' aria-current="page">');
  }
  return tag.replace(/\b(aria-label|aria-description|title|placeholder|alt|content|href)=(['"])([\s\S]*?)\2/gi, (whole, attr: string, quote: string, raw: string) => {
    const decoded = decodeEntities(raw);
    let value = decoded;
    if (attr.toLowerCase() === 'href') value = languageAnchor?.[2] === 'pt-BR' ? decoded : localizedHref(decoded, locale);
    else value = dictionariesByLocale[locale][decoded.replace(/\s+/g, ' ').trim()] ?? decoded;
    return `${attr}=${quote}${escapeAttribute(value)}${quote}`;
  });
}

/** Applies reviewed, pre-generated text translations to visible HTML only. No external translator is called. */
export function translateHTML(html: string, locale: Locale) {
  if (locale === 'pt') return html;
  const dictionary = dictionariesByLocale[locale] || {};
  const tokens = /<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi;
  let result = '';
  let last = 0;
  for (const match of html.matchAll(tokens)) {
    const index = match.index!;
    result += translatedText(html.slice(last, index), dictionary);
    const token = match[0];
    result += /^<(?:script|style)\b|^<!--/i.test(token) ? token : translateTag(token, dictionary, locale);
    last = index + token.length;
  }
  result += translatedText(html.slice(last), dictionary);
  result = result.replace(/<html\b([^>]*)>/i, (whole, attrs: string) => `<html${attrs.replace(/\blang=(['"])[^'"]*\1/i, `lang="${locale}"`)}>`);
  result = result.replace(/<body\b/i, `<body data-site-locale="${locale}">`);
  if (/<\/body>/i.test(result)) result = result.replace(/<\/body>/i, `<script>window.STUD_LOCALE=${JSON.stringify(locale)};</script></body>`);
  return result;
}

export function languageLabel(locale: Locale) { return languageNames[locale]; }
