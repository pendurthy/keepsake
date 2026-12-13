// Keepsake — no database. Every account is a folder:
//   data/users/<id>/account.json
//   data/users/<id>/memories/<memoryId>/memory.json   (+ the photos/videos for that memory)
const express = require("express"), multer = require("multer"), crypto = require("crypto"), fs = require("fs"), path = require("path");

const PORT = process.env.PORT || 3000;
const DATA = path.resolve(process.env.DATA_DIR || "./data");
const USERS = path.join(DATA, "users");
fs.mkdirSync(USERS, { recursive: true });

const secretFile = path.join(DATA, "secret.txt");
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
const SECRET = process.env.SESSION_SECRET || fs.readFileSync(secretFile, "utf8").trim();

const THEMES = ["script", "stripes", "botanical", "poppy", "blossom", "confetti"];
const LEGACY = { pink: "stripes", floral: "poppy", gold: "confetti", sage: "blossom" };
const norm = (t) => (THEMES.includes(t) ? t : LEGACY[t] || "script");
const ID = /^[a-f0-9]{16}$/, FILE = /^\w[\w.-]*$/;
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const userDir = (id) => path.join(USERS, id);
const getUser = (id) => (ID.test(id) ? readJson(path.join(userDir(id), "account.json")) : null);
const byEmail = new Map();
for (const id of fs.readdirSync(USERS)) { const u = getUser(id); if (u) byEmail.set(u.email, id); }

// ---- tiny helpers: password hashing, signed-cookie sessions, rate limit ----
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString("hex");
const sign = (s) => crypto.createHmac("sha256", SECRET).update(s).digest("base64url");
const safeEq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const hits = new Map();
const tooMany = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter((t) => now - t < ms); a.push(now); hits.set(key, a); return a.length > max; };

function startSession(req, res, uid) {
  const body = Buffer.from(JSON.stringify({ uid, exp: Date.now() + 30 * 864e5 })).toString("base64url");
  res.setHeader("Set-Cookie", `ks=${body}.${sign(body)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${req.secure ? "; Secure" : ""}`);
}
function auth(req, res, next) {
  const c = (req.headers.cookie || "").split(/;\s*/).find((x) => x.startsWith("ks="));
  const [body, sig] = c ? c.slice(3).split(".") : [];
  let s; try { s = body && sig && safeEq(sig, sign(body)) ? JSON.parse(Buffer.from(body, "base64url")) : null; } catch { s = null; }
  const u = s && s.exp > Date.now() ? getUser(s.uid) : null;
  if (!u) return res.status(401).json({ error: "Please sign in." });
  req.user = u; next();
}

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "100kb" }));

// ---- accounts ----
app.post("/api/signup", (req, res) => {
  if (tooMany("s" + req.ip, 10, 36e5)) return res.status(429).json({ error: "Too many attempts. Try again later." });
  const { email, password, forName, occasion, intro, theme } = req.body || {};
  const e = String(email || "").trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(e) || String(password || "").length < 8 || !String(forName || "").trim())
    return res.status(400).json({ error: "Enter a valid email, a password of 8+ characters, and who the book is for." });
  if (byEmail.has(e)) return res.status(409).json({ error: "That email already has an account. Log in instead." });
  const id = crypto.randomBytes(8).toString("hex"), salt = crypto.randomBytes(16).toString("hex");
  fs.mkdirSync(path.join(userDir(id), "memories"), { recursive: true });
  fs.writeFileSync(path.join(userDir(id), "account.json"), JSON.stringify({
    id, email: e, salt, hash: hash(String(password), salt), forName: String(forName).trim().slice(0, 120),
    occasion: String(occasion || "").slice(0, 160), intro: String(intro || "").slice(0, 600), theme: THEMES.includes(theme) ? theme : "script", createdAt: Date.now(),
  }, null, 2));
  byEmail.set(e, id); startSession(req, res, id); res.json({ ok: true });
});

app.post("/api/login", (req, res) => {
  if (tooMany("l" + req.ip, 20, 9e5)) return res.status(429).json({ error: "Too many attempts. Try again in a few minutes." });
  const e = String((req.body || {}).email || "").trim().toLowerCase(), pw = String((req.body || {}).password || "");
  const id = byEmail.get(e), u = id && getUser(id);
  if (!u || !safeEq(hash(pw, u.salt), u.hash)) return res.status(401).json({ error: "Wrong email or password." });
  startSession(req, res, u.id); res.json({ ok: true });
});

