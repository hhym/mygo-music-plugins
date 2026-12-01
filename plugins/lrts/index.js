// 懒人听书（lanrentingshu.com）—— MyGo Music 插件
//
// 站点是 Nuxt/Vue 单页应用，数据都在同域 /api/ 下。一本书是一个 album，
// 一集是一个 track；track id 里带齐取直链要用的 bookId / resId / tmeId / section，
// 这样应用重启后也能直接播放，不依赖内存里的映射表。
//
// 登录：不拉起站点自己的登录弹窗，直接走微信开放平台的扫码登录协议：
//   1. POST /api/user/thirdPartyOAuthAuthorizeUrl 拿微信 authorizeUrl；
//   2. 打开 authorizeUrl，从 HTML 里取 uuid，用 host.signInPrompt 显示
//      https://open.weixin.qq.com/connect/confirm?uuid=<uuid> 的二维码；
//   3. 轮询 long.open.weixin.qq.com/connect/l/qrconnect 等 wx_code；
//   4. 把 code 交给 /api/user/thirdPartyOAuthLogin，读响应的 Set-Cookie 存下来。
//
// 注意：播放接口未登录会回 status 485，搜索同样；分类和详情是公开的。

const SITE = {
  base: "https://www.lanrentingshu.com",
  name: "懒人听书",
};

const BASE = SITE.base;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const t = (s) => (typeof host !== "undefined" && host.t ? host.t(s) : s);

class PluginError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const fail = (code, message) => new PluginError(code, message);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 登录态 ---------------- */

const COOKIE_KEY = "cookie";
let cookieMemo;
let skipSetting = false;

function cookieOf() {
  if (cookieMemo === undefined) {
    let stored = "";
    try {
      stored = typeof host !== "undefined" && host.storage ? host.storage.get(COOKIE_KEY) || "" : "";
    } catch {
      stored = "";
    }
    stored = String(stored).trim();
    if (!stored && !skipSetting && typeof host !== "undefined" && host.setting) {
      stored = String(host.setting("cookie") || "").trim();
    }
    cookieMemo = stored;
  }
  return cookieMemo;
}

function saveCookie(cookie) {
  cookieMemo = String(cookie || "").trim();
  skipSetting = false;
  if (!cookieMemo) return;
  try {
    if (typeof host !== "undefined" && host.storage) host.storage.set(COOKIE_KEY, cookieMemo);
  } catch {
    // 存不下就只留着本次会话的
  }
}

function clearCookie() {
  cookieMemo = "";
  try {
    if (typeof host !== "undefined" && host.storage) host.storage.remove(COOKIE_KEY);
  } catch {
    // 本来就没有
  }
}

/* ---------------- JSON / 请求 ---------------- */

// 章节 id、tmeId 有十六七位，超过 Number 安全范围；先把长整数包成字符串再解析。
function parseJson(text) {
  const fixed = String(text).replace(
    /("(?:id|sectionId|bookId|tmeId|entityId|baseEntityId|albumId|ablumnId|userId|resId)"\s*:\s*)(\d{16,})/g,
    '$1"$2"'
  );
  try {
    return JSON.parse(fixed);
  } catch {
    return JSON.parse(String(text));
  }
}

function buildUrl(path, params = {}) {
  const url = new URL(path.startsWith("http") ? path : BASE + path);
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === "") continue;
    url.searchParams.set(k, String(v));
  }
  return url.toString();
}

async function request(path, opts = {}) {
  const method = String(opts.method || "GET").toUpperCase();
  const url = buildUrl(path, opts.params || {});
  const headers = {
    "user-agent": UA,
    accept: "application/json, text/plain, */*",
    referer: BASE + "/",
    origin: BASE,
  };
  if (opts.body !== undefined) headers["content-type"] = "application/json;charset=UTF-8";
  const cookie = opts.cookie !== undefined ? String(opts.cookie || "") : cookieOf();
  if (cookie) headers.cookie = cookie;

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      redirect: opts.redirect || "follow",
    });
  } catch (e) {
    const detail = e && (e.message || (e.cause && e.cause.message) || String(e));
    throw fail("network", t("连不上懒人听书") + (detail ? `（${detail}）` : ""));
  }

  let text = "";
  try {
    text = await res.text();
  } catch {
    text = "";
  }
  let body = null;
  if (text) {
    try {
      body = parseJson(text);
    } catch {
      body = null;
    }
  }
  return { res, text, body };
}

