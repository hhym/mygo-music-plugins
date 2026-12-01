// 天方听书（tingbook.com）—— 阅文集团的有声书站，前端是 Vue 单页应用，
// 所有数据都来自同站的 /api/ 接口（见 README 的接口表）。
//
//   首页       getFrontCoverRecommend（三块编辑推荐）、getFrontRank（新书榜）、getFrontCategories
//   分类       getAudioBooksByCategory（categoryId + subCategoryId 两级）
//   书籍       getAudioBookDetailByBookId + getChapterByBookId 分页取目录
//   播放       getAudioByChapter 给 cosUrl，这一集要登录态（Cookie）才给
//   搜索       relevantSearch（站点自己的搜索，最近常 500）
//
// 一本书是一个 album，一集是一个 track，track 的 id 就是 chapterId。
// 时长站点直接给了（audioDuration，秒），不用自己量。
//
// 登录走应用内嵌的网页：passport.yuewen.com 的扫码页，微信扫完回跳到
// www.tingbook.com/api/user/login，站点在这一步种下 ywkey，插件拿到 Cookie 头存起来，
// 之后每次 /api/ 请求都带上它。

const SITE = {
  base: "https://www.tingbook.com",
  name: "天方听书",
};

const BASE = SITE.base;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const t = (s) => (typeof host !== "undefined" && host.t ? host.t(s) : s);
const lang = () => (typeof host !== "undefined" && host.language ? host.language() : "zh-CN");

class PluginError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const fail = (code, message) => new PluginError(code, message);

/* ---------------- 登录态 ---------------- */

const COOKIE_KEY = "cookie";
let cookieMemo;
// 登出之后，设置里那条第 Cookie 也别再捡回来用（下次启动应用会重置）。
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

/* ---------------- 取数 ---------------- */

// chapterId / bookId 有十七位，超过 Number 的安全范围，直接 JSON.parse 会把末几位改掉，
// 所以先把这些键的长整数包成字符串再解析。
function parseJson(text) {
  const fixed = String(text).replace(
    /("(?:id|chapterId|bookId|lastChapterId|dubActorId)"\s*:\s*)(\d{16,})/g,
    '$1"$2"'
  );
  return JSON.parse(fixed);
}

async function api(path, params = {}, opts = {}) {
  const url = new URL(path.startsWith("http") ? path : BASE + path);
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === "") continue;
    url.searchParams.set(k, String(v));
  }
  const headers = { "user-agent": UA, referer: BASE + "/", accept: "application/json" };
  // opts.cookie：这一趟用指定的 Cookie（校验设置里贴的那条时用），不读本机存的。
  const cookie = opts.noAuth ? "" : opts.cookie !== undefined ? String(opts.cookie || "") : cookieOf();
  if (cookie) headers.cookie = cookie;

  let res;
  try {
    res = await fetch(url.toString(), { headers });
  } catch (e) {
    const detail = e && (e.message || (e.cause && e.cause.message) || String(e));
    throw fail("network", t("连不上天方听书") + (detail ? `（${detail}）` : ""));
  }

  if (res.status === 401) throw fail("signIn", t("这一集要登录才能听，请在账号里用微信扫码登录"));
  if (!res.ok) throw fail("http", t("站点返回了 ") + res.status);

  const text = await res.text();
  let body;
  try {
    body = parseJson(text);
  } catch {
    throw fail("http", t("站点返回的不是能读的数据"));
  }
  if (body && body.code === 401) throw fail("signIn", t("这一集要登录才能听，请在账号里用微信扫码登录"));
  // soft：页面本来就可以是空的（书架没收藏时站点回 20002「找不到有效书籍」），这种不算错。
  if (opts.soft && body && body.code !== 200) return null;
  if (!body || body.code !== 200) throw fail("unavailable", (body && body.msg) || t("站点没给数据"));
  return body.data;
}

/* ---------------- 字段映射 ---------------- */

const subNames = (book) => (book.category?.subCategories || []).map((c) => c.name).filter(Boolean);

function albumOf(book) {
  if (!book) return null;
  const artists = book.dubActor?.name ? [{ name: book.dubActor.name }] : [];
  const parts = [book.category?.name, ...subNames(book)].filter(Boolean);
  if (book.dubActor?.name) parts.push(`${t("播音")} ${book.dubActor.name}`);
  if (book.chapterCount) parts.push(`${book.chapterCount} ${t("集")}`);
  if (book.totalAudioTime) parts.push(`${t("共")} ${hoursText(book.totalAudioTime)}`);
  return {
    id: String(book.bookId),
    name: book.title || t("没有书名"),
    imageUrl: book.cover || undefined,
    artists,
    description: parts.join(" · "),
    notes: book.description || undefined,
  };
}