app.post("/api/logout", (req, res) => { res.setHeader("Set-Cookie", "ks=; Max-Age=0; Path=/"); res.json({ ok: true }); });

// ---- the owner's own book ----
function listMemories(u) {
  const dir = path.join(userDir(u.id), "memories");
  return fs.readdirSync(dir).map((mid) => {
    const m = readJson(path.join(dir, mid, "memory.json"));
    return m && { ...m, id: mid, media: m.media.map((x) => ({ kind: x.kind, url: `/media/${u.id}/${mid}/${x.file}` })) };
  }).filter(Boolean).sort((a, b) => a.createdAt - b.createdAt);
}
app.get("/api/me", auth, (req, res) => {
  const { id, email, forName, occasion, intro } = req.user;
  res.json({ id, email, forName, occasion, intro, theme: norm(req.user.theme), memories: listMemories(req.user) });
});
app.put("/api/me/theme", auth, (req, res) => {
  const t = (req.body || {}).theme;
  if (!THEMES.includes(t)) return res.status(400).json({ error: "Unknown look." });
  const u = { ...req.user, theme: t };
  fs.writeFileSync(path.join(userDir(u.id), "account.json"), JSON.stringify(u, null, 2));
  res.json({ ok: true });
});
app.delete("/api/me/memories/:mid", auth, (req, res) => {
  if (!ID.test(req.params.mid)) return res.sendStatus(404);
  fs.rmSync(path.join(userDir(req.user.id), "memories", req.params.mid), { recursive: true, force: true });
  res.json({ ok: true });
});
// Media is private to the account that owns it.
app.get("/media/:uid/:mid/:file", auth, (req, res) => {
  const { uid, mid, file } = req.params;
  if (uid !== req.user.id || !ID.test(mid) || !FILE.test(file) || file === "memory.json") return res.sendStatus(404);
  const p = path.join(userDir(uid), "memories", mid, file);
  if (!fs.existsSync(p)) return res.sendStatus(404);
  res.setHeader("Cache-Control", "private, max-age=3600"); res.sendFile(p);
});

// ---- the shared link: anyone can add a memory, nobody can read the book ----
app.get("/api/book/:slug", (req, res) => {
  const u = getUser(req.params.slug);
  if (!u) return res.status(404).json({ error: "This book doesn’t exist." });
  res.json({ forName: u.forName, occasion: u.occasion, intro: u.intro, theme: norm(u.theme) });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, f, cb) => cb(null, req.memDir),
    filename: (req, f, cb) => cb(null, `${++req.n}${path.extname(f.originalname).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 6)}`),
  }),
  limits: { fileSize: 32 * 1024 * 1024, files: 12 },
  fileFilter: (req, f, cb) => cb(null, /^(image|video)\//.test(f.mimetype)),
});

app.post("/api/book/:slug/memories",
  (req, res, next) => {
    const u = getUser(req.params.slug);
    if (!u) return res.status(404).json({ error: "This book doesn’t exist." });
    if (tooMany("m" + req.ip, 30, 36e5)) return res.status(429).json({ error: "Too many submissions from this connection. Try again later." });
    req.user = u; req.n = 0;
    req.memDir = path.join(userDir(u.id), "memories", crypto.randomBytes(8).toString("hex"));
    fs.mkdirSync(req.memDir, { recursive: true }); next();
  },
  upload.array("files", 12),
  (req, res) => {
    const b = req.body || {}, name = String(b.name || "").trim(), text = String(b.text || "").trim();
    if (!name || !text) { fs.rmSync(req.memDir, { recursive: true, force: true }); return res.status(400).json({ error: "Please add your name and a few words." }); }
    fs.writeFileSync(path.join(req.memDir, "memory.json"), JSON.stringify({
      name: name.slice(0, 120), relation: String(b.relation || "").trim().slice(0, 120), text: text.slice(0, 8000), createdAt: Date.now(),
      media: (req.files || []).map((f) => ({ file: f.filename, kind: f.mimetype.startsWith("video/") ? "video" : "image" })),
    }, null, 2));
    res.json({ ok: true });
  },
  (err, req, res, next) => {
    if (req.memDir) fs.rmSync(req.memDir, { recursive: true, force: true });
    res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "Each file must be under 32 MB." : "Upload failed. Please try again." });
  });

// ---- pages ----
app.use(express.static(path.join(__dirname, "public")));
app.get("/b/:slug", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => console.log(`Keepsake running on http://localhost:${PORT}  (data: ${DATA})`));
