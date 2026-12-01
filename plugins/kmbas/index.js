
// 显示名：爱上听书（kmbas）
const CFG = {
  id: "kmbas",
  name: "爱上听书",
  base: "https://kmbas.com",
  details: ["mp3"],
  subtitle: "有声小说、评书",
};

const NAME = CFG.name;
const BASE = CFG.base;
const REFERER = BASE + "/";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const PAGE_TTL = 5 * 60 * 1000;
const INDEX_TTL = 30 * 60 * 1000;

const detailRe = new RegExp("^(?:/" + CFG.details.join("/|/") + ")/[0-9]+\\.html$");
const playRe = /^\/play\/[0-9]+-[0-9]+-[0-9]+\.html$/;
const catRe = /^(\/[a-z0-9]+)\/([0-9]+)(?:-([0-9]+))?\.html$/;

const pageCache = new Map();
const knownTracks = new Map();
const knownAlbums = new Map();

function fail(code, message) { const e = new Error(message || code); e.code = code; return e; }
function stored(k, f) { const v = host.storage.get(k); return v === undefined || v === null ? f : v; }
function keep(k, v) { host.storage.set(k, v); }
function unescapeHtml(s) {
  return String(s).replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (m, n) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " })[n])
    .replace(/&[a-zA-Z]+;/g, " ");
}
function clean(s) { return unescapeHtml(String(s || "").replace(/<[^>]+>/g, " ")).replace(/[\s\u00a0]+/g, " ").trim(); }
function absolute(u) {
  if (!u) return "";
  let x = String(u).trim().replace(/\\\//g, "/");
  if (x.startsWith("//")) return "https:" + x;
  if (x.startsWith("/")) return BASE + x;
  return x;
}
function relative(u) {
  if (!u) return "";
  const x = String(u).trim();
  if (x.startsWith(BASE)) return x.slice(BASE.length) || "/";
  return x;
}
function attr(tag, name) {
  const r = new RegExp(name + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i");
  const m = r.exec(String(tag || ""));
  return m ? (m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]) : "";
}
function imageFrom(block) {
  const tags = [...String(block || "").matchAll(/<(?:img|mip-img)\b([^>]*?)>/gi)];
  for (let i = 0; i < tags.length; i++) {
    const src = attr(tags[i][1], "data-original") || attr(tags[i][1], "data-src") || attr(tags[i][1], "src");
    if (src && !/none|blank|loading|lazy\.gif|placeholder|load\.png/i.test(src)) {
      const a = absolute(src).replace(/^http:\/\//i, "https://");
      if (/\.(jpg|jpeg|png|webp)/i.test(a) || /xmcdn|pingshu5|img/i.test(a)) return a;
    }
  }
  return "";
}
function makeAlbum(path, name, imageUrl) {
  return {
    id: "album:" + path,
    name: clean(name) || "未命名专辑",
    imageUrl: absolute(imageUrl),
    artists: [],
    path: path,
  };
}
function rememberAlbums(list) { for (const a of list || []) if (a && a.id) knownAlbums.set(String(a.id), a); }
function albumBy(id) { return knownAlbums.get(String(id || "")) || null; }
function albumPathOf(raw) {
  let s = String(raw || "").trim();
  if (s.startsWith("album:")) s = s.slice(6);
  if (detailRe.test(s)) return s;
  const a = albumBy(raw);
  if (a && detailRe.test(a.path)) return a.path;
  return "";
}
function makeTrack(id, name, extra) {
  const e = extra || {};
  return {
    id: String(id),
    name: clean(name),
    artists: e.artists || [],
    album: e.album || { id: "", name: "", imageUrl: "" },
    duration: 0,
  };
}
function remember(list) { for (const t of list || []) if (t && t.id) knownTracks.set(String(t.id), t); }
function trackBy(id) { return knownTracks.get(String(id)) || stored("likedTracks", {})[id] || stored("historyTracks", {})[id] || null; }

async function request(path, options) {
  const o = options || {};
  const url = path.startsWith("http") ? path : BASE + path;
  let res;
  try {
    res = await fetch(url, {
      method: o.method || "GET",
      headers: {
        "user-agent": UA,
        referer: o.referer || REFERER,
        "accept-language": "zh-CN,zh;q=0.9",
        accept: "text/html,*/*",
      },
      body: o.body,
    });
  } catch (e) {
    throw fail("unavailable", "连不上 " + BASE + "：" + (e && e.message ? e.message : e));
  }
  if (!res.ok) throw fail("unavailable", BASE + " 返回了 " + res.status);
  return res;
}

async function html(path, options) {
  const o = options || {};
  const key = (path.startsWith("http") ? path : BASE + path) + "|" + (o.referer || "");
  const cached = pageCache.get(key);
  if (cached && Date.now() - cached.at < PAGE_TTL) return cached.text;
  const res = await request(path, o);
  const text = await res.text();
  if (/系统安全验证|请输入正确的验证码/.test(text)) throw fail("blocked", "站点要求验证码，这一页取不到");
  pageCache.set(key, { text, at: Date.now() });
  if (pageCache.size > 100) {
    const oldest = [...pageCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) pageCache.delete(oldest[0]);
  }
  return text;
}

/* ---------------------------------------------------------------- 专辑卡片 */

function parseAlbumCards(page, limit) {
  const s = String(page || "");
  const out = [];
  const seen = new Set();
  for (const m of s.matchAll(/<a\b([^>]*)>([\s\S]{0,520}?)<\/a>/gi)) {
    const tag = m[1] || "";
    const href = attr(tag, "href");
    if (!href) continue;
    const path = relative(href);
    if (!detailRe.test(path) || seen.has(path)) continue;
    const name = clean(attr(tag, "title") || (m[2].match(/class="name"[^>]*>([^<]+)</) || [])[1] || m[2]);
    if (!name || name.length < 2 || name.length > 80) continue;
    if (/^(首页|分类|搜索|全部|更多|下一页|上一页|播放|收听|下载|排行|立即播放)$/.test(name)) continue;
    const block = s.slice(Math.max(0, (m.index || 0) - 360), Math.min(s.length, (m.index || 0) + 520));
    const cover = imageFrom(m[2]) || imageFrom(block);
    const album = makeAlbum(path, name, cover);
    seen.add(path);
    knownAlbums.set(album.id, album);
    out.push(album);
    if (limit && out.length >= limit) break;
  }
  return out;
}

function catList(page) {
  const s = String(page || "");
  const out = [];
  const seen = new Set();
  for (const m of s.matchAll(/<a\b([^>]*)>([^<]{1,12})<\/a>/gi)) {
    const href = attr(m[1] || "", "href");
    if (!href || href.indexOf("http") === 0) continue;
    const mm = catRe.exec(href);
    if (!mm || mm[3]) continue;
    const prefix = mm[1];
    if (CFG.details.indexOf(prefix.slice(1)) >= 0) continue;
    const name = clean(m[2]);
    if (!name || name.length < 2 || name.length > 8) continue;
    if (/更多|›|»|‹|«|>/.test(name)) continue;
    if (/^(首页|搜索|排行|全部|更多|下一页|上一页|登录|注册|最新|热门)$/.test(name)) continue;
    const key = prefix + "/" + mm[2];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: key, name: name, prefix: prefix, tid: mm[2] });
  }
  return out.slice(0, 16);
}