async function api(path, params = {}, opts = {}) {
  const { res, body } = await request(path, { ...opts, params });
  const status = body && (body.status !== undefined ? Number(body.status) : body.apiStatus !== undefined ? Number(body.apiStatus) : 0);
  const msg = (body && body.msg) || "";

  if (res.status === 401) throw fail("signIn", t("需要登录，请在账号里用微信扫码登录"));
  if (!res.ok) throw fail("http", t("站点返回了 ") + res.status);
  if (!body) throw fail("http", t("站点返回的不是能读的数据"));

  if (status === 9999 || status === 485) {
    throw fail("signIn", msg || t("你好，需要登录才能继续使用此功能"));
  }
  if (status !== 0 && String(body.status) !== "success") {
    throw fail("unavailable", msg || t("站点没给数据"));
  }
  return body.data !== undefined && body.data !== null ? body.data : body;
}

/* ---------------- 字段映射 ---------------- */

function namesOf(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .map((x) => (typeof x === "string" ? x : x && (x.nickName || x.name)))
      .filter(Boolean)
      .map((name) => ({ name: String(name) }));
  }
  return String(value)
    .split(/[，,、/]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => ({ name }));
}

function hoursText(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return "";
  const h = Math.floor(n / 3600);
  const m = Math.round((n % 3600) / 60);
  if (h <= 0) return `${m} ${t("分钟")}`;
  return m ? `${h} ${t("小时")} ${m} ${t("分钟")}` : `${h} ${t("小时")}`;
}

function albumOf(book) {
  if (!book) return null;
  const id = book.entityId || book.baseEntityId || book.id || book.bookId;
  if (!id) return null;
  const name = book.realName || book.name || book.bookName || book.shortName || `${t("书籍")} ${id}`;
  const imageUrl = book.bestCover || book.cover || book.coverLarge || book.imageUrl || undefined;
  const artists = namesOf(book.announcer || book.authors || book.users || book.author);
  const parts = [];
  if (book.type || book.typeName) parts.push(book.type || book.typeName);
  if (book.sections) parts.push(`${book.sections} ${t("集")}`);
  if (book.length) parts.push(`${t("共")} ${hoursText(book.length)}`);
  if (book.score) parts.push(`${t("评分")} ${book.score}`);
  if (book.listpos) parts.push(`${t("上次收听到第")} ${book.listpos} ${t("集")}`);
  if (book.recReason || book.shortRecReason) parts.push(book.recReason || book.shortRecReason);
  const description = parts.filter(Boolean).join(" · ") || undefined;
  return {
    id: String(id),
    name: String(name),
    imageUrl,
    artists: artists.length ? artists : [{ name: t("懒人听书") }],
    description,
    notes: book.desc || book.description || undefined,
  };
}

function albumOfMany(list) {
  return (Array.isArray(list) ? list : []).map(albumOf).filter(Boolean);
}

/* ---------------- 首页 ---------------- */

const CATEGORIES = [
  ["1", "有声小说"],
  ["3", "相声评书"],
  ["4", "曲艺戏曲"],
  ["6", "儿童"],
  ["78", "文学"],
  ["79", "成功"],
  ["80", "人文"],
  ["1019", "生活"],
  ["3085", "财经"],
  ["3086", "健康"],
  ["9049", "历史"],
];

