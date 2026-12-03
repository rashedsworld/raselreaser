// GET /api/tts?t=<text>&v=<voice>&r=<rate %>  → audio/mpeg
// Free neural voices (the same ones Microsoft Edge's "Read aloud" uses) through the msedge-tts package.
// Unofficial service: if it is ever unavailable, the reader falls back to the device voice automatically.
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const VOICES = new Set([
  'bn-BD-NabanitaNeural', 'bn-BD-PradeepNeural', 'bn-IN-TanishaaNeural', 'bn-IN-BashkarNeural',
  'en-US-AriaNeural', 'en-US-GuyNeural', 'en-IN-NeerjaNeural', 'en-IN-PrabhatNeural'
]);

module.exports = async (req, res) => {
  try {
    const need = process.env.ACCESS_KEY;
    if (need && req.headers['x-access-key'] !== need) return res.status(401).json({ error: 'Access key required' });
    // the text goes into an SSML document: drop invisible characters and the characters that would break the markup
    let text = String(req.query.t || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u200B\u200C\uFEFF\u00AD\u2060]/g, '').replace(/\s+/g, ' ').trim().slice(0, 700);
    const bn = (text.match(/[\u0980-\u09FF]/g) || []).length > 2;
    text = text.replace(/&/g, bn ? ' এবং ' : ' and ').replace(/[<>"]/g, ' ').replace(/\s{2,}/g, ' ').trim();
    const voice = String(req.query.v || '');
    const rate = Math.max(-50, Math.min(100, Math.round(+req.query.r || 0)));
    if (!text || !/[\p{L}\p{N}]/u.test(text) || !VOICES.has(voice)) return res.status(400).json({ error: 'Bad request' });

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
    let buf;
    try { buf = await synth(); } catch (e) { buf = await synth(); }     // the free service drops a request now and then → one retry

    res.status(200).setHeader('Content-Type', 'audio/mpeg');
    // identical sentences are cached by the browser and Vercel's CDN, so repeats cost nothing
    res.setHeader('Cache-Control', need ? 'private, max-age=86400' : 'public, max-age=86400, s-maxage=2592000, immutable');
    res.send(buf);
  } catch (e) {
    console.error('tts', e && e.message);
    res.status(502).json({ error: 'Natural voice is unavailable right now' });
  }
};
