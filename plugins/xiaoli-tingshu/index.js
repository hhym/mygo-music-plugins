// 小梨听书 / Xiaoli Tingshu — a MyGo Music source plugin.
//
// 接口是从「小梨听书纯净版」APK（com.shnh.chengziqipao）里逆出来的，2026-12-01 实测：
//   https://audio-api.03fun.com/api/categories             分类
//   https://audio-api.03fun.com/api/books                  书单：category / keyword / page / pageSize
//   https://audio-api.03fun.com/api/books/{id}             书详情，episodes[] 带 id/title/audio_url/source_page_url
//   https://audio-api.03fun.com/api/books/{id}/cover       封面
//   https://audio-api.03fun.com/api/episodes/{id}/resolve  播出地址：{mediaUrl, mediaType, headers}
//   https://audio-api.03fun.com/api/episodes/{id}/resolve?refresh=true  换一条（常是站内媒体代理）
//
// App 里同一个基址由 l54.x4() 给出，默认 https://audio-api.03fun.com，
// 可被 welfare_config_cache 里的 AudioApi 覆盖；这里照默认值走。
// 章节里 audio_url 为空的回目，用 resolve 现取，取不到就是源站没公开地址。

const API = "https://audio-api.03fun.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PAGE = 24; // 一页书
const ROWS = 60; // 一页回目

const t = host.t;
const fail = (code, message) => {
  const e = new Error(message || code);
  e.code = code;
  return e;
};

function timeout(ms) {
  try {
    return typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms || 15000) : undefined;
  } catch {
    return undefined;
  }
}

async function getJSON(url) {
  const init = { headers: { "User-Agent": UA, Accept: "application/json" } };
  const signal = timeout();
  if (signal) init.signal = signal;
  const res = await fetch(url, init);
  const text = await res.text();
  if (res.status >= 400) throw fail("unavailable", t("Xiaoli did not answer"));
  try {
    return JSON.parse(text);
  } catch {
    throw fail("unavailable", t("Xiaoli did not answer"));
  }
}

async function once(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e && e.code === "unavailable") return fn();
    throw e;
  }
}

const q = (s) => encodeURIComponent(String(s == null ? "" : s).trim());
const idOf = (v) => String(v == null ? "" : v);
const cover = (id) => `${API}/api/books/${q(id)}/cover`;
const textOf = (v) => (v == null ? "" : String(v).trim());

const artistList = (book) => {
  const out = [];
  if (textOf(book.author)) out.push({ id: `author:${textOf(book.author)}`, name: textOf(book.author) });
  if (textOf(book.narrator)) out.push({ id: `narrator:${textOf(book.narrator)}`, name: textOf(book.narrator) });
  return out;
};

const bookSubtitle = (book) => {
  const bits = [];
  if (textOf(book.author)) bits.push(t("By") + textOf(book.author));
  if (textOf(book.narrator)) bits.push(t("Narrated by") + textOf(book.narrator));
  return bits.join(" · ");
};

const toShow = (book) => ({
  id: idOf(book.id),
  name: textOf(book.title),
  imageUrl: cover(book.id),
  description: textOf(book.description),
  publisher: bookSubtitle(book),
  episodeCount: Array.isArray(book.episodes) ? book.episodes.length : Number(book.episode_count) || 0,
});

const toAlbum = (book) => ({
  id: idOf(book.id),
  name: textOf(book.title),
  imageUrl: cover(book.id),
  artists: artistList(book),
});

const toEpisode = (book, ep) => ({
  id: `ep:${idOf(book.id)}:${idOf(ep.id)}`,
  name: textOf(ep.title) || t("Episode"),
  artists: artistList(book),
  album: { id: idOf(book.id), name: textOf(book.title), imageUrl: cover(book.id) },
  duration: Number(ep.duration_seconds) ? Number(ep.duration_seconds) * 1000 : 0,
  showId: idOf(book.id),
  description: textOf(ep.description),
  published: textOf(ep.published_at),
  url: textOf(ep.source_page_url),
});

// ---------------------------------------------------------------- 缓存

const load = (k, v) => {
  try {
    const got = host.storage.get(k);
    return got == null ? v : got;
  } catch {
    return v;
  }
};
const save = (k, v) => {
  try {
    host.storage.set(k, v);
  } catch {}
};

const cachedTracks = () => load("tracks", {});
const remember = (tracks) => {
  if (!tracks || !tracks.length) return;
  const all = cachedTracks();
  for (const tr of tracks) if (tr && tr.id) all[tr.id] = tr;
  const keys = Object.keys(all);
  if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete all[k];
  save("tracks", all);
};
const trackById = (id) => cachedTracks()[String(id)] || null;

const subscriptions = () => load("shows", []);
const isSubscribed = (id) => subscriptions().includes(String(id));
const toggleShow = (id, on) => {
  const list = new Set(subscriptions());
  if (on) list.add(String(id));
  else list.delete(String(id));
  save("shows", [...list]);
};