const RANKS = [
  { key: "hot", name: "热播榜", rankId: 75, desc: "根据每日完播量综合排序" },
  { key: "new", name: "新书榜", rankId: 738, desc: "根据新书完播量综合排序" },
  { key: "search", name: "热搜榜", rankId: 77, desc: "根据近期搜索次数综合排序" },
  { key: "good", name: "好评榜", rankId: 76, desc: "根据近期评论率综合排序" },
  { key: "collect", name: "收藏榜", rankId: 14479, desc: "根据收藏数与收藏涨幅综合排序" },
  { key: "finish", name: "完结榜", rankId: 739, desc: "根据完结内容完播综合排序" },
  { key: "free", name: "免费榜", rankId: 14481, desc: "根据免费用户完播综合排序" },
  { key: "vip", name: "会员榜", rankId: 740, desc: "根据会员用户完播综合排序" },
];

function deviceId() {
  return String(Math.floor(10000000000 + Math.random() * 89999999999));
}

export async function home() {
  const data = await api("/api/home/webHomePage", { deviceId: deviceId() }).catch(() => null);
  const list = (data && data.recommendEntityList) || [];
  const albums = list.map((item) => albumOf(item.bookAlbum || item.book || item)).filter(Boolean);

  const sections = [];
  if (albums.length) sections.push({ title: t("为你推荐"), albums });
  sections.push({
    title: t("分类"),
    links: CATEGORIES.map(([id, name]) => ({ title: t(name), page: `cat:${id}` })),
  });
  return { title: SITE.name, sections };
}

/* ---------------- 分类 ---------------- */

const PAGE_SIZE = 20;

async function booksOfIds(ids) {
  if (!ids.length) return [];
  const raw = JSON.stringify(ids);
  const data = await api("/api/category/getResourceList", {
    entityType: 0,
    entityId: 0,
    pageNum: 0,
    dsize: PAGE_SIZE,
    labelIds: "",
    showFilters: 0,
    bookIds: raw,
  });
  return albumOfMany((data && (data.books || data.list)) || []);
}

async function categoryPage(catId, page = 1) {
  const cat = CATEGORIES.find(([id]) => String(id) === String(catId));
  const pageNum = Math.max(1, Number(page) || 1);
  const data = await api("/api/category/getResourceList", {
    entityType: 1,
    entityId: catId,
    pageNum,
    dsize: PAGE_SIZE,
    labelIds: 10001,
    showFilters: 0,
  });
  const ids = (data && data.bookIds) || [];
  const first = ids.slice(0, PAGE_SIZE);
  const albums = await booksOfIds(first).catch(async () => {
    // 批量接口偶尔抽风，退化成逐本取详情（最多 20 次，仍比整页空白好）。
    const results = await Promise.all(
      first.map((id) =>
        api("/api/book/detail", { id, type: 1 })
          .then((d) => albumOf(d && d.detail))
          .catch(() => null)
      )
    );
    return results.filter(Boolean);
  });
  const total = Number(data && data.bookCount) || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return {
    title: t(cat ? cat[1] : "分类"),
    subtitle: [`${pageNum}/${pages}`, total ? `${total} ${t("本")}` : ""].filter(Boolean).join(" · "),
    sections: [
      {
        title: t(cat ? cat[1] : "分类"),
        albums,
        morePage: pageNum < pages ? `cat:${catId}:${pageNum + 1}` : undefined,
      },
    ],
  };
}

function requireLogin(message) {
  if (!cookieOf()) throw fail("signIn", message);
}

async function rankPage(key) {
  const rank = RANKS.find((item) => item.key === key);
  if (!rank) throw fail("notfound", t("没有这个榜单"));
  const data = await api("/api/ranking/resList", {
    rankId: rank.rankId,
    rangeType: 0,
    pageSize: 100,
  });
  const list = (data && data.list) || [];
  const albums = list
    .map((item, index) => {
      const album = albumOf(item);
      if (!album) return null;
      return {
        ...album,
        description: [`No.${index + 1}`, album.description].filter(Boolean).join(" · "),
      };
    })
    .filter(Boolean);
  return {
    title: t(rank.name),
    subtitle: t(rank.desc),
    sections: [
      {
        title: t(rank.name),
        albums,
        empty: albums.length ? undefined : t("这个榜单暂时没有内容"),
      },
    ],
  };
}

