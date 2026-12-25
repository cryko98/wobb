'use strict';

// Country totals for the "Help Somebody" gifts. The upstream response also
// carries donor names, photos and cities; those are never read or logged.
const UPSTREAM = 'https://jellyjelly.com/api-proxy/donations/recent';

const amount = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function clean(data) {
  if (!data || !amount(data.given_cents) || !amount(data.people) || !Array.isArray(data.places)) {
    throw new Error('Unexpected response');
  }
  const places = data.places
    .filter((p) => p && typeof p.place === 'string' && p.place.trim() && amount(p.cents) && p.cents > 0 && amount(p.people))
    .map((p) => ({ place: p.place.trim().slice(0, 60), cents: p.cents, people: p.people }));
  if (!places.length) throw new Error('No places');
  return { given_cents: data.given_cents, people: data.people, places, at: new Date().toISOString() };
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Cache-Control', 'no-store');
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: 'Method not allowed' }));
  }
  try {
    const r = await fetch(UPSTREAM, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw new Error('Upstream status');
    const body = JSON.stringify(clean(await r.json()));
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=3600');
    res.statusCode = 200;
    res.end(body);
  } catch (_) {
    res.setHeader('Cache-Control', 'no-store');
    res.statusCode = 502;
    res.end(JSON.stringify({ error: 'Gift totals are unavailable right now' }));
  }
};