const playedNow = () => load("played", []);
export function played({ id }) {
  const tr = trackById(id);
  if (!tr) return;
  const list = [tr, ...playedNow().filter((x) => x.id !== tr.id)].slice(0, 60);
  save("played", list);
  remember([tr]);
}
export async function recent() {
  return playedNow();
}

// ---------------------------------------------------------------- 书与回目

const booksFrom = (payload) => (((payload || {}).items) || []).filter((b) => b && b.id != null);
const hasMore = (payload) => Boolean((payload || {}).hasMore);

async function books({ category, keyword, page, pageSize }) {
  const parts = [`page=${Number(page) || 1}`, `pageSize=${Number(pageSize) || PAGE}`];
  if (category) parts.push(`category=${q(category)}`);
  if (keyword) parts.push(`keyword=${q(keyword)}`);
  return getJSON(`${API}/api/books?${parts.join("&")}`);
}

const detailCache = new Map();

async function bookDetail(id) {
  const key = String(id);
  const hit = detailCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.data;
  const d = await once(() => getJSON(`${API}/api/books/${q(id)}`));
  if (!d || d.id == null) throw fail("unavailable", t("No such audiobook"));
  const episodes = (d.episodes || [])
    .filter((e) => e && e.id != null)
    .slice()
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
  const data = { ...d, episodes };
  detailCache.set(key, { at: Date.now(), data });
  if (detailCache.size > 20) detailCache.delete(detailCache.keys().next().value);
  return data;
}

const categories = () => once(() => getJSON(`${API}/api/categories`));

async function categoriesList() {
  const d = await categories().catch(() => []);
  return (Array.isArray(d) ? d : []).map((c) => textOf(c.name)).filter(Boolean);
}

// ---------------------------------------------------------------- 首页

const FEATURED = ["推荐", "经典评书", "相声小品", "百家讲坛", "儿童故事", "助眠音频"];

export async function home() {
  const [rec, cats] = await Promise.all([
    books({ page: 1, pageSize: PAGE }).catch(() => ({ items: [] })),
    categoriesList().catch(() => []),
  ]);
  const recBooks = booksFrom(rec);
  const wanted = (cats.length ? FEATURED.filter((c) => cats.includes(c)) : FEATURED).slice(0, 5);
  const sections = await Promise.all(
    wanted.map(async (cat) => {
      const d = await books({ category: cat, page: 1, pageSize: 8 }).catch(() => ({ items: [] }));
      return { title: cat, albums: booksFrom(d).map(toAlbum), morePage: `cat:${q(cat)}:1` };
    })
  );

  const out = [];
  if (recBooks.length) {
    out.push({
      title: t("Recommended audiobooks"),
      subtitle: t("Books the app puts first, chapter by chapter"),
      albums: recBooks.map(toAlbum),
      pageTitle: t("Recommended audiobooks"),
      morePage: "all:1",
    });
  }
  if (cats.length) out.push({ title: t("Categories"), links: cats.map((c) => ({ title: c, page: `cat:${q(c)}:1` })) });
  for (const s of sections) if (s.albums.length) out.push(s);

  return {
    title: t("Xiaoli Tingshu"),
    subtitle: t("Audiobooks, storytelling and talk, straight from Xiaoli"),
    sections: out.length ? out : [{ albums: [], empty: t("Xiaoli did not answer") }],
  };
}

// ---------------------------------------------------------------- 页面

async function allPage(pn) {
  const d = await books({ page: pn, pageSize: PAGE });
  const list = booksFrom(d);
  return {
    title: t("Recommended audiobooks"),
    subtitle: t("Audiobooks"),
    sections: [
      { albums: list.map(toAlbum), empty: t("Xiaoli did not answer") },
      ...(hasMore(d) ? [{ links: [{ title: t("Next page"), subtitle: String(pn + 1), page: `all:${pn + 1}` }] }] : []),
    ],
  };
}

async function categoryPage(name, pn) {  const d = await books({ category: name, page: pn, pageSize: PAGE });
  const list = booksFrom(d);
  if (!list.length && pn === 1) throw fail("unavailable", t("No such category"));
  return {
    title: name,
    subtitle: t("Audiobooks"),
    sections: [
      { albums: list.map(toAlbum), empty: t("Xiaoli did not answer") },
      ...(hasMore(d) ? [{ links: [{ title: t("Next page"), subtitle: String(pn + 1), page: `cat:${q(name)}:${pn + 1}` }] }] : []),
    ],
  };
}

async function bookPage(id, pn) {
  const d = await bookDetail(id);
  const all = d.episodes.map((e) => toEpisode(d, e));
  remember(all.slice((pn - 1) * ROWS, pn * ROWS));
  const from = (pn - 1) * ROWS;
  const page = all.slice(from, from + ROWS);
  const sections = [{ tracks: page, empty: t("No episodes here") }];
  if (pn > 1) sections.push({ links: [{ title: t("Previous page"), subtitle: String(pn - 1), page: `book:${id}:${pn - 1}` }] });
  if (all.length > pn * ROWS) sections.push({ links: [{ title: t("Next page"), subtitle: String(pn + 1), page: `book:${id}:${pn + 1}` }] });
  return {
    title: textOf(d.title),
    subtitle: bookSubtitle(d),
    imageUrl: cover(d.id),
    description: textOf(d.description),
    sections,
  };
}

