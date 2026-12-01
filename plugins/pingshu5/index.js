// 显示名：单田芳评书网（pingshu5）
const BASE = "http://www.pingshu5.net";
const NAME = "单田芳评书网";
const REFERER = BASE + "/";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PAGE_TTL = 2 * 60 * 1000;
const CATS = [
  { id: "pbook", name: "单田芳评书", path: "/pbook/", artist: "单田芳" },
  { id: "ykc", name: "袁阔成评书", path: "/ykc/", artist: "袁阔成" },
  { id: "llr", name: "连丽如评书", path: "/llr/", artist: "连丽如" },
];
const pageCache = new Map();
const knownAlbums = new Map();
const knownTracks = new Map();

function fail(code, message) { const e = new Error(message || code); e.code = code; return e; }
function stored(k, f) { const v = host.storage.get(k); return v === undefined || v === null ? f : v; }
function keep(k, v) { host.storage.set(k, v); }
function unescapeHtml(s) {
  return String(s).replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (m, n) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " })[n])
    .replace(/&[a-zA-Z]+;/g, " ");
}
function clean(s) { return unescapeHtml(String(s || "")).replace(/<[^>]+>/g, " ").replace(/[\s\u00a0]+/g, " ").trim(); }
function absolute(u) {
  if (!u) return "";
  let x = String(u).trim().replace(/\\\//g, "/").replace(/&amp;/g, "&");
  if (x.startsWith("//")) return "https:" + x;
  if (x.startsWith("/")) return BASE + x;
  return x;
}
function toPath(u) {
  const x = absolute(u);
  if (x.startsWith(BASE)) return x.slice(BASE.length) || "/";
  return x;
}
function attr(tag, name) {
  const r = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = r.exec(String(tag || ""));
  return m ? (m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]) : "";
}
function imageFrom(block) {
  const tags = [...String(block || "").matchAll(/<img\b([^>]*?)>/gi)];
  for (let i = tags.length - 1; i >= 0; i--) {
    const src = attr(tags[i][1], "data-original") || attr(tags[i][1], "data-src") || attr(tags[i][1], "src");
    if (src && !/none|blank|loading|lazy\.gif|placeholder/i.test(src)) return absolute(src);
  }
  return "";
}
function catById(id) { return CATS.find((c) => c.id === String(id || "").toLowerCase()) || CATS[0]; }
function artistOf(catId) { return catById(catId).artist; }
function albumPathOf(raw) {
  const s = String(raw || "").trim();
  if (s.startsWith("/")) return s;
  const parts = s.replace(/^album:/i, "").split(":");
  if (parts.length >= 2) {
    const cat = catById(parts[0]);
    return `/${cat.id}/${parts[1]}/`;
  }
  if (parts[0]) return `/${catById("pbook").id}/${parts[0]}/`;
  return "";
}
function albumIdOf(path) {
  const m = String(path || "").match(/\/(pbook|ykc|llr)\/([A-Za-z0-9_-]+)\//i);
  return m ? `album:${m[1].toLowerCase()}:${m[2]}` : "";
}
function makeAlbum(id, name, imageUrl, catId) {
  return { id, name: clean(name) || "未命名专辑", imageUrl: absolute(imageUrl), artists: [{ id: "", name: artistOf(catId) }] };
}
function rememberAlbums(list) { for (const a of list || []) if (a && a.id) knownAlbums.set(a.id, a); }
function rememberTracks(list) { for (const t of list || []) if (t && t.id) knownTracks.set(String(t.id), t); }

async function requestHtml(path) {
  const url = path.startsWith("http") ? path : BASE + path;
  const ck = url;
  const hit = pageCache.get(ck);
  if (hit && Date.now() - hit.at < PAGE_TTL) return hit.text;
  let last = null;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, referer: REFERER, "accept-language": "zh-CN,zh;q=0.9", accept: "text/html,application/xhtml+xml,*/*" } });
      if (!res.ok) throw fail("unavailable", `源站返回 ${res.status}`);
      const text = await res.text();
      if (!text || text.length < 100) throw fail("unavailable", "源站返回空页面");
      pageCache.set(ck, { text, at: Date.now() });
      if (pageCache.size > 50) { const old = [...pageCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]; if (old) pageCache.delete(old[0]); }
      return text;
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 250 + i * 450)); }
  }
  throw last || fail("unavailable", `${NAME}暂时无法访问`);
}