async function collectionPage() {
  requireLogin(t("收藏要登录才看得到，请在账号里用微信扫码登录"));
  const data = await api(
    "/api/collection/getCollectionBooks",
    {},
    { method: "POST", body: { ids: "0" } }
  );
  const list =
    (data && (data.list || data.books)) ||
    (Array.isArray(data) ? data : []);
  // 节目/专辑暂未接入详情，收藏里先只展示书籍，避免点进去取不到目录。
  const albums = albumOfMany(list.filter((item) => Number(item.entityType) !== 2));
  return {
    title: t("我的收藏"),
    subtitle: albums.length ? `${albums.length} ${t("本")}` : undefined,
    sections: [
      {
        title: t("我的收藏"),
        albums,
        empty: albums.length ? undefined : t("还没有收藏，去首页收藏一本"),
      },
    ],
  };
}

async function recentPage() {
  requireLogin(t("收听记录要登录才看得到，请在账号里用微信扫码登录"));
  const data = await api("/api/collection/getRecentListenBooks", { srcType: 101 });
  const list =
    (data && (data.list || (data.data && data.data.list))) ||
    (Array.isArray(data) ? data : []);
  const albums = albumOfMany(list.filter((item) => Number(item.entityType) !== 2));
  return {
    title: t("收听记录"),
    subtitle: albums.length ? `${albums.length} ${t("本")}` : undefined,
    sections: [
      {
        title: t("收听记录"),
        albums,
        empty: albums.length ? undefined : t("还没有收听记录，先去首页听一本"),
      },
    ],
  };
}

export async function browse({ page }) {
  const p = String(page || "home").trim();

  if (p === "cats" || p === "categories") {
    return {
      title: t("分类"),
      sections: [
        {
          title: t("全部分类"),
          links: CATEGORIES.map(([id, name]) => ({ title: t(name), page: `cat:${id}` })),
        },
      ],
    };
  }

  if (p === "rank" || p === "ranking") {
    return {
      title: t("排行榜"),
      sections: [
        {
          title: t("排行榜"),
          links: RANKS.map((rank) => ({ title: t(rank.name), page: `rank:${rank.key}` })),
        },
      ],
    };
  }

  const rank = /^rank:([a-z]+)$/.exec(p);
  if (rank) return rankPage(rank[1]);

  if (p === "collect" || p === "favorites") return collectionPage();
  if (p === "listen" || p === "history") return recentPage();

  const cat = /^cat:(\d+)(?::(\d+))?$/.exec(p);
  if (cat) return categoryPage(cat[1], Number(cat[2] || 1));

  if (p === "home") return home();
  throw fail("notfound", t("没有这个页面"));
}

/* ---------------- 书籍详情 ---------------- */

async function chapterPage(bookId, page) {
  // 这个接口的后端缓存有点飘：同一页会间歇回 500 Server Internal Error，
  // 换 isUp（0/2 两套缓存）再试通常就正常了。
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const data = await api("/api/book/resource", {
        bookId,
        pageNum: page,
        pageSize: 50,
        sortType: 0,
        isUp: attempt % 2 ? 2 : 0,
      });
      if (data && Array.isArray(data.list)) return data;
    } catch (e) {
      if (e && e.code === "signIn") throw e;
    }
    await sleep(500 + attempt * 250);
  }
  return null;
}

async function chaptersOf(bookId, total) {
  const out = [];
  const seen = new Set();
  const missing = [];
  let sections = Number(total) || 0;
  let maxPages = sections ? Math.min(80, Math.ceil(sections / 50)) : 40;
  let page = 1;

  const take = (data) => {
    sections = Number(data.sections) || sections;
    if (sections) maxPages = Math.min(80, Math.ceil(sections / 50));
    for (const chapter of data.list || []) {
      const key = String(chapter.sectionId || chapter.id || chapter.section);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(chapter);
    }
  };

  while (page <= maxPages) {
    const data = await chapterPage(bookId, page);
    if (data) take(data);
    else missing.push(page);
    page += 1;
  }

  // 第一遍没拿到的页，等一会儿再从两套缓存各补一轮；补不齐也不阻塞已拿到的目录。
  for (let round = 0; round < 2 && missing.length && (sections ? out.length < sections : true); round += 1) {
    await sleep(1200);
    for (let i = missing.length - 1; i >= 0; i -= 1) {
      const data = await chapterPage(bookId, missing[i]);
      if (!data) continue;
      take(data);
      missing.splice(i, 1);
    }
  }

  out.sort((a, b) => Number(a.section || 0) - Number(b.section || 0));
  return out;
}

