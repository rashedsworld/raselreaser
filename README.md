# Folio v2 — PDF book reader + Bangla audio + temporary cloud shelf

What's new
- **Cloud shelf (MongoDB Atlas via Vercel API)** — PDFs you open are copied to MongoDB temporarily, so you can re-open them
  (even on another device) without picking the file again. They are deleted automatically and can be deleted by hand.
- **Bangla read-aloud** — sentences split on "।", Bangla text automatically uses a Bangla voice, quick speed chip, sleep timer.
- **OCR** — scanned books work with Bengali OCR (default `eng+ben`); the recognised text feeds read-aloud, search and highlights.
- Refreshed landing page (open card, cloud shelf list, Bangla-friendly fonts, mobile layout).

## Deploy (5 minutes)
1. **MongoDB Atlas** → create a free M0 cluster → *Database Access*: add a user → *Network Access*: allow `0.0.0.0/0`
   (Vercel uses changing IPs) → *Connect → Drivers* and copy the connection string.
2. **Vercel** → your project → *Settings → Environment Variables*:

| Name | Required | Meaning |
|---|---|---|
| `MONGODB_URI` | yes | Atlas connection string |
| `FILE_TTL_HOURS` | no (24) | A file is deleted this long after it was last opened |
| `MAX_FILE_MB` | no (100) | Largest single PDF |
| `MAX_TOTAL_MB` | no (400) | Whole shelf limit — keeps you under the 512 MB free tier |
| `ACCESS_KEY` | no | If set, only people who enter this key (Settings → Cloud shelf) can use the shelf |
| `MONGODB_DB` | no (folio) | Database name |

3. Push this folder to the repo Vercel deploys (or run `vercel --prod`). Vercel installs `mongodb` from `package.json`.

## How the free tier is protected
- MongoDB **TTL indexes** delete expired files and their chunks automatically (checked about once a minute).
- A daily Vercel cron (`vercel.json`) also sweeps expired/unfinished uploads.
- Uploads are refused when the shelf would pass `MAX_TOTAL_MB`.
- Files are stored in 3 MB chunks (Vercel limits request bodies to 4.5 MB).

## Notes
- Each browser gets a random **library code** (Settings → Cloud shelf). Paste the same code on another device to share the shelf.
- Without `MONGODB_URI` (or when opened from `file://`) the shelf simply stays hidden and everything else works as before.
- The app still talks to Google Drive as before; the API key in `app.js` is visible to visitors, so restrict it in Google Cloud Console.

## Natural (human-like) voices — free
- `api/tts.js` produces speech with Microsoft's free neural voices (Bangla: Nabanita, Pradeep, Tanishaa, Bashkar; English: Aria, Guy) via the `msedge-tts` package. No account or API key.
- Settings → Read aloud → **Voice engine**: *Natural* (default) or *Device*. The next 2 sentences are fetched ahead, so playback has no gaps; the current word is highlighted.
- If the service can't be reached, the reader switches to the device voice by itself and retries after a minute.
- Identical sentences are cached by the browser and Vercel's CDN. It works without MongoDB. If `ACCESS_KEY` is set, the same key protects this endpoint.
- It is an unofficial service, so it can change without notice — the device-voice fallback is there for that reason.

## Bangla reader v2.1 — reads the extracted text in Bangla
Why Bangla PDFs used to be read as "dot, dash" in an English voice: many Bangla books use an old font encoding (Bijoy / SutonnyMJ).
Their text layer looks like `Avwg evsjv‡`‡ki gvbyl`, so it was treated as English. `bangla.js` now:
- **detects the real kind of text** on every page: Unicode Bangla, old Bijoy font, English, or unreadable;
- **converts Bijoy → Unicode** (letters, kars, reph, ya/ra/ba/ma-phala and the common conjuncts) and repairs vowel signs that came out in visual order;
- if a page has a glyph the converter does not know, or no real text at all, it **is never spoken as garbage**: the reader offers OCR (Bengali) for that page instead;
- picks the **Bangla voice per sentence**, and splits mixed sentences so English phrases use the English voice;
- cleans the text for speech (dashes, bullets, `&`, "|" → "।").

**Stored in MongoDB** (`api/text.js`, collection `texts`): the final text of every page (also OCR results) is saved per book and library code,
so the voice reads from stored text and a book OCR'd on one device is readable on another. The whole book is extracted in the background.
- Env vars (optional): `TEXT_TTL_HOURS` (default 168 — refreshed every time the book is opened), `MAX_TEXT_MB` (default 60).
- Deleting a book from the cloud shelf deletes its stored text. The daily cron removes expired text.

**Menu → "Reading text (Bangla)"** shows exactly what is spoken for the current page, lets you correct it (saved to MongoDB and used from then on),
re-read the page with OCR, or start listening. **Settings → Read aloud → Old Bangla fonts**: *Convert* (default) or *Use OCR*.

## Text (.txt) files — v2.2
Choose or drop a `.txt` file the same way as a PDF. `textdoc.js` lays the text out as book pages, so everything works on it:
page turning, **Bangla read-aloud with word / sentence highlighting**, search, bookmarks, notes, "Reading text" window, and the MongoDB text store.
- Encoding is detected: UTF-8 (with or without BOM), UTF-16, or old ANSI files (Windows-1252 — an old Bijoy `.txt` is converted to Unicode too).
- Blank lines are paragraph breaks and always end a sentence, so headings and lines without "।" are not run together.
- Text files can be kept on the cloud shelf like PDFs; limit 6 MB per text file. "Download original" gives back the .txt.

## Voice troubleshooting (v2.2.1)
`/api/tts` tries Microsoft's neural voice first and **automatically falls back to Google's Bangla voice** if Microsoft refuses the request
(cloud IPs are refused from time to time). Open **`https://YOUR-SITE/api/tts?diag=1`** in the browser to see which engine works on your deployment:
`"edge":"ok"` / `"google":"ok"`, or the exact error. If both fail, the page also shows the reason in the "Natural voice is unavailable" message.

## v3 — renamed to Bangla Reader, merged with Shruti, new UI
- **One app:** the old Shruti "paste text → audio" page is now the **Paste & listen** tab on the home screen. Pasted text opens as a book and starts reading at once
  (natural voice, word highlighting, speed, sleep timer, bookmarks). Draft text is kept in the browser. `Ctrl/⌘ + Enter` starts listening.
- **New home screen:** tabs (Open file · Paste & listen · From link), a new logo and favicon, emerald/sky colours, feature cards, better mobile layout, reduced-motion support.
- **Upgrade notes:** settings, bookmarks and notes from the old "folio:" browser storage are copied automatically on first load.
  The MongoDB database name still defaults to `folio` (set `MONGODB_DB` to change it) so existing shelves keep working.
