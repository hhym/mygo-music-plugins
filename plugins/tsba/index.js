// 显示名：听书吧（tsba）
const CFG = {
  id: "tsba",
  name: "听书吧",
  base: "https://www.xaliheng.com",
  details: ["haiya"],
  subtitle: "有声小说、评书",
};

const BASE = CFG.base;
const REFERER = BASE + "/";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const PAGE_TTL = 5 * 60 * 1000;
const INDEX_TTL = 30 * 60 * 1000;

const detailRe = new RegExp("^(?:/" + CFG.details.join("/|/") + ")/[0-9]+\\.html$");
const playRe = /^\/play\/[0-9]+-[0-9]+-[0-9]+\.html$/;
const catRe = /^(\/i)\/+([0-9]+)(?:-([0-9]+))?\.html$/;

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
function attr(tag, name) {
  const r = new RegExp(name + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i");
  const m = r.exec(tag);
  return m ? (m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]) : "";
}
function imageFrom(html) {
  for (const m of [...String(html).matchAll(/<img\b([^>]*?)>/gi)]) {
    const src = attr(m[0], "data-original") || attr(m[0], "data-src") || attr(m[0], "src");
    if (src && !/none|blank|loading|lazy\.gif|placeholder|load\.png/i.test(src)) {
      const a = absolute(src).replace(/^http:\/\//i, "https://");
      if (/\.(jpg|jpeg|png|webp)/i.test(a) || /xmcdn|img/i.test(a)) return a;
    }
  }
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
function makeAlbum(path, name, imageUrl) {
  return { id: "album:" + path, name: clean(name) || "未命名专辑", imageUrl: absolute(imageUrl), artists: [], path: path };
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

function cardList(page, limit) {
  const s = String(page || "");
  const out = [];
  const seen = new Set();
  for (const m of s.matchAll(/<a\b([^>]*)>([\s\S]{0,400}?)<\/a>/gi)) {
    const tag = m[1] || "";
    const href = attr(tag, "href");
    if (!href) continue;
    const path = href.startsWith("http") ? (href.indexOf(BASE) === 0 ? href.slice(BASE.length) : "") : href;
    if (!path || !detailRe.test(path) || seen.has(path)) continue;
    const name = clean(attr(tag, "title") || (m[2].match(/class="name"[^>]*>([^<]+)</) || [])[1] || m[2]);
    if (!name || name.length < 2 || name.length > 70) continue;
    if (/^(首页|分类|搜索|全部|更多|下一页|上一页|播放|收听|下载|排行)$/.test(name)) continue;
    seen.add(path);
    const around = s.slice(Math.max(0, (m.index || 0) - 400), Math.min(s.length, (m.index || 0) + 400));
    const cover = imageFrom(around);
    const track = makeTrack(path, name, { album: { id: path, name: CFG.name, imageUrl: cover } });
    knownTracks.set(String(track.id), track);
    out.push(track);
    if (limit && out.length >= limit) break;
  }
  return out;
}

function parseAlbums(page, limit) {
  const s = String(page || "");
  const out = [];
  const seen = new Set();
  for (const m of s.matchAll(/<a\b([^>]*)>([\s\S]{0,520}?)<\/a>/gi)) {
    const tag = m[1] || "";
    const href = attr(tag, "href");
    if (!href) continue;
    const path = href.startsWith("http") ? (href.indexOf(BASE) === 0 ? href.slice(BASE.length) : "") : href;
    if (!path || !detailRe.test(path) || seen.has(path)) continue;
    const name = clean(attr(tag, "title") || (m[2].match(/class="f-bold"[^>]*>([^<]+)</) || [])[1] || m[2]);
    if (!name || name.length < 2 || name.length > 90) continue;
    if (/^(首页|分类|搜索|全部|更多|下一页|上一页|播放|收听|下载|排行|立即播放)$/.test(name)) continue;
    const block = s.slice(Math.max(0, (m.index || 0) - 420), Math.min(s.length, (m.index || 0) + 520));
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
  const cats = catList(await html(CFG.homePath || "/"));
  if (cats.length) catCache = cats;
  return cats;
}

function catLinks() {
  return [];
}

async function bookInfo(path) {
  const page = await html(path);
  const title = clean(
    (page.match(/<title>《(.+?)》/) || [])[1] ||
    (page.match(/<h1[^>]*class="[^"]*style-title[^"]*"[^>]*>([^<]{2,90})<\/h1>/) || [])[1] ||
    (page.match(/<em>([^<]{2,60})<\/em>/) || [])[1] ||
    ""
  );
  const coverBlock = (page.match(/<div class="img-100[^>]*>[\s\S]{0,600}?<\/div>/) || [])[0] || "";
  const cover = imageFrom(coverBlock) || (page.match(/https?:\/\/imagev2\.xmcdn\.com[^\s"'<>]+/i) || [])[0] || imageFrom(page) || "";
  const author = clean((page.match(/作者：<a[^>]*>([^<]{1,40})<\/a>/) || [])[1] || "");
  const anchor = clean(
    (page.match(/播音：<a[^>]*>([^<]{1,40})<\/a>/) || [])[1] ||
    (page.match(/，由<a[^>]*>([^<]{1,40})<\/a>[\s\S]{0,20}播音/) || [])[1] ||
    ""
  );
  const desc = clean((page.match(/<meta\s+name="description"\s+content="([^"]+)"/i) || [])[1] || "");
  const chapters = [];
  const seen = new Set();
  const blocks = [...page.matchAll(/<ul[^>]*class="[^"]*ul-36[^"]*"[^>]*>([\s\S]*?)<\/ul>/gi)].map((m) => m[1]);
  const scopes = blocks.length ? blocks : [page];
  for (const body of scopes) for (const m of body.matchAll(/<a\b([^>]*)>([\s\S]{0,120}?)<\/a>/gi)) {
    const href = attr(m[1] || "", "href");
    if (!href) continue;
    const p = href.startsWith("http") ? (href.indexOf(BASE) === 0 ? href.slice(BASE.length) : "") : href;
    if (!playRe.test(p) || seen.has(p)) continue;
    seen.add(p);
    const name = clean(m[2]);
    if (!name || /^(开始收听|立即播放|播放)$/.test(name)) continue;
    chapters.push({ path: p, name: name });
  }
  return { title: title || "未命名", cover: absolute(cover).replace(/^http:\/\//i, "https://"), anchor: anchor, author: author, type: "", desc: desc, chapters: chapters };
}
function chaptersToTracks(path, info) {
  const albumId = "album:" + path;
  return info.chapters.map((c, i) =>
    makeTrack(c.path, c.name || "第 " + (i + 1) + " 集", {
      album: { id: albumId, name: info.title, imageUrl: info.cover },
      artists: info.anchor ? [{ name: info.anchor, id: "" }] : [],
    })
  );
}

async function audioOf(path) {
  const page = await html(path);
  const now = (page.match(/var\s+now\s*=\s*["']([^"']+)["']/) || [])[1];
  if (now) return { url: absolute(now), referer: BASE + path };
  const audios = [...page.matchAll(/https?:\/\/[^\s"'<>\\]+\.(?:m4a|mp3)(?:\?[^\s"'<>\\]*)?/gi)].map((m) => m[0]);
  const uniq = [];
  for (const a of audios) if (uniq.indexOf(a) < 0) uniq.push(a);
  if (uniq.length) return { url: uniq[0], referer: BASE + path };
  return null;
}

/* ---------------------------------------------------------------- search */

async function searchPage(query, pageNo) {
  const url = "/search.php?searchword=" + encodeURIComponent(query) + (pageNo > 1 ? "&page=" + pageNo : "");
  const page = await html(url);
  const at = page.indexOf('class="row3');
  let scope = page;
  if (at >= 0) {
    const end = page.indexOf("</ul>", at);
    scope = page.slice(at, end > 0 ? end : at + 12000);
  }
  return parseAlbums(scope, 60);
}

export async function search(args) {
  const query = String((args && args.query) || "").trim();
  const kind = (args && args.kind) || "tracks";
  const offset = Math.max(0, Number((args && args.offset) || 0));
  if (kind !== "tracks" && kind !== "track" && kind !== "albums" && kind !== "album") return { tracks: [], albums: [], more: false };
  if (!query) return { tracks: [], albums: [], more: false };
  const per = 16;
  const startPage = Math.floor(offset / per) + 1;
  const local = offset % per;
  const seen = new Set();
  const items = [];
  let pageNo = startPage;
  let lastCount = 0;
  while (items.length < local + 21 && pageNo < startPage + 8) {
    const list = await searchPage(query, pageNo);
    lastCount = list.length;
    for (const a of list) if (!seen.has(a.id)) { seen.add(a.id); items.push(a); }
    if (!list.length) break;
    pageNo++;
  }
  rememberAlbums(items);
  const slice = items.slice(local, local + 20);
  const more = items.length > local + 20 || lastCount >= per;
  if (kind === "albums" || kind === "album") return { albums: slice, more: more };
  const tracks = slice.map((a) => makeTrack(a.id, a.name, { album: { id: a.id, name: a.name, imageUrl: a.imageUrl || "" } }));
  remember(tracks);
  return { tracks: tracks, albums: [], more: more };
}

/* ---------------------------------------------------------------- views */

export async function home() {
  const page = await html(CFG.homePath || "/");
  const list = parseAlbums(page, 40);
  const cats = catList(page);
  if (cats.length) catCache = cats;
  rememberAlbums(list);
  if (!list.length) throw fail("unavailable", "首页没有解析到专辑，站点可能改版");
  return { title: CFG.name, subtitle: CFG.subtitle, sections: [{ title: "热门专辑", albums: list }] };
}

export async function browse(args) {
  const raw = String((args && args.page) || "");
  const cats = await categories();
  const links = cats.map((c) => ({ title: c.name, page: "cat:" + c.prefix + ":" + c.tid + ":1" }));
  if (!raw || raw === "categories") return { title: CFG.name + "分类", sections: [{ title: "分类", links: links }] };
  const m = /^cat:(\/[a-z0-9]+):([0-9]+):([0-9]+)$/.exec(raw);
  if (!m) throw fail("unavailable", "没有这个页面");
  const prefix = m[1], tid = m[2], pageNo = Number(m[3]) || 1;
  const name = (cats.find((c) => c.prefix === prefix && c.tid === tid) || {}).name || "分类";
  const path = pageNo === 1 ? prefix + "/" + tid + ".html" : prefix + "/" + tid + "-" + pageNo + ".html";
  const pageHtml = await html(path);
  const at = pageHtml.indexOf('class="row3');
  let scope = pageHtml;
  if (at >= 0) {
    const end = pageHtml.indexOf("</ul>", at);
    scope = pageHtml.slice(at, end > 0 ? end : at + 8000);
  }
  const list = parseAlbums(scope, 40);
  rememberAlbums(list);
  const next = pageNo < 40 && list.length >= 10 ? [{ title: "下一页", page: "cat:" + prefix + ":" + tid + ":" + (pageNo + 1) }] : [];
  return {
    title: name,
    subtitle: CFG.name + " · 第 " + pageNo + " 页",
    sections: [{ title: name, albums: list }].concat(next.length ? [{ title: "更多", links: next }] : []),
  };
}

export async function album(args) {
  const raw = String((args && args.id) || "");
  const key = albumPathOf(raw);
  if (!key) throw fail("invalid", "没有这本专辑");
  const info = await bookInfo(key);
  const tracks = chaptersToTracks(key, info);
  remember(tracks);
  const notes = [
    info.anchor ? "播讲：" + info.anchor : "",
    info.author ? "作者：" + info.author : "",
    info.chapters.length ? "共 " + info.chapters.length + " 集" : "",
  ].filter(Boolean).join(" · ");
  rememberAlbums([{ id: "album:" + key, name: info.title, imageUrl: info.cover || "", path: key }]);
  return {
    album: {
      id: "album:" + key,
      name: info.title,
      imageUrl: info.cover || undefined,
      artists: info.anchor ? [{ name: info.anchor }] : undefined,
      description: [info.desc, notes].filter(Boolean).join("\n"),
    },
    tracks: tracks,
  };
}

export async function stream(args) {
  const raw = String((args && args.id) || "");
  let path = raw.startsWith("album:") ? raw.slice(6) : raw;
  if (!path.startsWith("/")) {
    const a = albumBy(raw);
    if (a) path = a.path;
  }
  if (!path.startsWith("/")) {
    const t = trackBy(raw);
    if (t) path = t.id;
  }
  if (!path.startsWith("/")) throw fail("invalid", "没有这一集");
  let target = path;
  if (!playRe.test(path)) {
    const info = await bookInfo(path);
    if (!info.chapters.length) throw fail("unavailable", "这本书没有可播的章节");
    target = info.chapters[0].path;
  }
  const audio = await audioOf(target);
  if (!audio) throw fail("unavailable", "播放页里没有找到音频地址");
  return {
    url: audio.url,
    type: /\.mp3(?:$|\?)/i.test(audio.url) ? "mp3" : "m4a",
    headers: { referer: audio.referer, "user-agent": UA },
    title: (trackBy(raw) || albumBy(raw) || {}).name || "",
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