function trackOf(bookId, chapter) {
  const resId = chapter.sectionId || chapter.id;
  const trackId = chapter.tmeId || chapter.id;
  const section = chapter.section || 0;
  return {
    // b:bookId:resId:tmeId:section —— stream 只拿 id，所以把直链参数都塞进来。
    id: `b:${bookId}:${resId}:${trackId}:${section}`,
    name: chapter.name || `${t("第")} ${section} ${t("集")}`,
    artists: [],
    album: { id: String(bookId) },
    duration: Number(chapter.length) > 0 ? Math.round(Number(chapter.length) * 1000) : 0,
    url: `${BASE}/book/${bookId}`,
  };
}

export async function album({ id }) {
  const raw = String(id || "").replace(/^b:/, "").replace(/^a:/, "");
  if (!/^\d+$/.test(raw)) throw fail("notfound", t("这本书不存在"));

  const detail = await api("/api/book/detail", { id: raw, type: 1 });
  const book = detail && detail.detail;
  if (!book) throw fail("notfound", t("这本书不存在"));

  const albumInfo = albumOf(book);
  const chapters = await chaptersOf(raw, book.sections);
  if (!chapters.length) throw fail("unavailable", t("这本书还没有上线的章节"));

  const tracks = chapters.map((chapter) => {
    const track = trackOf(raw, chapter);
    track.artists = albumInfo.artists;
    track.album = { id: albumInfo.id, name: albumInfo.name, imageUrl: albumInfo.imageUrl, artists: albumInfo.artists };
    return track;
  });
  return { album: albumInfo, tracks };
}

/* ---------------- 播放 ---------------- */

export async function stream({ id }) {
  const raw = String(id || "").trim();
  const parts = raw.split(":");
  if (parts[0] !== "b" || parts.length < 5) throw fail("notfound", t("这一集不存在"));
  const [, bookId, resId, trackId, section] = parts;
  if (!/^\d+$/.test(bookId) || !/^\d+$/.test(resId)) throw fail("notfound", t("这一集不存在"));
  if (!cookieOf()) throw fail("signIn", t("这一集要登录才能听，请在账号里用微信扫码登录"));

  const data = await api("/api/gateway/getListenPath", {
    entityType: 1,
    entityId: bookId,
    trackId,
    section,
    resId,
    opType: 0,
    quality: 1,
  });
  const url = String(
    (data && (data.path || data.listenPath || data.playUrl || data.url || data.audioUrl)) || ""
  ).trim();
  if (!url) throw fail("unavailable", t("这一集没有可播放的地址"));

  const ext = (url.match(/\.(m4a|mp3|aac|flac|m4b|ogg|wav)(?:\?|$)/i) || [])[1] || "";
  const headers = { "user-agent": UA, referer: BASE + "/" };
  // 有些直链会校验登录态；带上 Cookie 比不带稳，CDN 不认也不会因此报错。
  if (cookieOf()) headers.cookie = cookieOf();
  return { url, type: ext ? ext.toLowerCase() : "mp3", headers };
}

/* ---------------- 搜索 ---------------- */

function searchAlbums(body) {
  const data = (body && (body.data !== undefined && body.data !== null ? body.data : body)) || {};
  const list =
    data.bookAlbums ||
    data.books ||
    data.list ||
    data.albums ||
    (data.modules && data.modules.bookAlbum && data.modules.bookAlbum.bookAlbums) ||
    [];
  return Array.isArray(list) ? list : [];
}