let catCache = null;
async function categories() {
  if (catCache) return catCache;
  const cats = catList(await html("/"));
  if (cats.length) catCache = cats;
  return cats;
}

/* ---------------------------------------------------------------- 专辑详情 */

function parseAlbumPage(page, path) {
  const s = String(page || "");
  const title = clean(
    (s.match(/<h3[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/h3>/i) || [])[1] ||
    (s.match(/<title>《(.+?)》/) || [])[1] ||
    (s.match(/<em>([^<]{2,60})<\/em>/) || [])[1] ||
    ""
  ).replace(/(全集)?在线收听.*$/g, "").trim();

  const thumb = (s.match(/class="stui-content__thumb"[\s\S]{0,900}/i) || [])[0] || "";
  const cover = imageFrom(thumb) || imageFrom(s);

  const anchor = clean(
    (s.match(/主演：<\/span>(?:<a[^>]*>)?([^<]{1,24})/) || [])[1] ||
    (s.match(/播讲：<\/span>(?:<a[^>]*>)?([^<]{1,24})/) || [])[1] ||
    (s.match(/主播[:：]<\/?[^>]*>([^<]{1,24})/) || [])[1] ||
    ""
  );
  const author = clean(
    (s.match(/作者：<\/span>(?:<a[^>]*>)?([^<]{1,24})/) || [])[1] ||
    ""
  );
  const type = clean((s.match(/类型：<\/span>([^<]{1,20})/) || [])[1] || "");
  const descBlock = (s.match(/<div[^>]*class="stui-content__desc"[^>]*>([\s\S]*?)<\/div>/i) || [])[1] ||
    (s.match(/<p[^>]*class="[^"]*desc[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || "";
  const desc = clean(descBlock).replace(/^介绍[：:]\s*/i, "");

  const albumId = "album:" + path;
  const album = {
    id: albumId,
    name: title || "未命名专辑",
    imageUrl: cover,
    artists: anchor ? [{ id: "", name: anchor }] : [],
    description: [desc, anchor ? "播讲：" + anchor : "", author ? "作者：" + author : "", type ? "类型：" + type : ""].filter(Boolean).join("\n"),
    path: path,
  };

  const tracks = [];
  const seen = new Set();
  const listBlocks = [...s.matchAll(/<ul[^>]*class="[^"]*stui-content__playlist[^"]*"[^>]*>([\s\S]*?)<\/ul>/gi)].map((m) => m[1]);
  for (const block of listBlocks) {
    for (const m of block.matchAll(/<a\b([^>]*)>([\s\S]{0,180}?)<\/a>/gi)) {
      const href = attr(m[1] || "", "href");
      const p = relative(href);
      if (!playRe.test(p) || seen.has(p)) continue;
      const name = clean(attr(m[1] || "", "title") || m[2]);
      if (!name || /^(立即播放|播放|收听)$/.test(name)) continue;
      seen.add(p);
      tracks.push(makeTrack(p, name, {
        album: { id: albumId, name: album.name, imageUrl: cover },
        artists: anchor ? [{ id: "", name: anchor }] : [],
      }));
    }
  }
  return { album: album, tracks: tracks };
}

function cnToNumber(text) {
  const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const units = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  let total = 0, section = 0, digit = 0;
  for (const ch of String(text || "")) {
    if (digits[ch] !== undefined) digit = digits[ch];
    else if (units[ch] !== undefined) {
      const unit = units[ch];
      if (unit === 10000) {
        total += (section + digit) * unit;
        section = 0;
        digit = 0;
      } else {
        section += (digit || 1) * unit;
        digit = 0;
      }
    }
  }
  return total + section + digit;
}
function chapterNo(track) {
  const byName = /第\s*([0-9]+|[零〇一二三四五六七八九十百千万两]+)\s*[章回集话]/i.exec(String((track && track.name) || ""));
  if (byName) {
    const raw = byName[1];
    const n = /^[0-9]+$/.test(raw) ? Number(raw) : cnToNumber(raw);
    if (n) return n;
  }
  const byPath = /^\/play\/[0-9]+-[0-9]+-([0-9]+)\.html$/.exec(String((track && track.id) || ""));
  return byPath ? Number(byPath[1]) : null;
}
function chapterOrder() {
  const v = typeof host.setting === "function" ? String(host.setting("chapterOrder") || "") : "";
  return v.toLowerCase() === "desc" ? "desc" : "asc";
}
function orderedTracks(list) {
  const src = list || [];
  const pos = new Map(src.map((t, i) => [t.id, i]));
  const asc = src.slice().sort((a, b) => {
    const x = chapterNo(a), y = chapterNo(b);
    if (x === null || y === null) return (pos.get(a.id) || 0) - (pos.get(b.id) || 0);
    return x - y;
  });
  return chapterOrder() === "desc" ? asc.reverse() : asc;
}

async function bookInfo(path) {
  return parseAlbumPage(await html(path), path);
}

/* ---------------------------------------------------------------- 播放 */

async function audioOf(path) {
  const page = await html(path);
  const now = (page.match(/var\s+now\s*=\s*["']([^"']+)["']/) || [])[1];
  if (now) return { url: absolute(now), referer: BASE + path };
  const iframe = (page.match(/<mip-iframe[^>]*src="([^"]+)"/i) || [])[1] || "";
  if (iframe) {
    const q = (iframe.match(/[?&]url=([^&"']+)/i) || [])[1] || "";
    if (q) {
      let decoded = q;
      try { decoded = decodeURIComponent(q); } catch (e) {}
      if (decoded && /\.(m4a|mp3)(?:$|[?#])/i.test(decoded)) return { url: absolute(decoded), referer: BASE + path };
    }
  }
  const audios = [...page.matchAll(/https?:\/\/[^\s"'<>\\]+\.(?:m4a|mp3)(?:\?[^\s"'<>\\]*)?/gi)].map((m) => m[0]);
  const uniq = [];
  for (const a of audios) if (uniq.indexOf(a) < 0) uniq.push(a);
  if (uniq.length) return { url: uniq[0], referer: BASE + path };
  return null;
}

/* ---------------------------------------------------------------- search index */

const INDEX_KEY = "searchIndex";

async function scanIndex() {
  const cached = stored(INDEX_KEY, null);
  if (cached && cached.at && Date.now() - cached.at < INDEX_TTL && (cached.items || []).length) return cached.items;
  const cats = await categories();
  const items = [];
  const seen = new Set();
  try {
    for (const a of parseAlbumCards(await html("/"), 60)) {
      if (!seen.has(a.id)) {
        seen.add(a.id);
        items.push({ id: a.id, name: a.name, imageUrl: a.imageUrl || "" });
      }
    }
  } catch (e) { /* 首页失败不影响索引 */ }
  for (const c of cats.slice(0, 8)) {
    for (let page = 1; page <= 2; page++) {
      try {
        const path = page === 1 ? c.prefix + "/" + c.tid + ".html" : c.prefix + "/" + c.tid + "-" + page + ".html";
        const list = parseAlbumCards(await html(path), 30);
        for (const a of list) if (!seen.has(a.id)) {
          seen.add(a.id);
          items.push({ id: a.id, name: a.name, imageUrl: a.imageUrl || "" });
        }
      } catch (e) { /* 单页失败不影响索引 */ }
    }
  }
  if (items.length) keep(INDEX_KEY, { at: Date.now(), items: items.slice(0, 1200) });
  return items;
}

export async function search(args) {
  const query = String((args && args.query) || "").trim();
  const kind = (args && args.kind) || "albums";
  const offset = Number((args && args.offset) || 0);
  if (kind && kind !== "albums" && kind !== "album" && kind !== "all") return { tracks: [], albums: [], more: false };
  if (!query) return { tracks: [], albums: [], more: false };
  const items = await scanIndex();
  const core = query.replace(/[《》\s]/g, "").toLowerCase();
  const hits = items
    .filter((it) => it.name.replace(/\s/g, "").toLowerCase().indexOf(core) >= 0)
    .slice(0, 60);
  const albums = hits.map((it) => {
    const a = makeAlbum(it.id.slice(6), it.name, it.imageUrl || "");
    knownAlbums.set(a.id, a);
    return a;
  });
  rememberAlbums(albums);
  return { albums: albums.slice(offset, offset + 20), tracks: [], more: albums.length > offset + 20 };
}

export function suggest(args) {
  const query = String((args && args.query) || "").trim();
  if (!query) return [];
  const items = (stored(INDEX_KEY, { items: [] }).items || []);
  const core = query.replace(/[《》\s]/g, "").toLowerCase();
  return items.filter((it) => it.name.replace(/\s/g, "").toLowerCase().indexOf(core) >= 0).slice(0, 6).map((it) => it.name);
}

/* ---------------------------------------------------------------- views */

export async function home() {
  const page = await html("/");
  const albums = parseAlbumCards(page, 60);
  rememberAlbums(albums);
  if (!albums.length) throw fail("unavailable", "首页没有解析到专辑，站点可能改版或暂时不可用");
  return {
    title: NAME,
    subtitle: CFG.subtitle,
    sections: [{ title: "最新更新", albums: albums, pageTitle: NAME }],
  };
}

export async function browse(args) {
  const raw = String((args && args.page) || "");
  const cats = await categories();
  const links = cats.map((c) => ({ title: c.name, page: "cat:" + c.prefix + ":" + c.tid + ":1" }));
  if (!raw || raw === "categories") return { title: NAME + "分类", sections: [{ title: "分类", links: links }] };
  const m = /^cat:(\/[a-z0-9]+):([0-9]+):([0-9]+)$/.exec(raw);
  if (!m) throw fail("unavailable", "没有这个页面");
  const prefix = m[1], tid = m[2], pageNo = Number(m[3]) || 1;
  const name = (cats.find((c) => c.prefix === prefix && c.tid === tid) || {}).name || "分类";
  const path = pageNo === 1 ? prefix + "/" + tid + ".html" : prefix + "/" + tid + "-" + pageNo + ".html";
  const albums = parseAlbumCards(await html(path), 60);
  rememberAlbums(albums);
  const next = pageNo < 40 && albums.length >= 10 ? [{ title: "下一页", page: "cat:" + prefix + ":" + tid + ":" + (pageNo + 1) }] : [];
  return {
    title: name,
    subtitle: NAME + " · 第 " + pageNo + " 页",
    sections: [{ title: name, albums: albums, pageTitle: name }].concat(next.length ? [{ title: "更多", links: next }] : []),
  };
}

export async function album(args) {
  const raw = String((args && args.id) || "");
  const path = albumPathOf(raw);
  if (!path) throw fail("invalid", "没有这本专辑");
  const info = await bookInfo(path);
  if (!info.tracks.length) throw fail("unavailable", "这本专辑没有解析到章节");
  const tracks = orderedTracks(info.tracks);
  remember(tracks);
  rememberAlbums([info.album]);
  return { album: info.album, tracks: tracks };
}

export async function stream(args) {
  const raw = String((args && args.id) || "");
  let path = raw;
  if (!path.startsWith("/")) {
    const t = trackBy(raw);
    if (t) path = t.id;
    else {
      const ap = albumPathOf(raw);
      if (ap) path = ap;
    }
  }
  if (!path.startsWith("/")) throw fail("invalid", "没有这一集");
  let target = path;
  if (!playRe.test(path)) {
    const key = albumPathOf(path);
    if (!key) throw fail("invalid", "没有这本专辑");
    const info = await bookInfo(key);
    if (!info.tracks.length) throw fail("unavailable", "这本书没有可播的章节");
    target = orderedTracks(info.tracks)[0].id;
  }
  const audio = await audioOf(target);
  if (!audio) throw fail("unavailable", "播放页里没有找到音频地址");
  return {
    url: audio.url,
    type: /\.mp3(?:$|\?)/i.test(audio.url) ? "mp3" : "m4a",
    headers: { referer: audio.referer, "user-agent": UA },
    title: (trackBy(raw) || {}).name || "",
  };
}

export function lyrics() { return { lrc: "" }; }

export function like(args) {
  const k = String((args && args.id) || "");
  const ids = new Set(stored("liked", []));
  const data = stored("likedTracks", {});
  if (args && args.on) {
    ids.add(k);
    const t = trackBy(k);
    if (t) { data[k] = t; keep("likedTracks", data); }
  } else ids.delete(k);
  keep("liked", [...ids]);
}

export function isLiked(args) {
  const s = new Set(stored("liked", []));
  const out = {};
  for (const id of (args && args.ids) || []) out[id] = s.has(String(id));
  return out;
}

export function liked(args) {
  const offset = Number((args && args.offset) || 0);
  const ids = stored("liked", []).slice().reverse();
  const d = stored("likedTracks", {});
  const t = ids.map((id) => d[id]).filter(Boolean).slice(offset, offset + 60);
  return { tracks: t, more: ids.length > offset + 60 };
}

export function played(args) {
  const k = String((args && args.id) || "");
  const h = stored("history", []).filter((x) => x !== k);
  h.push(k);
  keep("history", h.slice(-40));
  const t = knownTracks.get(k);
  if (t) {
    const d = stored("historyTracks", {});
    d[k] = t;
    for (const o of Object.keys(d)) if (h.slice(-40).indexOf(o) < 0) delete d[o];
    keep("historyTracks", d);
  }
}

export function recent() {
  const ids = stored("history", []).slice(-40).reverse();
  const d = stored("historyTracks", {});
  return ids.map((id) => d[id] || knownTracks.get(id)).filter(Boolean).slice(0, 20);
}