function hoursText(seconds) {
  const h = Number(seconds) / 3600;
  if (!Number.isFinite(h) || h <= 0) return "";
  if (h < 1) return `${Math.round(Number(seconds) / 60)} ${t("分钟")}`;
  return `${h >= 10 ? Math.round(h) : Math.round(h * 10) / 10} ${t("小时")}`;
}

const albumOfMany = (list) => (list || []).map(albumOf).filter(Boolean);

/* ---------------- 首页 ---------------- */

const RANK_TITLES = { 1: "新书榜", 2: "畅销榜", 3: "口碑榜" };

async function categories() {
  const data = await api("/api/front/getFrontCategories");
  return Array.isArray(data) ? data : [];
}

function categoryLinks(cats, parentId) {
  if (parentId) {
    const parent = cats.find((c) => Number(c.categoryId) === Number(parentId));
    return (parent?.subCategories || []).map((sub) => ({
      title: sub.name,
      page: `category:${parentId}:${sub.categoryId}`,
      subtitle: parent.name,
    }));
  }
  return cats.map((c) => ({
    title: c.name,
    page: `cat:${c.categoryId}`,
    subtitle: `${(c.subCategories || []).length} ${t("个分类")}`,
  }));
}

export async function home() {
  const cats = await categories();
  const [cover1, cover2, cover3, rank] = await Promise.all([
    api("/api/front/getFrontCoverRecommend", { type: 1 }).catch(() => null),
    api("/api/front/getFrontCoverRecommend", { type: 2 }).catch(() => null),
    api("/api/front/getFrontCoverRecommend", { type: 3 }).catch(() => null),
    api("/api/front/getFrontRank", { type: 1, pageIndex: 0 }).catch(() => null),
  ]);

  const sections = [];
  const rec = albumOfMany(cover1?.bookInfo);
  if (rec.length) sections.push({ title: t("编辑推荐"), albums: rec });

  const fresh = albumOfMany(rank?.rank);
  if (fresh.length) sections.push({ title: t("新书榜"), albums: fresh, morePage: "rank:1" });

  for (const [i, cover] of [cover2, cover3].entries()) {
    const list = albumOfMany(cover?.bookInfo);
    if (!list.length) continue;
    sections.push({
      title: cover?.category?.name || (i === 0 ? t("猜你喜欢") : t("大家都在听")),
      albums: list,
    });
  }

  sections.push({ title: t("分类"), links: categoryLinks(cats) });
  return { title: SITE.name, sections };
}

/* ---------------- 分页浏览 ---------------- */

const PAGE_SIZE = 20;

async function categoryPage(parentId, subId, page = 1) {
  const data = await api("/api/book/getAudioBooksByCategory", {
    categoryId: parentId,
    subCategoryId: subId,
    pageSize: PAGE_SIZE,
    pageIndex: page,
  });
  const total = Number(data?.total) || 0;
  const albums = albumOfMany(data?.bookInfo);
  const cats = await categories().catch(() => []);
  const parent = cats.find((c) => Number(c.categoryId) === Number(parentId));
  const sub = (parent?.subCategories || []).find((c) => Number(c.categoryId) === Number(subId));
  const pages = Math.ceil(total / PAGE_SIZE);
  return {
    title: sub?.name || t("分类"),
    subtitle: [parent?.name, `${page}/${pages || 1}`, `${total} ${t("本")}`].filter(Boolean).join(" · "),
    sections: [
      {
        title: sub?.name || t("分类"),
        albums,
        morePage: page < pages ? `category:${parentId}:${subId}:${page + 1}` : undefined,
      },
    ],
  };
}

async function rankPage(type = 1, pageIndex = 0) {
  const data = await api("/api/front/getFrontRank", { type, pageIndex });
  const albums = albumOfMany(data?.rank);
  return {
    title: t(RANK_TITLES[type] || "榜单"),
    subtitle: pageIndex ? `${t("第")} ${pageIndex + 1} ${t("页")}` : undefined,
    sections: [
      {
        title: t(RANK_TITLES[type] || "榜单"),
        albums,
        morePage: data?.hasMore ? `rank:${type}:${pageIndex + 1}` : undefined,
      },
    ],
  };
}

/* ---------------- 我的书架（收听 + 收藏） ---------------- */