export async function browse({ page }) {
  const p = String(page || "");
  if (p === "cats") {
    const cats = await categoriesList();
    return {
      title: t("Categories"),
      subtitle: t("Audiobooks"),
      sections: [{ links: cats.map((c) => ({ title: c, page: `cat:${q(c)}:1` })), empty: t("Xiaoli did not answer") }],
    };
  }
  if (p.indexOf("all:") === 0) {
    return allPage(Math.max(1, Number(p.slice(4)) || 1));
  }
  if (p.indexOf("cat:") === 0) {
    const rest = p.slice(4).split(":");
    const name = decodeURIComponent(rest[0] || "").trim();
    if (!name) throw fail("unavailable", t("No such page"));
    return categoryPage(name, Math.max(1, Number(rest[1]) || 1));
  }
  if (p.indexOf("book:") === 0) {
    const rest = p.slice(5).split(":");
    if (!rest[0]) throw fail("unavailable", t("No such page"));
    return bookPage(idOf(rest[0]), Math.max(1, Number(rest[1]) || 1));
  }
  throw fail("unavailable", t("No such page"));
}

// ---------------------------------------------------------------- 搜索

export async function search({ query, kind, offset }) {
  const qq = textOf(query);
  if (!qq) return { more: false };
  const page = 1 + Math.floor((Number(offset) || 0) / PAGE);
  const d = await books({ keyword: qq, page, pageSize: PAGE }).catch(() => ({ items: [] }));
  const list = booksFrom(d);

  if (kind === "shows") return { shows: list.map(toShow), more: hasMore(d) };
  if (kind === "albums" || kind === "playlists") return { albums: list.map(toAlbum), more: hasMore(d) };
  if (kind === "artists") return { artists: [], more: false };

  // Songs: the book's own episodes. A handful of books is enough for a page.
  const tracks = [];
  for (const b of list.slice(0, 6)) {
    const detail = await once(() => getJSON(`${API}/api/books/${q(b.id)}`)).catch(() => null);
    if (!detail) continue;
    const eps = (detail.episodes || []).slice().sort((x, y) => (Number(x.sort_order) || 0) - (Number(y.sort_order) || 0));
    for (const ep of eps.slice(0, 10)) tracks.push(toEpisode(detail, ep));
  }
  remember(tracks);
  return { tracks, more: false };
}

export function suggest({ query }) {
  return [];
}

// ---------------------------------------------------------------- 播客形态（书 = show）

export async function shows() {
  const d = await books({ page: 1, pageSize: 50 }).catch(() => ({ items: [] }));
  return booksFrom(d).map((b) => ({ ...toShow(b), subscribed: isSubscribed(b.id) }));
}

export async function show({ id, offset }) {
  const d = await bookDetail(id);
  const all = d.episodes.map((e) => toEpisode(d, e));
  remember(all);
  const off = Math.max(0, Number(offset) || 0);
  return {
    show: { ...toShow(d), subscribed: isSubscribed(d.id) },
    episodes: all.slice(off, off + ROWS),
    more: all.length > off + ROWS,
  };
}

export function subscribeShow({ id, on }) {
  toggleShow(id, on);
}

// ---------------------------------------------------------------- 播放

const typeOf = (url, media) => {
  const m = String(media || "").toLowerCase();
  const u = String(url || "");
  if (m.indexOf("mp4") >= 0 || /\.(m4a|mp4)(\?|$)/i.test(u)) return "m4a";
  if (m.indexOf("aac") >= 0 || /\.aac(\?|$)/i.test(u)) return "aac";
  if (/\.flac(\?|$)/i.test(u)) return "flac";
  if (m.indexOf("wav") >= 0 || /\.wav(\?|$)/i.test(u)) return "wav";
  return "mp3";
};

export async function stream({ id }) {
  const key = String(id || "");
  const parts = key.split(":");
  let epId = parts[2] || "";
  if (!epId && parts[0] === "ep") epId = parts[1] || "";
  if (!epId && /^\d+$/.test(key)) epId = key;
  if (!epId) throw fail("unavailable", t("This chapter can't be played"));

  // 先问普通 resolve：ting55 这类源站会给出站内媒体代理，跨境也能取到；
  // 取不到再问 refresh，它常把签名直链重新签一遍。
  let d = await once(() => getJSON(`${API}/api/episodes/${q(epId)}/resolve`)).catch((e) => {
    if (e && e.code) throw e;
    return null;
  });
  if (!d || !d.mediaUrl) {
    const alt = await once(() => getJSON(`${API}/api/episodes/${q(epId)}/resolve?refresh=true`)).catch((e) => {
      if (e && e.code) throw e;
      return null;
    });
    if (alt && alt.mediaUrl) d = alt;
  }
  const url = textOf(d && d.mediaUrl);
  if (!url) throw fail("unavailable", t("The source did not expose an audio address"));
  const headers = { ...((d && d.headers) || {}) };
  delete headers.Host;
  return { url, type: typeOf(url, d && d.mediaType), headers };
}
