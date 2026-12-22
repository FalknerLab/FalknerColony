// Client for the hosted reader function (reader/main.py).
//
//   const reader = makeReader({ url, getToken });
//   await reader.read('add', file)     -> { cards: [ … ] }       one object per cage card in the photo
//   await reader.read('remove', file)  -> { cage_ids: [ … ] }    the cage IDs printed on the cards
//
// The user's Google access token goes along so the function can check who's asking.
// Errors are thrown as Error with a `code`: not_signed_in | not_allowed | over_limit |
// unreadable | bad_photo | unavailable.
import { prepareImage } from './image.js';

export const KINDS = ['add', 'remove'];

export function makeReader({ url, getToken, prepare = prepareImage, fetchFn = (...a) => fetch(...a) }) {
  return {
    configured: !!url,
    async read(kind, file) {
      if (!KINDS.includes(kind)) throw new Error(`unknown kind ${kind}`);
      if (!url) throw Object.assign(new Error('Photo reading isn\'t set up yet (no reader address in config.js).'), { code: 'unavailable' });
      let img;
      try { img = await prepare(file); } catch (e) { throw Object.assign(new Error(`${file.name}: ${e.message}`), { code: 'bad_photo' }); }
      let res;
      try {
        res = await fetchFn(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
          body: JSON.stringify({ kind, image: img.data, media_type: img.mediaType }),
        });
      } catch {
        throw Object.assign(new Error('Couldn\'t reach the photo reader. Check the connection and try again.'), { code: 'unavailable' });
      }
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body;
      const msg = body.error || res.statusText;
      const code = { 401: 'not_signed_in', 403: 'not_allowed', 429: 'over_limit', 422: 'unreadable', 413: 'bad_photo', 400: 'bad_photo' }[res.status] || 'unavailable';
      throw Object.assign(new Error(msg), { code, status: res.status });
    },
  };
}