const SHELF_KINDS = {
  listen: { title: "我的收听", path: "/api/user/getListenHistory", timeKey: "listenTime", timeLabel: "上次收听", empty: "还没有收听记录" },
  collect: { title: "我的收藏", path: "/api/user/getCollectList", timeKey: "collectTime", timeLabel: "收藏于", empty: "还没有收藏的书" },
};

function dayText(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return "";
  // 站点给的时间可能是秒也可能是毫秒，按大小判断，两种都能显示。
  const ms = n < 1e11 ? n * 1000 : n;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}${t("月")}${d.getDate()}${t("日")}`;
}

async function shelfSection(kind, page = 1) {
  const spec = SHELF_KINDS[kind];
  // soft：书架空着的时候站点回 20002，这不是错误；但没登录仍然是 401，该提示登录。
  const data = await api(spec.path, { pageSize: PAGE_SIZE, pageIndex: page }, { soft: true });
  const list = data?.bookInfo || [];
  const total = Number(data?.total) || 0;
  const albums = list.map((book) => {
    const album = albumOf(book);
    if (!album) return null;
    const when = dayText(book[spec.timeKey]);
    const extra = [book.lastChapterName ? `${t("最新")} ${book.lastChapterName}` : "", when ? `${t(spec.timeLabel)} ${when}` : ""]
      .filter(Boolean)
      .join(" · ");
    return extra ? { ...album, description: [album.description, extra].filter(Boolean).join(" · ") } : album;
  }).filter(Boolean);
  const pages = Math.ceil(total / PAGE_SIZE);
  return {
    title: t(spec.title),
    albums,
    empty: list.length ? undefined : t(spec.empty),
    morePage: page < pages ? `shelf:${kind}:${page + 1}` : undefined,
  };
}

async function shelfPage(kind, page = 1) {
  if (kind) {
    const section = await shelfSection(kind, page);
    return {
      title: t(SHELF_KINDS[kind].title),
      subtitle: [page > 1 ? `${t("第")} ${page} ${t("页")}` : "", section.albums.length ? `${section.albums.length} ${t("本")}` : ""]
        .filter(Boolean)
        .join(" · ") || undefined,
      sections: [{ ...section, empty: undefined }],
    };
  }

  const [listen, collect] = await Promise.all([shelfSection("listen"), shelfSection("collect")]);
  const sections = [];
  if (listen.albums.length) sections.push(listen);
  if (collect.albums.length) sections.push(collect);
  if (!sections.length) {
    sections.push({
      title: t("书架还是空的"),
      links: [
        { title: t("从分类里找书"), page: "cats", subtitle: `${t("共")} ${(await categories().catch(() => [])).length} ${t("个分类")}` },
        { title: t("看看新书榜"), page: "rank:1" },
      ],
    });
  }
  return { title: t("我的书架"), sections };
}

export async function browse({ page }) {
  const p = String(page || "home").trim();

  if (p === "cats") {
    const cats = await categories();
    const list = cats.map((c) => ({
      title: c.name,
      page: `cat:${c.categoryId}`,
      subtitle: (c.subCategories || []).map((s) => s.name).join("、"),
    }));
    return { title: t("分类"), sections: [{ title: t("分类"), links: list }] };
  }

  const catOnly = /^cat:(\d+)$/.exec(p);
  if (catOnly) {
    const cats = await categories();
    const parent = cats.find((c) => Number(c.categoryId) === Number(catOnly[1]));
    if (!parent) throw fail("notfound", t("没有这个分类"));
    return {
      title: parent.name,
      sections: [{ title: parent.name, links: categoryLinks(cats, parent.categoryId) }],
    };
  }

  const cat = /^category:(\d+):(\d+)(?::(\d+))?$/.exec(p);
  if (cat) return categoryPage(cat[1], cat[2], Number(cat[3] || 1));

  const rank = /^rank:(\d+)(?::(\d+))?$/.exec(p);
  if (rank) return rankPage(Number(rank[1]), Number(rank[2] || 0));

  const shelf = /^shelf(?::(listen|collect)(?::(\d+))?)?$/.exec(p);
  if (shelf) {
    if (!cookieOf()) throw fail("signIn", t("书架要登录才看得到，请在账号里用微信扫码登录"));
    return shelfPage(shelf[1], Number(shelf[2] || 1));
  }

  throw fail("notfound", t("没有这一页"));
}

/* ---------------- 专辑（一本书） ---------------- */

const MAX_CHAPTERS = 6000;

async function chaptersOf(bookId) {
  const out = [];
  let page = 1;
  let total = -1;
  while (page <= Math.ceil(MAX_CHAPTERS / 100)) {
    const data = await api("/api/chapter/getChaptersByBookId", { bookId, pageSize: 100, pageIndex: page });
    const list = data?.chapterInfo || [];
    for (const ch of list) out.push(ch);
    total = Number(data?.total) || 0;
    if (!list.length || out.length >= total || out.length >= MAX_CHAPTERS) break;
    page += 1;
  }
  return out;
}

export async function album({ id }) {
  const bookId = String(id || "").trim();
  if (!/^\d+$/.test(bookId)) throw fail("notfound", t("这本书不存在"));

  const book = await api("/api/book/getAudioBookDetailByBookId", { bookId });
  if (!book || !book.title) throw fail("notfound", t("这本书不存在"));

  const chapters = await chaptersOf(bookId);
  if (!chapters.length) throw fail("unavailable", t("这本书还没有上线的章节"));

  const albumInfo = albumOf(book);
  const artists = albumInfo.artists;

  // 取音频直链要 bookId + chapterId 一起给，所以 track id 把两者都带上。
  const tracks = chapters.map((ch) => ({
    id: `${bookId}:${String(ch.id)}`,
    name: ch.title || t("没有标题"),
    artists,
    album: { id: albumInfo.id, name: albumInfo.name, imageUrl: albumInfo.imageUrl, artists },
    duration: Number(ch.audioDuration) > 0 ? Math.round(Number(ch.audioDuration) * 1000) : 0,
    url: `${BASE}/book/${bookId}`,
  }));

  return { album: albumInfo, tracks };
}

/* ---------------- 播放 ---------------- */

export async function stream({ id }) {
  const raw = String(id || "").trim();
  // track id 是 "<bookId>:<chapterId>"，取直链两个都要，少一个站点回 403「参数错误」。
  const [bookId, chapterId] = raw.includes(":") ? raw.split(":") : ["", raw];
  if (!/^\d+$/.test(chapterId)) throw fail("notfound", t("这一集不存在"));
  if (!/^\d+$/.test(bookId)) throw fail("notfound", t("这一集不存在"));
  if (!cookieOf()) throw fail("signIn", t("这一集要登录才能听，请在账号里用微信扫码登录"));

  const data = await api("/api/chapter/getAudioByChapter", { chapterId, bookId });
  const url = String((data && (data.cosUrl || data.audioUrl || data.playUrl)) || "").trim();
  if (!url) throw fail("unavailable", t("这一集没有可播放的地址"));

  const ext = (url.match(/\.(m4a|mp3|aac|flac|m4b|ogg|wav)(?:\?|$)/i) || [])[1] || "";
  // 音频在 node.tingbook.com，公开可读（带 Range 能续读），不用把 Cookie 递过去。
  const headers = { "user-agent": UA, referer: BASE + "/" };

  return { url, type: ext ? ext.toLowerCase() : "mp3", headers };
}

/* ---------------- 搜索 ---------------- */

export async function search({ query, kind, offset }) {
  const q = String(query || "").trim();
  if (!q) return { albums: [], more: false };
  if (kind && kind !== "albums") return { [kind]: [], more: false };

  const pageIndex = Math.floor(Number(offset || 0) / PAGE_SIZE) + 1;
  let data;
  try {
    data = await api("/api/search/relevantSearch", { searchKey: q, pageSize: PAGE_SIZE, pageIndex });
  } catch (e) {
    if (e && (e.code === "network" || e.code === "signIn")) throw e;
    throw fail("unavailable", t("站点自己的搜索现在没响应，可以先从分类或榜单里找书"));
  }
  const list = data?.bookInfo || data?.list || data?.rank || [];
  const albums = albumOfMany(list);
  return { albums, more: list.length >= PAGE_SIZE };
}

export async function suggest({ query }) {
  const q = String(query || "").trim();
  if (!q) return [];
  try {
    const data = await api("/api/search/getSearchHotKey");
    const keys = [...(data?.hotKeys || []), data?.defaultKey].filter(Boolean);
    return [...new Set(keys)].filter((k) => k.includes(q)).slice(0, 8);
  } catch {
    return [];
  }
}

/* ---------------- 账号（微信扫码登录） ---------------- */

// 阅文通行证：扫码后回跳到 tingbook 的 /api/user/login，由它种下本站的 Cookie。
// 参数照抄站点自己那一次调用（bundle 里的 setParams）：appid/areaid/auto/autotime/ticket/unionShow/target，
// 回跳参数名是小写的 returnurl —— 写成 returnUrl 通行证不认，扫完会落回它的默认页，本站一个 Cookie 都种不上。
// auto 用 0 而不是站点的 1：0 会让通行证把 autoLoginFlag 置为 "0"，不再拿窗口里残留的登录态去自动登录
// （那个登录态一旦被风控，窗口就停到「阅文安全」页，永远等不到 ywkey）。
// tab=weixin 是通行证页认的参数（实测 init 配置里 tab 从 qidian 变成 weixin），直接把「微信登录」面板摆出来，
// 用户不用在三个 tab 里自己点，开窗就是二维码。
const SIGNIN_BACK = `${BASE}/api/user/login?areaId=1&returnUrl=${encodeURIComponent(BASE + "/")}`;
const SIGNIN_PAGE =
  "https://passport.yuewen.com/?appid=20&areaid=1&auto=0&autotime=15&ticket=1&unionShow=0&target=top&tab=weixin&returnurl=" +
  encodeURIComponent(SIGNIN_BACK);

const hasYwkey = (cookie) => /(^|;\s*)ywkey=/.test(String(cookie || ""));

function meOf(data) {
  if (!data) return null;
  // 站点登录后的字段：nickName、smallAvatar/mediumAvatar/bigAvatar、ywGuid。
  const name = data.nickName || data.nickname || data.userName || data.name || data.ywName || "";
  const imageUrl =
    data.mediumAvatar || data.smallAvatar || data.bigAvatar || data.avatar || data.headImg || data.portrait || data.headUrl || undefined;
  const id = data.userId || data.userid || data.ywGuid || data.id || "me";
  return { id: String(id), name: String(name || t("阅文账号")), imageUrl };
}

// 用给定 Cookie 问站点「这是谁」，站点不认就回 null（而不是抛 signIn）。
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function userOf() {
  try {
    const data = await api("/api/user/getUserInfo");
    return meOf(data);
  } catch (e) {
    if (e && (e.code === "signIn" || e.code === "http")) return null;
    throw e;
  }
}

export async function signIn() {
  // 已经有 Cookie（本机存的，或设置里贴的）：先让站点认一遍，认了就直接登进去，
  // 顺便把设置里那条落到本机，之后不再依赖设置。
  const existing = cookieOf();
  if (existing) {
    const me = await meOfCookie(existing);
    if (me) {
      saveCookie(existing);
      return me;
    }
  }

  if (typeof host === "undefined" || typeof host.webSignIn !== "function") {
    throw fail("setup", t("这个版本的应用不能弹登录窗口，请在设置里粘贴 Cookie"));
  }

  let cookie = "";
  try {
    const res = await host.webSignIn({
      url: SIGNIN_PAGE,
      cookiesOf: BASE + "/",
      until: ["ywkey", "ywguid"],
      userAgent: UA,
    });
    cookie = String((res && res.cookie) || "").trim();
  } catch (e) {
    const detail = e && e.message ? `（${e.message}）` : "";
    throw fail("setup", t("登录窗口没走完，可以重试一次，或把浏览器里的 Cookie 粘到设置里") + detail);
  }
  if (!cookie) throw fail("setup", t("没拿到登录状态，可以重试一次，或把浏览器里的 Cookie 粘到设置里"));
  if (!hasYwkey(cookie)) {
    throw fail(
      "setup",
      t("窗口关得太早，还没等到登录完成：如果窗口停在“阅文安全”而不是扫码页，说明那个窗口里已经有一个通行证账号，先在里面退出再用微信扫码")
    );
  }

  // 站点刚种下 Cookie 时 getUserInfo 偶尔还慢半拍，给它三次机会。
  let me = null;
  for (let i = 0; i < 3 && !me; i += 1) {
    me = await meOfCookie(cookie);
    if (!me) await sleep(400);
  }
  if (!me) {
    clearCookie();
    throw fail("signIn", t("扫码完成了但站点没认这个登录，请再试一次"));
  }

  saveCookie(cookie);
  return me;
}

export async function account() {
  const cookie = cookieOf();
  if (!cookie) return null;
  const me = await meOfCookie(cookie);
  if (!me) {
    // 过期的别再留着，免得每一页都白等一次
    clearCookie();
    return null;
  }
  saveCookie(cookie);
  return me;
}

export function signOut() {
  clearCookie();
  skipSetting = true;
}
