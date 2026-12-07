/**
 * Opt-in image search on Wikimedia Commons, run in the main process so the
 * page itself never gets network access (its CSP stays connect-src 'self').
 * Only commons.wikimedia.org and upload.wikimedia.org are ever contacted.
 * No personal data is sent: just the search words and a generic User-Agent.
 */
import {
  searchUrl, parseCommonsResponse, isAllowedUrl, IMAGE_MIMES, MAX_IMAGE_BYTES,
} from '../../shared/webImages.js';

const USER_AGENT = 'AdaptiveStudyTwin/0.2 (offline study app; educational image search)';
const TIMEOUT_MS = 15_000;

async function fetchChecked(fetchImpl, url, { accept }) {
  if (!isAllowedUrl(url)) throw new Error('Blocked address');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: accept }, signal: controller.signal, redirect: 'follow' });
    if (res.url && !isAllowedUrl(res.url)) throw new Error('Redirected to a blocked address');
    if (!res.ok) throw new Error(`Wikimedia answered ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function readLimited(res, max) {
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > max) throw new Error('picture too large');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > max) throw new Error('picture too large');
  return buf;
}

/** Search + download thumbnails. Returns results with their reference and base64 data. */
export async function searchImages(query, { limit = 4, fetchImpl = fetch } = {}) {
  let json;
  try {
    const res = await fetchChecked(fetchImpl, searchUrl(query, { limit }), { accept: 'application/json' });
    json = await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Wikimedia Commons did not answer in time.');
    if (/fetch failed|ENOTFOUND|ERR_INTERNET|ERR_NAME|ECONN|network/i.test(String(e.message))) {
      throw new Error('No internet connection. Real images need internet; drawn pictures and graphs work offline.');
    }
    throw e;
  }
  const found = parseCommonsResponse(json, { limit: limit + 2 });
  const results = [];
  for (const img of found) {
    if (results.length >= limit) break;
    try {
      const res = await fetchChecked(fetchImpl, img.thumbUrl, { accept: IMAGE_MIMES.join(',') });
      const mime = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!IMAGE_MIMES.includes(mime)) continue;
      const buf = await readLimited(res, MAX_IMAGE_BYTES);
      const { thumbUrl, attributionRequired, ...ref } = img;
      results.push({ ...ref, attributionRequired, mime, data: buf.toString('base64') });
    } catch {
      // skip this picture, try the next one
    }
  }
  return results;
}
