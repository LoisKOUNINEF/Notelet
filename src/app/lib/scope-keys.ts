// Query parameters that only track where a visit came from.
// Two links to the same page that differ by these alone should share their notes.
const TRACKING_PARAMS = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_eid|igshid)$/i;

// A site's home page in one of its languages (`/en`, `/fr-CA`) is its home page. Only the codes
// below count. Codes that are also everyday paths (`/my`, `/hr`, `/id`, `/it`...) only count with
// a region (`/it-IT`).
const LANGUAGE_CODES = new Set((
  'ar bg bn cs da de el en es et fa fi fr he hi hu ja ka kk ko lt lv nb nl pl pt ro ru sk sl sr ' +
  'sv th tr uk ur uz vi zh'
).split(' '));
const REGION_ONLY_CODES = new Set('am an as ca co ga gl hr id ie is it la ml ms my no or pa sa so sq to'.split(' '));
const LOCALE_SEGMENT = /^\/([a-z]{2})([-_][a-z0-9]{2,4})?$/i;

/**
 * Notes keys for a URL: the page key is the URL without its hash and tracking parameters.
 * The site key is its host without `www.`. Only http(s) pages can have notes.
 */
export function getScopeKeys(url: string | null | undefined): IScopeKeys | null {
  const parsed = url ? urlOf(url) : null;
  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) return null;

  const site = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const pathname = pagePath(parsed.pathname);
  const query = cleanQuery(parsed.searchParams);
  const host = `${site}${parsed.port ? `:${parsed.port}` : ''}`;

  return {
    page: `${parsed.protocol}//${host}${pathname}${query}`,
    site,
    // The page key without its protocol, the home page's `/` shown.
    pageLabel: readable(`${host}${pathname || '/'}${query}`),
    siteLabel: site,
  };
}

// A page's query string ("?a=1&b=2"): without the tracking parameters, the others sorted; '' for none.
function cleanQuery(params: URLSearchParams): string {
  const kept = new URLSearchParams([...params].filter(([param]) => !TRACKING_PARAMS.test(param)));
  kept.sort();
  const search = kept.toString();
  return search ? `?${search}` : '';
}

// A page's path as its key holds it: no trailing "/" (`/docs/` and `/docs` are the same page), and
// '' for the home page, in one of its languages too (see isLocaleRoot).
function pagePath(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : '';
  return isLocaleRoot(path) ? '' : path;
}

// `/en`, `/pt-BR`, `/zh_Hans`, `/it-IT`... but not deeper paths: `/en/docs` stays its own page.
function isLocaleRoot(pathname: string): boolean {
  const [, code, region] = LOCALE_SEGMENT.exec(pathname) ?? [];
  if (!code) return false;
  const language = code.toLowerCase();
  return LANGUAGE_CODES.has(language) || (!!region && REGION_ONLY_CODES.has(language));
}

// How a stored page key is shown: its path and query (`/` for the home page).
export function pageLabelOf(pageKey: string): string {
  try {
    const { pathname, search } = new URL(pageKey);
    const label = `${pathname === '/' ? '' : pathname}${search}`;
    return readable(label) || '/';
  } catch {
    return pageKey;
  }
}

// Invisible and direction-changing characters: decoded, they could make a label look like another.
const HIDDEN_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;

// A label as people read it, `/café` rather than `/caf%C3%A9` (labels only: keys stay encoded).
// Characters with a meaning in URLs (`%2F`, `%3F`...) stay encoded.
function readable(label: string): string {
  try {
    const decoded = decodeURI(label);
    return HIDDEN_CHARACTERS.test(decoded) ? label : decoded;
  } catch {
    return label;
  }
}

export function storageKey(kind: ScopeContentKind, scope: NoteScope, key: string): string {
  return `${kind}:${scope}:${key}`;
}

// A storage item's parts, as storageKey() joins them.
export interface IStorageKey {
  kind: ScopeContentKind;
  scope: NoteScope;
  // The page's URL (which may hold ":") or the site's host; '' when the item names none.
  key: string;
}

// What storageKey() joined, or null for an item that isn't a list of notes or to-dos.
export function parseStorageKey(storageItem: string): IStorageKey | null {
  const kind = kindOf(storageItem);
  if (!kind) return null;
  const rest = storageItem.slice(kind.length + 1);
  const colon = rest.indexOf(':');
  const scope = rest.slice(0, colon);
  if (colon < 0 || (scope !== 'page' && scope !== 'site')) return null;
  return { kind, scope, key: rest.slice(colon + 1) };
}

// Every item holding notes or to-dos (unlike settings).
export function isScopeContentKey(key: string): boolean {
  return kindOf(key) !== null;
}

// A page key's host (already without `www.`), or null for a malformed key.
export function hostOf(pageKey: string): string | null {
  return urlOf(pageKey)?.hostname ?? null;
}

// A page key's host with its port ("localhost:8080"), as shown; '' for a malformed key.
export function hostLabelOf(pageKey: string): string {
  return urlOf(pageKey)?.host ?? '';
}

// The site an item belongs to: a site's own key, or its page's host (null for a malformed key).
export function siteOfItem(scope: NoteScope, key: string): string | null {
  return scope === 'site' ? key : hostOf(key);
}

function urlOf(key: string): URL | null {
  try {
    return new URL(key);
  } catch {
    return null;
  }
}

// A site key is a host without "www." or port: its home page, over https (sites redirect from there).
export function homeOf(site: string): string {
  return `https://${site}/`;
}

// The site a storage item belongs to.
export function siteOf(storageItem: string): string | null {
  const parsed = parseStorageKey(storageItem);
  return parsed && siteOfItem(parsed.scope, parsed.key);
}

export function isSitePageKey(storageItem: string, site: string): boolean {
  const parsed = parseStorageKey(storageItem);
  return parsed?.scope === 'page' && hostOf(parsed.key) === site;
}

// Which kind a storage item holds (`notes:…` or `todos:…`).
export function kindOf(key: string): ScopeContentKind | null {
  if (key.startsWith('notes:')) return 'notes';
  return key.startsWith('todos:') ? 'todos' : null;
}
