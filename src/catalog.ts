import { load, type CheerioAPI } from 'cheerio';

const source = new URL('https://www.gsmarena.com/');
const htmlCache = new Map<string, { html: string; expires: number }>();
const pending = new Map<string, Promise<string>>();
const cacheLifetime = 10 * 60 * 1000;
const maxCachedPages = 128;

export class UpstreamError extends Error {}

async function fetchPage(url: URL) {
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return '';
    if (!response.ok) throw new UpstreamError(`GSMArena returned HTTP ${response.status}.`);
    const html = await response.text();
    if (/<title>\s*GSMArena Turnstile check/i.test(html)) {
      throw new UpstreamError('GSMArena did not make this page available to the API.');
    }
    return html;
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    throw new UpstreamError('Could not reach GSMArena.', { cause: error });
  }
}

async function page(url: URL) {
  const key = url.href;
  const cached = htmlCache.get(key);
  if (cached && cached.expires > Date.now()) return load(cached.html);
  let request = pending.get(key);
  if (!request) {
    request = fetchPage(url).then((html) => {
      if (htmlCache.size >= maxCachedPages) {
        const first = htmlCache.keys().next();
        if (!first.done) htmlCache.delete(first.value);
      }
      htmlCache.set(key, { html, expires: Date.now() + cacheLifetime });
      return html;
    }).finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return load(await request);
}

function localUrl(href: string | undefined, base = source) {
  if (!href) return null;
  try {
    const url = new URL(href, base);
    return url.origin === source.origin && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export async function brands() {
  const $ = await page(new URL('makers.php3', source));
  const data = $('.st-text table td a[href]').toArray().flatMap((link) => {
    const anchor = $(link);
    const href = anchor.attr('href');
    const title = anchor.clone().children('span').remove().end().text().trim();
    if (!href || !title || !localUrl(href)) return [];
    return [{ title, href, count: anchor.find('span').first().text().trim().split(/\s+/)[0] }];
  });
  if (!data.length) throw new UpstreamError('GSMArena returned no manufacturer catalog.');
  return data;
}

export const validSlug = (slug: string) => /^[a-z0-9_+-]+-\d+$/i.test(slug);
const encodeSlug = (slug: string) => slug.replaceAll('&', '_and_').replaceAll('+', '_plus_');

function models($: CheerioAPI) {
  return $('.makers li a[href]').toArray().flatMap((link) => {
    const anchor = $(link);
    const url = localUrl(anchor.attr('href'));
    if (!url?.pathname.endsWith('.php')) return [];
    const slug = encodeSlug(url.pathname.slice(1, -4).replace(/%26/gi, '&').replace(/%2b/gi, '+'));
    if (!validSlug(slug)) return [];
    const label = anchor.find('span').first().clone();
    label.find('br').replaceWith(' ');
    return [{ title: label.text().trim() || slug, slug }];
  });
}

async function brandModels(brandUrl: URL) {
  const $ = await page(brandUrl);
  const data = models($);
  if (!data.length) throw new UpstreamError('GSMArena returned no models for that manufacturer.');
  const pages = new Set($('.nav-pages a[href]').toArray().flatMap((link) => {
    const url = localUrl($(link).attr('href'), brandUrl);
    return url && url.href !== brandUrl.href ? [url.href] : [];
  }));
  // Match the PHP API: read the pagination links exposed by the first brand page.
  const deadline = Date.now() + 38_000;
  for (const href of pages) {
    if (Date.now() >= deadline) break;
    try {
      data.push(...models(await page(new URL(href))));
    } catch (error) {
      if (!(error instanceof UpstreamError)) throw error;
      console.warn(error.message);
    }
  }
  return [...new Map(data.map((model) => [model.slug, model])).values()];
}

export async function search(query: string) {
  const match = query.toLowerCase();
  const manufacturers = await brands();
  const exact = localUrl(manufacturers.find(({ title }) => title.toLowerCase() === match)?.href);
  if (exact) return brandModels(exact);

  const namedBrand = manufacturers
    .filter(({ title }) => match.startsWith(`${title.toLowerCase()} `))
    .sort((left, right) => right.title.length - left.title.length)[0];
  const brandUrl = localUrl(namedBrand?.href);
  if (brandUrl && namedBrand) {
    const terms = match.slice(namedBrand.title.length).trim().split(/\s+/);
    return (await brandModels(brandUrl)).filter(({ title }) => {
      const label = title.toLowerCase();
      return terms.every((term) => label.includes(term));
    });
  }

  const url = new URL('results.php3', source);
  url.search = new URLSearchParams({ sQuickSearch: 'yes', sName: query }).toString();
  return models(await page(url));
}

export async function detail(slug: string) {
  const path = slug.replaceAll('_and_', '&').replaceAll('_plus_', '+');
  const $ = await page(new URL(`${path}.php`, source));
  if (!$('html').length || !$('body').text().trim() || /404 Not Found/i.test($('title').text())) {
    return null;
  }
  const title = $('.specs-phone-name-title').first().text().trim();
  const data: Record<string, Record<string, string>> = Object.create(null);
  $('#specs-list table').each((_, table) => {
    const name = $(table).find('th').first().text().trim().toLowerCase();
    if (!name) return;
    const group = data[name] ??= Object.create(null);
    $(table).find('tr').each((_, row) => {
      const cells = $(row).children('td');
      if (cells.length < 2) return;
      const key = cells.first().text().trim().toLowerCase().replace(/[.,&]/g, '').replace(/[ -]/g, '_') || 'empty';
      const cell = cells.eq(1).clone();
      cell.find('br').replaceWith('\n');
      const value = cell.text().trim();
      if (!value) return;
      group[key] = group[key] ? `${group[key]}\n${value}` : value;
    });
    if (!Object.keys(group).length) delete data[name];
  });
  if (!title || !Object.keys(data).length) {
    throw new UpstreamError('GSMArena returned an unrecognized specification page.');
  }
  const src = $('.specs-photo-main img').first().attr('src');
  const image = src ? new URL(src, source) : null;
  return { title, img: image?.protocol === 'https:' ? image.href : '', data };
}
