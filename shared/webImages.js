/**
 * Real pictures from Wikimedia Commons (opt-in, needs internet), always with a
 * correct reference: title, author, licence (with link) and the source page.
 * Pure helpers here; the desktop main process does the actual requests.
 */

export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
export const ALLOWED_IMAGE_HOSTS = ['commons.wikimedia.org', 'upload.wikimedia.org'];
export const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
export const MAX_IMAGE_BYTES = 1_400_000;

export function searchUrl(query, { limit = 6, width = 800 } = {}) {
  const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!q) throw new Error('Type what to search for');
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'search',
    gsrsearch: `${q} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: String(Math.min(Math.max(limit, 1), 12) * 2),
    prop: 'imageinfo',
    iiprop: 'url|extmetadata|mime|size',
    iiurlwidth: String(width),
    iiextmetadatafilter: 'ObjectName|Artist|Credit|LicenseShortName|LicenseUrl|AttributionRequired|UsageTerms',
    origin: '*',
  });
  return `${COMMONS_API}?${params}`;
}

/** Plain text from Wikimedia's HTML metadata fields ("<a href=…>Name</a>" -> "Name"). */
export function stripHtml(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAllowedUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ALLOWED_IMAGE_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

const meta = (ext, key) => stripHtml(ext?.[key]?.value);

/**
 * Turns a Commons API response into results with references. Skips files
 * without a licence or a usable thumbnail, so nothing is shown unattributed.
 */
export function parseCommonsResponse(json, { limit = 6 } = {}) {
  const pages = Array.isArray(json?.query?.pages) ? json.query.pages : Object.values(json?.query?.pages || {});
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const out = [];
  for (const page of pages) {
    const info = page?.imageinfo?.[0];
    if (!info) continue;
    const ext = info.extmetadata || {};
    const license = meta(ext, 'LicenseShortName') || meta(ext, 'UsageTerms');
    const thumbUrl = info.thumburl || info.url;
    const sourceUrl = info.descriptionurl || (page.title ? `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}` : '');
    if (!license || !thumbUrl || !isAllowedUrl(thumbUrl) || !isAllowedUrl(sourceUrl)) continue;
    const mime = info.thumbmime || info.mime;
    const thumbMime = /\.png$/i.test(thumbUrl) ? 'image/png' : /\.gif$/i.test(thumbUrl) ? 'image/gif' : /\.webp$/i.test(thumbUrl) ? 'image/webp' : 'image/jpeg';
    if (mime && !IMAGE_MIMES.includes(mime) && !IMAGE_MIMES.includes(thumbMime)) continue;
    const licenseUrl = String(ext.LicenseUrl?.value || '').trim();
    const author = meta(ext, 'Artist') || meta(ext, 'Credit');
    out.push({
      provider: 'Wikimedia Commons',
      title: meta(ext, 'ObjectName') || String(page.title || '').replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, ''),
      author: author ? author.slice(0, 300) : null,
      license: license.slice(0, 120),
      licenseUrl: /^https?:\/\//i.test(licenseUrl) ? licenseUrl.replace(/^http:/i, 'https:') : null,
      attributionRequired: ext.AttributionRequired?.value !== 'false',
      sourceUrl,
      thumbUrl,
      width: info.thumbwidth || info.width || null,
      height: info.thumbheight || info.height || null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** One-line reference, e.g. "Plant cell" by Jane Doe, CC BY-SA 4.0, via Wikimedia Commons. */
export function attributionText(img) {
  const parts = [`"${img.title}"`];
  parts[0] += img.author ? ` by ${img.author}` : ' (author not stated on the source page)';
  if (img.license) parts.push(img.license);
  parts.push(`via ${img.provider || 'Wikimedia Commons'}`);
  return parts.join(', ');
}