function parseAlbumCards(html) {
  const out = [], seen = new Set();
  const s = String(html || "");
  for (const m of s.matchAll(/<a\b([^>]*)>/gi)) {
    const tag = m[1] || "";
    const href = attr(tag, "href");
    const pm = href.match(/\/(pbook|ykc|llr)\/([A-Za-z0-9_-]+)\//i);
    if (!pm) continue;
    const catId = pm[1].toLowerCase(), slug = pm[2];
    const path = `/${catId}/${slug}/`;
    if (seen.has(path)) continue;
    const tail = s.slice(m.index || 0, Math.min(s.length, (m.index || 0) + 360));
    const inner = clean((tail.slice(tail.indexOf(">") + 1).split("</a>")[0] || ""));
    const name = clean(attr(tag, "title") || inner);
    if (!name || name.length < 2 || name.length > 80) continue;
    if (/^(首页|登录|注册|搜索|全部|更多|下一页|上一页|尾页|播放|收听|分类|排行|推荐|最新)$/.test(name)) continue;
    const block = s.slice(Math.max(0, (m.index || 0) - 320), Math.min(s.length, (m.index || 0) + 360));
    const cover = imageFrom(block);
    const a = makeAlbum(`album:${catId}:${slug}`, name, cover, catId);
    seen.add(path); knownAlbums.set(a.id, a); out.push(a);
  }
  return out;
}

function parseAlbumPage(html, path) {
  const aid = albumIdOf(path) || `album:pbook:${String(path).replace(/[^A-Za-z0-9_-]/g, "")}`;
  let name = clean((html.match(/<h3[^>]*class="[^"]*media-heading[^"]*"[^>]*>([\s\S]*?)<\/h3>/i) || [])[1]);
  if (!name) name = clean((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]).replace(/(评书)?单田芳全集免费收听|单田芳评书网/gi, "").trim();
  const coverTag = (html.match(/<img\b[^>]*class="[^"]*media-object[^"]*"[^>]*>/i) || [])[0] || "";
  let cover = attr(coverTag, "data-original") || attr(coverTag, "data-src") || attr(coverTag, "src");
  if (!cover) cover = (html.match(/<img\b[^>]*src="([^"]*uploads[^"]*)"[^>]*>/i) || [])[1] || "";
  cover = absolute(cover);
  const author = clean((html.match(/作者[：:]\s*(?:<[^>]+>)*([^<]+)/i) || [])[1] || "");
  const desc = clean((html.match(/<p[^>]*class="[^"]*miaoshu[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || "").replace(/^介绍[：:]\s*/, "");
  const catId = (String(path).match(/\/(pbook|ykc|llr)\//i) || [])[1] || "pbook";
  const album = { id: aid, name: name || "未命名专辑", imageUrl: cover, artists: [{ id: "", name: author || artistOf(catId) }], description: desc };
  knownAlbums.set(aid, album);

  const listStart = html.indexOf("book-list");
  const listHtml = listStart >= 0 ? html.slice(listStart) : html;
  const tracks = [], seen = new Set();
  for (const m of listHtml.matchAll(/<a\b([^>]*)>([\s\S]{0,160}?)<\/a>/gi)) {
    const href = attr(m[1] || "", "href");
    const tm = href.match(/\/(pbook|ykc|llr)\/([0-9]+)\.html(?:$|[?#])/i);
    if (!tm) continue;
    const link = `/${tm[1].toLowerCase()}/${tm[2]}.html`;
    if (seen.has(link)) continue;
    const title = clean(attr(m[1] || "", "title") || m[2]);
    if (!title) continue;
    const track = { id: link, name: title, artists: [{ id: "", name: author || artistOf(catId) }], album: { id: aid, name: album.name, imageUrl: cover }, duration: 0 };
    seen.add(link); knownTracks.set(link, track); tracks.push(track);
  }
  return { album, tracks };
}

function parseCategories(html) {
  const out = [], seen = new Set();
  for (const m of String(html || "").matchAll(/<a\b([^>]*)>([\s\S]{0,80}?)<\/a>/gi)) {
    const href = attr(m[1] || "", "href");
    const cm = href.match(/^\/(pbook|ykc|llr)\/$/);
    if (!cm) continue;
    const id = cm[1], name = clean(m[2]) || catById(id).name;
    if (seen.has(id)) continue;
    seen.add(id); out.push({ id, name, page: `cat:${id}:1` });
  }
  return out.length ? out : CATS.map((c) => ({ id: c.id, name: c.name, page: `cat:${c.id}:1` }));
}

function audioUrl(v) {
  const u = absolute(String(v || "").trim());
  if (!/^https?:\/\//i.test(u)) return "";
  if (/\.(jpg|jpeg|png|gif|webp|css|js|html?|php|json)(\?|$)/i.test(u)) return "";
  if (/res\.wx\.qq\.com\/voice\/getvoice|getvoice\?mediaid=/i.test(u)) return u;
  if (/\.(mp3|m4a|aac|m4s|flac|ogg|wav|m3u8)(\?|#|$)/i.test(u)) return u;
  if (/audiostream|audio\.|\/audio|mp3|m4a/i.test(u)) return u;
  return "";
}
function findAudio(html) {
  const s = String(html || ""), out = [];
  const add = (v) => { const u = audioUrl(v); if (u) out.push(u); };
  for (const m of s.matchAll(/<audio\b[^>]*>/gi)) add(attr(m[0], "src"));
  for (const m of s.matchAll(/<source\b[^>]*>/gi)) add(attr(m[0], "src"));
  for (const m of s.matchAll(/<(video|div|a)\b[^>]*>/gi)) {
    for (const n of ["data-src", "data-url", "data-audio", "data-mp3", "data-play", "data-file", "href"]) {
      if (n === "href" && !/play|listen|audio|mp3/i.test(m[0])) continue;
      add(attr(m[0], n));
    }
  }
  for (const m of s.matchAll(/(?:videourl|audioUrl|playUrl|mp3|m4a|source|src)\s*[:=]\s*["']([^"']+)["']/gi)) add(m[1]);
  for (const m of s.matchAll(/(?:https?:)?\/\/res\.wx\.qq\.com\/voice\/getvoice[^\s"'<>\\]*/gi)) add(m[0]);
  for (const m of s.matchAll(/https?:\/\/[^\s"'<>\\]+?\.(?:mp3|m4a|aac|m4s|flac|ogg|m3u8)(?:\?[^\s"'<>\\]*)?/gi)) add(m[0]);
  return out[0] || "";
}
function streamType(u) {
  if (/\.m4a(?:$|\?)/i.test(u)) return "m4a";
  if (/\.m3u8(?:$|\?)/i.test(u)) return "hls";
  if (/\.flac(?:$|\?)/i.test(u)) return "flac";
  return "mp3";
}
function trackBy(id) { return knownTracks.get(String(id)) || stored("likedTracks", {})[id] || stored("historyTracks", {})[id] || null; }

export async function home() {
  const html = await requestHtml("/");
  const albums = parseAlbumCards(html);
  if (!albums.length) throw fail("unavailable", "首页没有解析到专辑，源站可能改版或暂时不可用");
  rememberAlbums(albums);
  const sections = [{ title: "全部评书", albums: albums.slice(0, 60), pageTitle: NAME }];
  // 分类入口按用户要求屏蔽，不再返回分类链接区块。
  return { title: NAME, subtitle: "单田芳、袁阔成、连丽如评书", sections };
}

export async function browse({ page } = {}) {
  const raw = String(page || "categories");
  if (raw === "categories" || raw === "home") {
    return { title: "分类", sections: [{ title: "评书分类", links: CATS.map((c) => ({ title: c.name, page: `cat:${c.id}:1` })) }] };
  }
  const m = raw.match(/^cat:([^:]+):(\d+)$/);
  if (!m) throw fail("unavailable", "没有这个页面");
  const cat = catById(m[1]);
  if (!cat) throw fail("unavailable", "没有这个分类");
  const html = await requestHtml(cat.path);
  const albums = parseAlbumCards(html);
  rememberAlbums(albums);
  return {
    title: cat.name,
    subtitle: NAME,
    sections: [
      { title: `${cat.name} · 全部专辑`, albums: albums.slice(0, 60), pageTitle: cat.name },
    ],
  };
}

export async function album({ id } = {}) {
  const path = albumPathOf(id);
  if (!path || !/\/(pbook|ykc|llr)\/[A-Za-z0-9_-]+\/$/.test(path)) throw fail("unavailable", "没有这个专辑");
  const html = await requestHtml(path);
  const parsed = parseAlbumPage(html, path);
  if (!parsed.tracks.length) throw fail("unavailable", "这张专辑没有解析到章节");
  rememberTracks(parsed.tracks);
  return parsed;
}

export async function search({ query, kind = "albums" } = {}) {
  const term = String(query || "").trim();
  if (!term) return { tracks: [], albums: [], more: false };
  if (kind && kind !== "albums" && kind !== "album") return { tracks: [], albums: [], more: false };
  let albums = [];
  try {
    const html = await requestHtml(`/plus/search.php?kwtype=0&q=${encodeURIComponent(term)}`);
    albums = parseAlbumCards(html);
  } catch (e) {}
  if (!albums.length) {
    albums = [...knownAlbums.values()].filter((a) => a.name.toLowerCase().includes(term.toLowerCase())).slice(0, 60);
  }
  rememberAlbums(albums);
  return { albums, tracks: [], more: false };
}

export async function suggest({ query } = {}) {
  const term = String(query || "").trim().toLowerCase();
  if (!term) return [];
  return [...knownAlbums.values()].filter((a) => a.name.toLowerCase().includes(term)).slice(0, 8).map((a) => a.name);
}

export async function stream({ id } = {}) {
  let raw = String(id || ""), track = trackBy(raw);
  if (raw.startsWith("album:") || /^\/(pbook|ykc|llr)\/[A-Za-z0-9_-]+\/$/.test(raw)) {
    const got = await album({ id: raw });
    track = got.tracks[0];
    if (!track) throw fail("unavailable", "这张专辑没有可播放章节");
    raw = track.id;
  }
  const pageUrl = raw.startsWith("http") ? raw : absolute(raw);
  const html = await requestHtml(pageUrl);
  const u = findAudio(html);
  if (!u) throw fail("unavailable", "这个播放页没有解析到音频地址");
  return { url: u, type: streamType(u), headers: { referer: pageUrl, "user-agent": UA }, title: track ? track.name : "" };
}

export function lyrics() { return {}; }
export function like({ id, on }) {
  const k = String(id), ids = new Set(stored("liked", [])), data = stored("likedTracks", {});
  if (on) { ids.add(k); const t = trackBy(k); if (t) { data[k] = t; keep("likedTracks", data); } } else ids.delete(k);
  keep("liked", [...ids]);
}
export function isLiked({ ids }) { const s = new Set(stored("liked", [])); const o = {}; for (const id of ids) o[id] = s.has(String(id)); return o; }
export function liked({ offset = 0 }) {
  const ids = stored("liked", []).slice().reverse(); const data = stored("likedTracks", {});
  const t = ids.map((id) => data[id]).filter(Boolean).slice(offset, offset + 60);
  return { tracks: t, more: ids.length > offset + 60 };
}
export function played({ id }) {
  const k = String(id), h = stored("history", []).filter((x) => x !== k); h.push(k); keep("history", h.slice(-40));
  const t = knownTracks.get(k); if (t) { const data = stored("historyTracks", {}); data[k] = t; for (const o of Object.keys(data)) if (!h.slice(-40).includes(o)) delete data[o]; keep("historyTracks", data); }
}
export function recent() {
  const ids = stored("history", []).slice(-40).reverse(); const data = stored("historyTracks", {});
  return ids.map((id) => data[id] || knownTracks.get(id)).filter(Boolean).slice(0, 20);
}