export async function search({ query, kind, offset }) {
  const q = String(query || "").trim();
  if (!q) return { albums: [], more: false };
  if (kind && kind !== "albums") return { [kind]: [], more: false };
  if (!cookieOf()) throw fail("signIn", t("搜索要登录，请在账号里用微信扫码登录"));

  const pageNum = Math.floor(Number(offset || 0) / PAGE_SIZE) + 1;
  let list = [];
  try {
    const data = await api("/api/search/searchBookAlbum", {
      keyword: q,
      searchId: "",
      sort: 1,
      pageNum,
      pageSize: PAGE_SIZE,
      referId: "",
    });
    list = searchAlbums(data);
  } catch (e) {
    if (e && (e.code === "signIn" || e.code === "network")) throw e;
    list = [];
  }

  // searchBookAlbum 偶尔只认带 searchId 的翻页参数；第一页退回站点的综合搜索。
  if (!list.length && pageNum === 1) {
    try {
      const data = await api("/api/search/searchAll", { keyword: q, pageId: "g1" });
      list = searchAlbums(data);
    } catch (e) {
      if (e && (e.code === "signIn" || e.code === "network")) throw e;
    }
  }

  const albums = list
    .map((item) => albumOf(item.bookAlbum || item))
    .filter(Boolean);
  return { albums, more: list.length >= PAGE_SIZE };
}

/* ---------------- 微信扫码登录 ---------------- */

function cookiePairs(res) {
  let arr = [];
  try {
    if (res.headers && typeof res.headers.getSetCookie === "function") {
      arr = res.headers.getSetCookie() || [];
    }
  } catch {
    arr = [];
  }
  if (!arr.length) {
    const raw = res.headers && res.headers.get ? res.headers.get("set-cookie") || "" : "";
    if (raw) {
      // Expires 里有逗号，按“逗号后面紧跟 name=”来拆，避免把一条 Cookie 拆碎。
      arr = String(raw).split(/,(?=\s*[A-Za-z0-9_.-]+=)/);
    }
  }
  return arr
    .map((line) => String(line).split(";")[0].trim())
    .filter((pair) => /^[^=]+=[^=;]*$/.test(pair));
}

