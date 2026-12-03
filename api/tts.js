// GET /api/tts?t=<text>&v=<voice>&r=<rate %>  → audio/mpeg
// Engine 1: Microsoft's free neural voices (msedge-tts). Engine 2 (automatic fallback): Google Translate's voice.
// Both are unofficial services; if one is refused (this happens from cloud IPs now and then) the other answers,
// and the reply header X-TTS-Engine says which one was used.
// GET /api/tts?diag=1 → JSON that shows whether each engine works from this deployment (open it in the browser).
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const VOICES = new Set([
  'bn-BD-NabanitaNeural', 'bn-BD-PradeepNeural', 'bn-IN-TanishaaNeural', 'bn-IN-BashkarNeural',
  'en-US-AriaNeural', 'en-US-GuyNeural', 'en-IN-NeerjaNeural', 'en-IN-PrabhatNeural'
]);

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);

async function edge(text, voice, rate) {
  const synth = async () => {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const out = await tts.toStream(text, { rate: (rate >= 0 ? '+' : '') + rate + '%' });
    const stream = out.audioStream || out;
    const parts = []; for await (const c of stream) parts.push(c);
    const b = Buffer.concat(parts);
    if (!b.length) throw new Error('empty audio');
    return b;
  };
  try { return await withTimeout(synth(), 12000, 'Microsoft voice'); }
  catch (e) { return await withTimeout(synth(), 12000, 'Microsoft voice'); }   // one retry: the free service drops a request now and then
}

/** Google Translate voice: ≤ 200 characters per request, so long sentences are cut at word boundaries and the MP3 pieces joined */
function pieces(text, max = 180) {
  const out = []; let s = text;
  while (s.length > max) {
    let k = Math.max(s.lastIndexOf('। ', max), s.lastIndexOf(', ', max), s.lastIndexOf('; ', max), s.lastIndexOf(' ', max));
    if (k < 40) k = max;
    out.push(s.slice(0, k + 1).trim()); s = s.slice(k + 1).trim();
  }
  if (s) out.push(s);
  return out.filter(Boolean);
}
async function google(text, voice) {
  const tl = voice.slice(0, 2);                                               // bn-… → bn, en-… → en
  const bufs = [];
  for (const q of pieces(text)) {
    const r = await withTimeout(fetch(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Referer': 'https://translate.google.com/' }
    }), 10000, 'Google voice');
    if (!r.ok) throw new Error('Google voice answered ' + r.status);
    bufs.push(Buffer.from(await r.arrayBuffer()));
  }
  const b = Buffer.concat(bufs);
  if (!b.length) throw new Error('empty audio');
  return b;
}

const msg = e => String((e && e.message) || e).slice(0, 200);

module.exports = async (req, res) => {
  try {
    const need = process.env.ACCESS_KEY;
    if (need && req.headers['x-access-key'] !== need) return res.status(401).json({ error: 'Access key required' });

    if (req.query.diag) {                                                       // open /api/tts?diag=1 to see what works on your deployment
      const sample = 'আমি বাংলায় গান গাই', r = { node: process.version, edge: 'ok', google: 'ok' };
      try { r.edgeBytes = (await edge(sample, 'bn-BD-NabanitaNeural', 0)).length; } catch (e) { r.edge = msg(e); }
      try { r.googleBytes = (await google(sample, 'bn-BD-NabanitaNeural')).length; } catch (e) { r.google = msg(e); }
      return res.status(200).setHeader('Cache-Control', 'no-store').json(r);
    }

    // the text goes into an SSML document: drop invisible characters and the characters that would break the markup
    let text = String(req.query.t || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F​‌﻿­⁠]/g, '').replace(/\s+/g, ' ').trim().slice(0, 700);
    const bn = (text.match(/[ঀ-৿]/g) || []).length > 2;
    text = text.replace(/&/g, bn ? ' এবং ' : ' and ').replace(/[<>"]/g, ' ').replace(/\s{2,}/g, ' ').trim();
    const voice = String(req.query.v || '');
    const rate = Math.max(-50, Math.min(100, Math.round(+req.query.r || 0)));
    if (!text || !/[\p{L}\p{N}]/u.test(text) || !VOICES.has(voice)) return res.status(400).json({ error: 'Bad request' });

    let buf, engine = 'edge', why = '';
    try { buf = await edge(text, voice, rate); }
    catch (e1) {
      why = msg(e1); console.error('tts edge failed:', why);
      try { buf = await google(text, voice); engine = 'google'; }
      catch (e2) { console.error('tts google failed:', msg(e2)); return res.status(502).json({ error: 'Natural voice is unavailable right now', detail: `Microsoft: ${why} · Google: ${msg(e2)}` }); }
    }

    res.status(200).setHeader('Content-Type', 'audio/mpeg').setHeader('X-TTS-Engine', engine);
    // identical sentences are cached by the browser and Vercel's CDN, so repeats cost nothing
    res.setHeader('Cache-Control', need ? 'private, max-age=86400' : 'public, max-age=86400, s-maxage=2592000, immutable');
    res.send(buf);
  } catch (e) {
    console.error('tts', msg(e));
    res.status(502).json({ error: 'Natural voice is unavailable right now', detail: msg(e) });
  }
};
