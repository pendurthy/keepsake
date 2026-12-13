# Keepsake — Wishes and Moments for a Sweet 16, collected through one link

**No database.** Every account is a folder of plain files; photos and videos live next to the memory they belong to.

```
data/
  secret.txt                      ← signs login cookies (auto-created)
  users/<accountId>/
    account.json                  ← email, password hash, book name
    memories/<memoryId>/
      memory.json                 ← who wrote it, the text, list of attachments
      1.jpg  2.mp4  …             ← that memory's photos & videos
```

## How it works
1. Create a book (email + password). You land on your dashboard.
2. **Share** the link (`/b/<accountId>`) with friends — Copy, Share…, WhatsApp or Email buttons.
3. Friends open it (no account) and add text + photos/videos (32 MB each). They can't read the book.
4. Everything appears on your dashboard. Remove anything you don't want.
5. **Export** → *PDF* (8×10 in, one memory per page, photos B&W) or *HTML + files (.zip)* (a web page with a `media/` folder, videos included).

## Run it
```
npm install
npm start        # http://localhost:3000
```

## Deploy (needs a host with a persistent disk — not Vercel/Netlify)
Because data is stored as files, the host must keep its disk between restarts.

* **Render**: New → Web Service → connect repo. Build `npm install`, start `npm start`. Add a **Disk** mounted at `/data`
  and set env `DATA_DIR=/data` (disks need a paid instance).
* **Railway**: deploy the repo, add a **Volume** mounted at `/data`, set `DATA_DIR=/data`.
* **Fly.io / any VPS / Docker**: `docker build -t keepsake .` then
  `docker run -d -p 3000:3000 -v keepsake-data:/data keepsake`. Put Caddy or nginx in front for HTTPS.

**Backups:** copy the `data/` folder. To move hosts, copy it to the new disk.
Use HTTPS in production (login cookies are marked Secure automatically when the request is HTTPS).

## Notes
* Optional env: `PORT`, `DATA_DIR`, `SESSION_SECRET` (otherwise `data/secret.txt` is used).
* Basic rate limits are built in (signup, login, memories per IP). Add a CAPTCHA if the link goes very public.
* The PDF uses a built-in font (Latin characters). Videos can't be inside a PDF; use the HTML export for those.
* Export uses jsPDF and JSZip from the cdnjs CDN, so the browser needs internet for exports.

## Looks
The owner picks a look when creating the book (and can change it later on the dashboard). Each look is a full page background
inspired by a Sweet 16 invitation style: **Pink stripes** (arched card with a bow), **Blush botanical**, **Watercolor poppies**,
**Cherry blossom** and **Gold confetti**. Friends see the same look on the page where they add a wish or moment, and the PDF and
HTML exports use it too. Artwork lives in `public/themes/` (SVG files) and the styling in the `<style id="themes">` block of
`public/index.html`.

## Sweet 16
The cover shows a big **16** and the wording says "Sweet 16". To use it for another age or occasion, change `const AGE='16'` near the top of the script in `public/index.html`.