function mergeCookies(base, extra) {
  const map = new Map();
  for (const part of String(base || "").split(";")) {
    const pair = part.trim();
    if (!pair) continue;
    const eq = pair.indexOf("=");
    if (eq > 0) map.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  for (const pair of extra) {
    const eq = pair.indexOf("=");
    if (eq > 0) map.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function meOf(data) {
  const root = (data && (data.userInfo || data.user)) || data || {};
  const name = root.nickName || root.nickname || root.userName || root.name || "";
  const imageUrl =
    root.cover || root.avatar || root.headImg || root.portrait || root.headUrl || undefined;
  const id = root.userId || root.userid || root.id || "me";
  return {
    id: String(id),
    name: String(name || t("懒人听书账号")),
    imageUrl,
  };
}

async function meOfCookie(cookie) {
  if (!cookie) return null;
  try {
    const data = await api("/api/user/getUserInfo", {}, { cookie });
    return meOf(data);
  } catch (e) {
    if (e && (e.code === "signIn" || e.code === "http")) return null;
    throw e;
  }
}

async function wxPoll(uuid, qr) {
  let last = "";
  const deadline = Date.now() + 5 * 60 * 1000;
  let scanned = false;

  while (Date.now() < deadline) {
    const url =
      `https://long.open.weixin.qq.com/connect/l/qrconnect?uuid=${encodeURIComponent(uuid)}` +
      (last ? `&last=${encodeURIComponent(last)}` : "") +
      `&_=${Date.now()}`;
    let text = "";
    try {
      const res = await fetch(url, {
        headers: {
          "user-agent": UA,
          referer: "https://open.weixin.qq.com/",
          accept: "*/*",
        },
        redirect: "follow",
      });
      text = await res.text();
    } catch {
      await sleep(1500);
      continue;
    }

    const errcode = Number((text.match(/wx_errcode\s*=\s*(\d+)/) || [])[1]);
    const code = (text.match(/wx_code\s*=\s*['"]([^'"]*)['"]/) || [])[1] || "";

    if (errcode === 405 && code) return code;
    if (errcode === 404) {
      last = "404";
      if (!scanned) {
        scanned = true;
        host.signInPrompt({
          qr,
          text: t("已扫描，请在微信里点“确认登录”"),
        });
      }
      continue;
    }
    if (errcode === 403) throw fail("signIn", t("微信里取消了登录，请重新扫码"));
    if (errcode === 402) throw fail("signIn", t("二维码已过期，请重新扫码"));
    if (errcode === 500) throw fail("signIn", t("微信登录失败，请稍后再试"));
    // 408：还没扫，继续等。长轮询本身约 15 秒才回，这里只补一点间隔。
    last = "";
    await sleep(800);
  }
  throw fail("signIn", t("等太久没扫，请重新点登录"));
}

async function wechatLogin() {
  if (typeof host === "undefined" || !host.signInPrompt) {
    throw fail("setup", t("当前应用不支持应用内扫码，请升级 MyGo Music"));
  }

  const authData = await api(
    "/api/user/thirdPartyOAuthAuthorizeUrl",
    {},
    {
      method: "POST",
      body: { scene: "web", thirdType: 3, backUrl: BASE + "/" },
    }
  );
  const authorizeUrl = String((authData && (authData.authorizeUrl || authData.url)) || "");
  if (!authorizeUrl) throw fail("signIn", t("站点没给微信登录地址"));

  let html = "";
  try {
    const res = await fetch(authorizeUrl, {
      headers: {
        "user-agent": UA,
        referer: BASE + "/",
        accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
    });
    html = await res.text();
  } catch (e) {
    throw fail("network", t("打开微信登录页失败") + `（${e.message || e}）`);
  }

  const uuid = (html.match(/uuid=([A-Za-z0-9_-]{10,})/) || [])[1] || "";
  if (!uuid) throw fail("signIn", t("微信登录页里没找到二维码参数"));

  const qr = `https://open.weixin.qq.com/connect/confirm?uuid=${uuid}`;
  host.signInPrompt({
    qr,
    text: t("用微信扫一扫，扫完在手机里点“确认登录”"),
  });

  const code = await wxPoll(uuid, qr);
  if (!code) throw fail("signIn", t("微信没有返回授权码，请重试"));

  const { res, body } = await request("/api/user/thirdPartyOAuthLogin", {
    method: "POST",
    body: { scene: "web", thirdType: 3, code },
  });
  const status = body && (body.status !== undefined ? Number(body.status) : 0);
  if (status === 9999 || status === 485) {
    throw fail("signIn", (body && body.msg) || t("站点没认这次微信登录，请重试"));
  }
  if (!res.ok) throw fail("http", t("站点返回了 ") + res.status);

  let cookie = mergeCookies("", cookiePairs(res));
  // 少数情况下服务端不种 Cookie，而是把 token 放在响应体里。
  if (!cookie && body && body.data) {
    const token = body.data.token || body.data.accessToken || body.data.sessionId;
    if (token) cookie = `token=${token}`;
  }
  if (!cookie) throw fail("signIn", t("登录成功了，但站点没有下发 Cookie，请再试一次"));

  const me = await meOfCookie(cookie);
  if (!me) throw fail("signIn", t("扫码完成了但站点没认这个登录，请再试一次"));

  saveCookie(cookie);
  host.signInPrompt({ text: t("登录成功") });
  return me;
}

export async function signIn() {
  const existing = cookieOf();
  if (existing) {
    const me = await meOfCookie(existing);
    if (me) {
      saveCookie(existing);
      return me;
    }
    clearCookie();
    skipSetting = true;
  }
  return wechatLogin();
}

export async function account() {
  const cookie = cookieOf();
  if (!cookie) return null;
  const me = await meOfCookie(cookie);
  if (!me) {
    clearCookie();
    return null;
  }
  saveCookie(cookie);
  return me;
}

export function signOut() {
  const cookie = cookieOf();
  if (cookie) {
    request("/api/user/logout", { cookie }).catch(() => null);
  }
  clearCookie();
  skipSetting = true;
}
