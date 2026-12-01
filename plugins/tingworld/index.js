// 听世界（tingworld.com）— MyGo Music 插件
//
// 站点是苹果 CMS（seacms）魔改，模板目录 /templets/xinxin/：
//   /                              首页：焦点图 + 热门推荐 + 各栏目书架 + 今日更新
//   /world/<栏目ID>.html           分类第 1 页，/world/<栏目ID>-<N>.html 其余页
//   /ting/<书籍ID>.html            书籍详情页：封面、主播、类型、状态、简介、全部分集
//   /play/<播放ID>-<源>-<集>.html  单集播放页，音频直链明文写在 var now="..." 里
//   /search.php?searchword=<词>    搜索；结果分页用 &page=N
//
// 书籍 ID 与播放 ID 不是同一个（书籍 ID 通常是 "11" + 播放 ID，
// 例如 119842 ↔ 9842），所以分集一律以详情页里的 /play/ 链接为准。
//
// 音频来自喜马拉雅 CDN（aod.cos.tx.xmcdn.com），格式混杂：.mp3、普通 .m4a、
// 还有 -aacv2-48K.m4a（HE-AAC v2，部分播放器解不出声）。后者按需用本机 ffmpeg 转码。

const BASE = "https://www.tingworld.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REFERER = BASE + "/";
const PAGE_TTL = 5 * 60 * 1000;
const STREAM_TTL = 10 * 60 * 1000;
const EPISODES_PER_PAGE = 100;

// 站点栏目（导航里的 /world/<id>.html）
const CATEGORIES = [
  { id: 2111, name: "言情" },
  { id: 2112, name: "武侠" },
  { id: 2113, name: "悬疑" },
  { id: 2114, name: "历史" },
  { id: 2115, name: "军事" },
  { id: 2116, name: "评书" },
  { id: 2117, name: "相声小品" },
  { id: 2118, name: "百家讲坛" },
  { id: 2119, name: "商业财经" },
  { id: 21110, name: "健康养生" },
];

function fail(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

const stored = (key, fallback) => {
  const value = host.storage.get(key);
  return value === undefined || value === null ? fallback : value;
};
const keep = (key, value) => host.storage.set(key, value);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function unescapeHtml(text) {
  return String(text)
    .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/\\([\/"'])/g, "$1")
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (m, name) => ({
      amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
    })[name]);
}

function textOf(html) {
  return unescapeHtml(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/[\s\u00a0]+/g, " ").trim();
}

function absolute(url) {
  const value = unescapeHtml(String(url || "").trim()).replace(/\\\//g, "/");
  if (!value) return "";
  if (value.startsWith("//")) return "https:" + value;
  if (value.startsWith("/")) return BASE + value;
  return value;
}

const pageCache = new Map();

async function fetchText(url, options = {}) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        method: options.method || "GET",
        body: options.body,
        headers: {
          "user-agent": UA,
          referer: options.referer || REFERER,
          "accept-language": "zh-CN,zh;q=0.9,en;q=0.6",
          accept: options.accept || "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          ...(options.headers || {}),
        },
      });
      if ([429, 500, 502, 503, 504, 520, 521, 522, 523, 524].includes(response.status)) {
        lastError = fail("unavailable", `听世界暂时返回了 ${response.status}`);
        if (attempt < 2) await sleep(700 * (attempt + 1));
        continue;
      }
      if (!response.ok) throw fail("unavailable", `听世界返回了 ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (error && error.code) throw error;
      if (attempt < 2) await sleep(700 * (attempt + 1));
    }
  }
  throw fail("unavailable", `连不上听世界：${lastError && lastError.message ? lastError.message : lastError}`);
}

async function pageHtml(path) {
  const url = path.startsWith("http") ? path : BASE + path;
  const cached = pageCache.get(url);
  if (cached && Date.now() - cached.at < PAGE_TTL) return cached.html;
  const html = await fetchText(url);
  pageCache.set(url, { html, at: Date.now() });
  if (pageCache.size > 80) {
    const oldest = [...pageCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) pageCache.delete(oldest[0]);
  }
  return html;
}

// ---------- 卡片 ----------
// <a class="link-hover" target="_blank" href="/ting/119842.html" title="古怪的笔记本">
//   <img class="lazy" data-original="封面" src="load.gif" alt="...">
//   <span class="index5njcom title5nj"><i>古怪的笔记本</i></span>
//   <p class="other"><i>完结,32集</i></p>
// </a>

const JUNK_NAMES = /^(内详|未知|佚名|暂无|无)$/;

function parseCards(html, limit = 40) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*class=["']link-hover["'][^>]*href=["']\/ting\/(\d+)\.html["'][^>]*title=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html))) && out.length < limit) {
    const id = m[1];
    const name = textOf(m[2]);
    if (!id || !name || seen.has(id)) continue;
    const body = m[3];
    const img = body.match(/<img[^>]*data-original=["']([^"']+)["']/i)
      || body.match(/<img[^>]*src=["']([^"']+)["']/i);
    let cover = img ? absolute(img[1]) : "";
    if (/load\.gif/i.test(cover)) cover = "";
    const otherM = body.match(/<p[^>]*class=["']other["'][^>]*>([\s\S]*?)<\/p>/i);
    const meta = otherM ? textOf(otherM[1]) : "";
    const countM = meta.match(/(\d+)\s*集/);
    seen.add(id);
    out.push({
      id,
      name,
      imageUrl: cover,
      publisher: "",
      category: "",
      status: (/连载/.test(meta) ? "连载" : /完结/.test(meta) ? "完结" : ""),
      episodeCount: countM ? Number(countM[1]) : 0,
    });
  }
  return out;
}

function toShow(book) {
  const bits = [];
  if (book.publisher) bits.push(book.publisher);
  if (book.category) bits.push(book.category);
  if (book.status) bits.push(book.status + (book.episodeCount ? `·${book.episodeCount}集` : ""));
  return {
    id: book.id,
    name: book.name,
    imageUrl: book.imageUrl,
    description: book.description ? book.description.slice(0, 200) : bits.join(" · "),
    publisher: book.publisher || "",
    episodeCount: book.episodeCount || 0,
  };
}

function toAlbum(book) {
  return {
    id: book.id,
    name: book.name,
    imageUrl: book.imageUrl,
    artists: book.publisher ? [{ id: "publisher:" + encodeURIComponent(book.publisher), name: book.publisher }] : [],
  };
}

function trackName(item, index) {
  const title = String(item.title || "").trim();
  if (title && title.startsWith("第")) return title;
  if (title && !/^\d+$/.test(title)) return title;
  return `第${index + 1}集`;
}

function toEpisode(book, item, index) {
  return {
    id: `${book.id}:${item.sid}-${item.nid}`,
    name: trackName(item, index),
    artists: book.publisher ? [{ id: "publisher:" + encodeURIComponent(book.publisher), name: book.publisher }] : [],
    album: toAlbum(book),
    duration: 0,
    showId: book.id,
    description: book.description ? book.description.slice(0, 200) : "",
  };
}

// ---------- 详情页解析 ----------

function cleanIntro(raw) {
  let text = textOf(raw);
  text = text.replace(/^.*?剧情简介\s*[:：]?\s*/, "");
  return text.replace(/[\s-]+$/g, "").trim();
}

function parseEpisodes(html) {
  const source = String(html);
  const start = source.indexOf('id="vlink_1"');
  const end = start >= 0 ? source.indexOf("</ul>", start) : -1;
  const seg = start >= 0 ? source.slice(start, end > 0 ? end + 5 : undefined) : source;
  const found = [];
  const seen = new Set();
  const re = /<a\b[^>]*href=["']\/play\/(\d+)-(\d+)-(\d+)\.html["'][^>]*>/gi;
  let m;
  while ((m = re.exec(seg))) {
    const key = `${m[2]}-${m[3]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const titleAttr = m[0].match(/title=["']([^"']*)["']/i);
    found.push({
      playId: m[1],
      sid: Number(m[2]),
      nid: Number(m[3]),
      title: titleAttr ? unescapeHtml(titleAttr[1]).trim() : "",
    });
  }
  // 有的书分多个播放源，取集数最多的那一组
  const groups = new Map();
  for (const item of found) {
    if (!groups.has(item.sid)) groups.set(item.sid, []);
    groups.get(item.sid).push(item);
  }
  let best = [];
  for (const list of groups.values()) if (list.length > best.length) best = list;
  best.sort((a, b) => a.nid - b.nid);
  return best;
}

function metaOf(html, prop) {
  const m = String(html).match(new RegExp(`<meta[^>]*property=["']og:${prop}["'][^>]*content=["']([^"']*)["']`, "i"))
    || String(html).match(new RegExp(`<meta[^>]*content=["']([^"']*)["'][^>]*property=["']og:${prop}["']`, "i"));
  return m ? unescapeHtml(m[1]).trim() : "";
}

function parseAlbumPage(html, id) {
  const source = String(html);
  const nameM = source.match(/<dt class="name">([\s\S]*?)<\/dt>/i);
  const name = nameM ? textOf(nameM[1]) : metaOf(source, "title");
  const coverM = source.match(/<div class="ct-l">[\s\S]*?<img[^>]*(?:data-original|src)=["']([^"']+)["']/i)
    || source.match(/<img[^>]*data-original=["']([^"']+)["']/i);
  const pub = source.match(/<dt>\s*<span>\s*主演：?<\/span>([\s\S]*?)<\/dt>/i);
  const type = source.match(/<dt>\s*<span>\s*类型：?<\/span>([\s\S]*?)<\/dt>/i);
  const state = source.match(/<dt>\s*<span>\s*状态：?<\/span>([\s\S]*?)<\/dt>/i);
  const year = source.match(/<dd>\s*<span>\s*年份：?<\/span>([\s\S]*?)<\/dd>/i);
  const intro = source.match(/<div[^>]*name="ee"[^>]*class="ee"[^>]*>([\s\S]*?)<\/div>/i)
    || source.match(/class="ee"[^>]*>([\s\S]*?)<\/div>/i);
  const altName = source.match(/<title>《([^》]+)》/);

  const episodes = parseEpisodes(source);
  const statusText = state ? textOf(state[1]) : "";
  const countM = statusText.match(/(\d+)\s*集/);
  const book = {
    id: String(id),
    name: name || (altName ? unescapeHtml(altName[1]) : ""),
    imageUrl: coverM && !/load\.gif/i.test(coverM[1]) ? absolute(coverM[1]) : metaOf(source, "image"),
    description: intro ? cleanIntro(intro[1]) : "",
    publisher: pub && !JUNK_NAMES.test(textOf(pub[1])) ? textOf(pub[1]).replace(/\s+/g, " ") : (metaOf(source, "video:actor").replace(/^内详$/, "")),
    category: type ? textOf(type[1]) : metaOf(source, "video:class"),
    year: year ? textOf(year[1]) : "",
    status: statusText,
    episodeCount: episodes.length || (countM ? Number(countM[1]) : 0),
  };
  if (!book.name) throw fail("unavailable", `没有找到这本书（${id}）`);
  return { book, episodes };
}

const albumCache = new Map();
const albumEpisodes = new Map();
const episodeIndex = new Map();
const knownTracks = new Map();

async function loadAlbum(id) {
  const key = String(id || "").trim().replace(/^album:/, "");
  if (!/^\d+$/.test(key)) throw fail("unavailable", "无效的书籍编号");
  const cached = albumCache.get(key);
  if (cached && Date.now() - cached.at < PAGE_TTL) return cached.data;
  const html = await pageHtml(`/ting/${key}.html`);
  const data = parseAlbumPage(html, key);
  albumCache.set(key, { data, at: Date.now() });
  albumEpisodes.set(key, data.episodes);
  if (albumCache.size > 30) {
    const oldest = [...albumCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) albumCache.delete(oldest[0]);
  }
  return data;
}

function indexEpisodes(book, episodes) {
  episodes.forEach((item, index) => {
    episodeIndex.set(`${book.id}:${item.sid}-${item.nid}`, { ...item, index });
  });
}

// ---------- 首页 ----------

function parseBanner(html) {
  // 焦点图：<li style="background: url(封面) ..."><a href="/ting/id.html" title="书名"></a></li>
  const out = [];
  const seen = new Set();
  const re = /<li\b[^>]*style=["'][^"']*url\(\s*['"]?([^'")]+)['"]?\s*\)[^"']*["'][^>]*>([\s\S]{0,300}?)<\/li>/gi;
  let m;
  while ((m = re.exec(String(html))) && out.length < 20) {
    const anchor = m[2].match(/<a\b[^>]*href=["']\/ting\/(\d+)\.html["'][^>]*>/i);
    if (!anchor) continue;
    const id = anchor[1];
    if (seen.has(id)) continue;
    const titleM = anchor[0].match(/title=["']([^"']*)["']/i);
    const name = titleM ? textOf(titleM[1]) : "";
    if (!id || !name) continue;
    seen.add(id);
    out.push({ id, name, imageUrl: absolute(m[1]), publisher: "", category: "", episodeCount: 0 });
  }
  return out;
}

function cleanHeading(inner) {
  let text = String(inner)
    .replace(/<span[^>]*class=["'](?:hitkey|genxin|daygenxin)[^"]*["'][^>]*>[\s\S]*?<\/span>/gi, " ");
  text = textOf(text);
  return text.replace(/(更多|»+|>>+)/g, " ").replace(/\s+/g, " ").trim();
}

function cleanListName(name) {
  // 榜单条目形如 "07 书名"，前面是排名序号
  return String(name).replace(/^\d{1,3}\s+/, "").trim();
}

function parseTextList(html, limit = 20) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*href=["']\/ting\/(\d+)\.html["'][^>]*title=["']([^"']*)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html))) && out.length < limit) {
    const id = m[1];
    const name = cleanListName(textOf(m[3]) || textOf(m[2]));
    if (!id || !name || seen.has(id)) continue;
    const meta = textOf(m[3]);
    const countM = meta.match(/(\d+)\s*集/);
    seen.add(id);
    out.push({
      id,
      name,
      imageUrl: "",
      publisher: "",
      category: "",
      status: (/连载/.test(meta) ? "连载" : /完结/.test(meta) ? "完结" : ""),
      episodeCount: countM ? Number(countM[1]) : 0,
    });
  }
  return out;
}

function homeSections(html) {
  const source = String(html);
  const marks = [];
  const re = /<h[123][^>]*class=["']title[^"]*["'][^>]*>([\s\S]*?)<\/h[123]>/gi;
  let m;
  while ((m = re.exec(source))) marks.push({ start: m.index, end: m.index + m[0].length, title: cleanHeading(m[1]) });
  const out = [];
  const seenIds = new Set();
  for (let i = 0; i < marks.length; i++) {
    const from = marks[i].end;
    const to = i + 1 < marks.length ? marks[i + 1].start : from + 4000;
    const body = source.slice(from, to);
    let books = parseCards(body, 40);
    if (!books.length) books = parseTextList(body, 20);
    books = books.filter((book) => !seenIds.has(book.id));
    if (!books.length) continue;
    books.forEach((book) => seenIds.add(book.id));
    const title = marks[i].title || "推荐";
    if (/资讯$/.test(title)) continue;
    out.push({ title, shows: books.map(toShow) });
  }
  return out;
}

export async function home() {
  const html = await pageHtml("/");
  const sections = [];
  const featured = parseBanner(html);
  if (featured.length) sections.push({ title: "焦点推荐", shows: featured.map(toShow) });
  for (const section of homeSections(html)) sections.push(section);
  if (!sections.length) {
    const books = parseCards(html, 40);
    if (books.length) sections.push({ title: "有声小说", shows: books.map(toShow) });
  }
  sections.push({
    title: "按分类找书",
    links: CATEGORIES.map((cat) => ({ title: cat.name, page: `cat:${cat.id}:1` })),
  });
  return {
    title: "听世界",
    subtitle: "有声小说、评书、相声、百家讲坛，在线收听",
    sections,
  };
}

// ---------- 分类 / 搜索 ----------

function totalOf(html) {
  const m = String(html).match(/共\s*(?:<span[^>]*>)?\s*(\d+)\s*(?:<\/span>)?\s*个筛选结果/);
  return m ? Number(m[1]) : 0;
}

async function categoryPage(id, n) {
  const cat = CATEGORIES.find((item) => String(item.id) === String(id));
  if (!cat) throw fail("unavailable", "没有这个分类");
  const current = Math.max(1, Number(n) || 1);
  const html = await pageHtml(current === 1 ? `/world/${cat.id}.html` : `/world/${cat.id}-${current}.html`);
  const books = parseCards(html, 60);
  const total = totalOf(html);
  const perPage = 30;
  return {
    title: cat.name,
    subtitle: `听世界 · 第 ${current} 页`,
    sections: [{
      title: `${cat.name} · 第 ${current} 页`,
      shows: books.map(toShow),
      empty: "这一页没有书",
      morePage: total > current * perPage || (!total && books.length >= perPage) ? `cat:${cat.id}:${current + 1}` : "",
    }],
  };
}

async function searchPage(keyword, n) {
  const word = String(keyword || "").trim();
  if (!word) throw fail("unavailable", "请先输入要搜的关键词");
  const current = Math.max(1, Number(n) || 1);
  const path = `/search.php?page=${current}&searchword=${encodeURIComponent(word)}&searchtype=`;
  const html = await pageHtml(path);
  const books = parseCards(html, 60);
  const total = totalOf(html);
  const perPage = 30;
  return {
    title: `搜索「${word}」`,
    subtitle: total ? `共 ${total} 个结果` : "没有找到相关有声书",
    sections: [{
      title: `搜索「${word}」 · 第 ${current} 页`,
      shows: books.map(toShow),
      empty: "没有找到相关有声书，换个关键词试试",
      morePage: total > current * perPage ? `search:${encodeURIComponent(word)}:${current + 1}` : "",
    }],
  };
}

export async function browse({ page }) {
  const value = String(page || "");
  const cat = value.match(/^cat:(\d+):(\d+)$/);
  if (cat) return categoryPage(cat[1], cat[2]);
  const search = value.match(/^search:([^:]*):(\d+)$/);
  if (search) return searchPage(decodeURIComponent(search[1]), search[2]);
  if (value === "categories" || value === "cats") {
    return {
      title: "分类",
      subtitle: "听世界的全部栏目",
      sections: [{
        title: "按分类找书",
        links: CATEGORIES.map((item) => ({ title: item.name, page: `cat:${item.id}:1` })),
      }],
    };
  }
  throw fail("unavailable", "没有这个页面");
}

export function search({ keyword, page }) {
  return searchPage(keyword, page);
}

// ---------- 书籍页（Show） ----------

export async function show({ id, offset = 0 }) {
  const data = await loadAlbum(id);
  indexEpisodes(data.book, data.episodes);
  const start = Math.max(0, Number(offset) || 0);
  const slice = data.episodes.slice(start, start + EPISODES_PER_PAGE);
  const tracks = slice.map((item, i) => toEpisode(data.book, item, start + i));
  for (const track of tracks) knownTracks.set(track.id, track);
  if (start === 0) prefetchFirst(data.book, data.episodes);
  return {
    show: toShow(data.book),
    episodes: tracks,
    more: start + EPISODES_PER_PAGE < data.episodes.length,
  };
}

export async function album({ id }) {
  const data = await loadAlbum(id);
  indexEpisodes(data.book, data.episodes);
  const tracks = data.episodes.slice(0, EPISODES_PER_PAGE).map((item, i) => toEpisode(data.book, item, i));
  for (const track of tracks) knownTracks.set(track.id, track);
  prefetchFirst(data.book, data.episodes);
  return { album: toAlbum(data.book), tracks };
}

export async function subscribeShow({ id, on }) {
  const key = String(id || "").trim().replace(/^album:/, "");
  if (!key) return;
  const ids = new Set(stored("subscribed", []));
  const data = stored("showInfo", {});
  if (on) {
    ids.add(key);
    if (!data[key]) {
      try {
        const loaded = await loadAlbum(key);
        data[key] = toShow(loaded.book);
        keep("showInfo", data);
      } catch (error) { /* 详情拿不到也不影响订阅列表 */ }
    }
  } else {
    ids.delete(key);
  }
  keep("subscribed", [...ids]);
}

export async function shows() {
  const ids = stored("subscribed", []).slice().reverse();
  const data = stored("showInfo", {});
  const list = ids.map((id) => data[id]).filter(Boolean);
  if (list.length) return list;
  const html = await pageHtml("/");
  return parseCards(html, 10).map(toShow);
}

// ---------- 播放 ----------

const streamCache = new Map();

function encodeAudioUrl(value) {
  try {
    const parsed = new URL(String(value));
    parsed.pathname = parsed.pathname
      .split("/")
      .map((segment) => {
        try {
          return encodeURIComponent(decodeURIComponent(segment));
        } catch (error) {
          return encodeURIComponent(segment);
        }
      })
      .join("/");
    return parsed.toString();
  } catch (error) {
    return String(value);
  }
}

function parseEpisodeRef(value) {
  const text = String(value || "").trim();
  let m = text.match(/^(\d+):(\d+)-(\d+)$/);
  if (m) return { album: m[1], sid: Number(m[2]), nid: Number(m[3]) };
  m = text.match(/^p:(\d+):(\d+)$/);
  if (m) return { playId: m[1], sid: 0, nid: Number(m[2]), album: "" };
  m = text.match(/^(\d+):(\d+)$/);
  if (m) return { album: m[1], sid: 0, nid: Number(m[2]) };
  return null;
}

function directPlayId(albumId) {
  // 书籍 ID 一般是 "11" 加上播放 ID
  const text = String(albumId);
  return text.startsWith("11") && text.length > 2 ? text.slice(2) : text;
}

async function audioUrlFor(ref) {
  let playId = ref.playId || "";
  if (!playId && ref.album) {
    const known = episodeIndex.get(`${ref.album}:${ref.sid}-${ref.nid}`);
    if (known) playId = known.playId;
    else {
      try {
        const data = await loadAlbum(ref.album);
        indexEpisodes(data.book, data.episodes);
        const hit = data.episodes.find((item) => item.sid === ref.sid && item.nid === ref.nid);
        if (hit) playId = hit.playId;
      } catch (error) { /* 详情页拿不到时退回按编号推算 */ }
      if (!playId) playId = directPlayId(ref.album);
    }
  }
  if (!playId) throw fail("unavailable", "无效的分集编号");

  const html = await pageHtml(`/play/${playId}-${ref.sid}-${ref.nid}.html`);
  const now = html.match(/var\s+now\s*=\s*["']([^"']*)["']/);
  let url = now ? unescapeHtml(now[1]).replace(/\\\//g, "/").trim() : "";
  if (!url) throw fail("unavailable", "这一集没有给出可播放的音频地址");
  return url;
}

function typeOf(url) {
  const path = String(url).split("?")[0].split("#")[0].toLowerCase();
  if (path.endsWith(".m4a") || path.endsWith(".mp4")) return "m4a";
  if (path.endsWith(".aac")) return "aac";
  if (path.endsWith(".flac")) return "flac";
  if (path.endsWith(".ogg") || path.endsWith(".opus")) return "ogg";
  if (path.endsWith(".wav")) return "wav";
  return "mp3";
}

// ---------- HE-AAC 转码 ----------
// 站内音频来自喜马拉雅 CDN，一部分是 -aacv2-48K.m4a（HE-AAC v2），
// 这种文件能正常下载（HTTP 200/206），但部分播放器解不出声，表现为"点了没反应"。
// 默认只对这类链接转码（auto），也可以在设置里改成全部转码或不转码。

const TC_SLOTS = 8;
const isWindows = () => /win/i.test(host.platform || "");

function settingOf(key) {
  try {
    return host.setting ? host.setting(key) : "";
  } catch (error) {
    return "";
  }
}

function transcodeMode() {
  const value = String(settingOf("transcode") || "").trim().toLowerCase();
  if (value === "0" || value === "off" || value === "no") return "off";
  if (value === "auto") return "auto";
  return "all";
}

function heRisk(url) {
  return /-aacv2/i.test(String(url)) || /\.aac(?:$|\?)/i.test(String(url));
}

// 站点的 m4a 基本都是 HE-AAC（实测普通 .m4a 也是 profile=HE-AAC），
// 所以默认对全部非 mp3 转码，只有设置里填 auto 才按文件名猜。
async function probeAudio(url) {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": UA, referer: REFERER, range: "bytes=0-1023" },
    });
    try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (error) { /* 忽略 */ }
    if (res.status === 403 || res.status === 404) return res.status;
    return 0;
  } catch (error) {
    return 0;
  }
}

function ffmpegCandidates() {
  const custom = String(settingOf("ffmpegPath") || "").trim();
  const list = [];
  if (custom) list.push(custom);
  if (isWindows()) {
    list.push("ffmpeg.exe", "ffmpeg");
    list.push("C:\\ffmpeg\\bin\\ffmpeg.exe", "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe");
  } else {
    list.push("ffmpeg", "/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg", "/snap/bin/ffmpeg");
  }
  return [...new Set(list)];
}

function localPathFor(slot) {
  const dir = String(host.dataDir || "").replace(/[\\/]+$/, "");
  if (!dir) throw new Error("客户端没有提供插件数据目录，无法缓存转码结果");
  return `${dir}${isWindows() ? "\\" : "/"}tingworld-${slot}.mp3`;
}

function fileURL(path) {
  let value = String(path).replace(/\\/g, "/");
  if (/^[A-Za-z]:/.test(value)) value = "/" + value;
  if (!value.startsWith("/")) value = "/" + value;
  return "file://" + value.split("/").map((part) => encodeURIComponent(part).replace(/%3A/gi, ":")).join("/");
}

async function runFFmpeg(url, target) {
  if (typeof host.spawn !== "function") throw new Error("当前客户端版本不允许插件调用外部程序");
  let last = "";
  for (const bin of ffmpegCandidates()) {
    let proc = null;
    try {
      proc = host.spawn(bin, [
        "-y", "-hide_banner", "-loglevel", "error",
        "-headers", `Referer: ${REFERER}\r\n`,
        "-user_agent", UA,
        "-i", url,
        "-vn", "-ac", "1", "-ar", "22050", "-c:a", "libmp3lame", "-b:a", "48k",
        "-f", "mp3", target,
      ]);
    } catch (error) {
      last = `${bin}: ${error}`;
      continue;
    }
    if (!proc) { last = `${bin}: 系统拒绝启动`; continue; }
    let code = 0;
    try { code = await proc.wait(); } catch (error) { last = `${bin}: ${error}`; continue; }
    let said = "";
    try { said = (await proc.errorOutput()) || ""; } catch (error) { /* 忽略取日志失败 */ }
    if ((code === undefined || code === null || code === 0) && !said) return;
    last = `${bin}: ${String(said).trim().slice(0, 160) || `退出码 ${code}`}`;
  }
  throw new Error(last || "没找到 ffmpeg");
}

function slotHash(key) {
  let hash = 0;
  for (const ch of String(key)) hash = (hash * 31 + ch.charCodeAt(0)) % 1024;
  return hash % TC_SLOTS;
}

// 每集转码可能要十几秒（客户端给插件的单次调用上限是 30 秒），所以打开一本书时
// 先在后台把第 1 集转好，等用户点播放时通常已经就绪。
const jobs = new Map();

function reserveSlot(key) {
  const slots = stored("tcSlots", []);
  const list = Array.isArray(slots) ? slots.slice() : [];
  const existing = list.indexOf(key);
  if (existing >= 0) return { slot: existing, ready: true };
  let target = list.findIndex((item) => !item);
  if (target < 0) target = slotHash(key);
  list[target] = key;
  keep("tcSlots", list);
  return { slot: target, ready: false };
}

function ensureTranscode(key, url) {
  const running = jobs.get(key);
  if (running) return running;
  const { slot, ready } = reserveSlot(key);
  const path = localPathFor(slot);
  const job = (async () => {
    if (!ready) await runFFmpeg(url, path);
    return path;
  })();
  jobs.set(key, job);
  job.catch(() => { jobs.delete(key); });
  if (jobs.size > 16) {
    const first = jobs.keys().next();
    if (!first.done && first.value !== key) jobs.delete(first.value);
  }
  return job;
}

function startPrefetch(bookId, item) {
  if (!item || transcodeMode() === "off") return;
  const id = `${bookId}:${item.sid}-${item.nid}`;
  if (jobs.has(id) || streamCache.has(id)) return;
  audioUrlFor({ album: bookId, sid: item.sid, nid: item.nid })
    .then((url) => {
      if (typeOf(url) !== "mp3") return ensureTranscode(id, encodeAudioUrl(url));
      return null;
    })
    .catch(() => { /* 预转码失败不影响正常使用 */ });
}

function prefetchFirst(book, episodes) {
  startPrefetch(book.id, episodes[0]);
}

function prefetchNext(albumId, sid, nid) {
  const list = albumEpisodes.get(String(albumId));
  if (!list) return;
  const i = list.findIndex((item) => item.sid === sid && item.nid === nid);
  startPrefetch(albumId, i >= 0 ? list[i + 1] : null);
}

export async function stream({ id }) {
  const ref = parseEpisodeRef(id);
  if (!ref) throw fail("unavailable", "无效的分集编号");
  const key = String(id);

  const cached = streamCache.get(key);
  if (cached && Date.now() - cached.at < STREAM_TTL) return cached.result;

  const url = await audioUrlFor(ref);
  const mode = transcodeMode();
  const needTranscode = typeOf(url) !== "mp3" && (mode === "all" || (mode === "auto" && heRisk(url)));
  let result;
  if (!needTranscode) {
    result = {
      url: encodeAudioUrl(url),
      type: typeOf(url),
      headers: { referer: REFERER, "user-agent": UA },
    };
  } else {
    const health = await probeAudio(url);
    if (health) {
      throw fail("unavailable", `这一集的音频源在喜马拉雅 CDN 上已失效（HTTP ${health}），是站点自身的问题：换一集或换一本书试试。`);
    }
    try {
      const path = await ensureTranscode(key, encodeAudioUrl(url));
      result = { url: fileURL(path), type: "mp3" };
    } catch (error) {
      const why = String(error && error.message ? error.message : error);
      let advice = "装好 ffmpeg 后重试，或在插件设置里把「转码播放」填 0 直接播放原文件。";
      if (/allow|grant|permission/i.test(why)) {
        advice = "到插件页这张插件卡片上点「允许程序 / Allow Programs」，再回来播放。";
      }
      throw fail("setup", `这一集是 HE-AAC 音频，需要本机 ffmpeg 转码才能出声（${why}）。${advice}`);
    }
  }

  if (ref.album) prefetchNext(ref.album, ref.sid, ref.nid);

  streamCache.set(key, { result, at: Date.now() });
  if (streamCache.size > 80) {
    const oldest = [...streamCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) streamCache.delete(oldest[0]);
  }
  return result;
}

// ---------- 喜欢 / 最近收听 ----------

export function like({ id, on }) {
  const key = String(id || "").trim();
  if (!key) return;
  const ids = new Set(stored("liked", []));
  const data = stored("likedTracks", {});
  if (on) {
    ids.add(key);
    const track = knownTracks.get(key);
    if (track) {
      data[key] = track;
      keep("likedTracks", data);
    }
  } else {
    ids.delete(key);
  }
  keep("liked", [...ids]);
}

export function isLiked({ ids }) {
  const liked = new Set(stored("liked", []));
  const result = {};
  for (const id of ids || []) result[id] = liked.has(String(id).trim());
  return result;
}

export function liked({ offset = 0 } = {}) {
  const ids = stored("liked", []).slice().reverse();
  const data = stored("likedTracks", {});
  return {
    tracks: ids.map((id) => data[id]).filter(Boolean).slice(offset, offset + 60),
    more: ids.length > offset + 60,
  };
}

export function played({ id }) {
  const key = String(id || "").trim();
  if (!key) return;
  const history = stored("history", []).filter((entry) => entry !== key);
  history.push(key);
  keep("history", history.slice(-60));
  const track = knownTracks.get(key);
  if (track) {
    const data = stored("historyTracks", {});
    data[key] = track;
    const ids = new Set(history.slice(-60));
    for (const old of Object.keys(data)) if (!ids.has(old)) delete data[old];
    keep("historyTracks", data);
  }
}

export function recent() {
  const ids = stored("history", []).slice().reverse();
  const data = stored("historyTracks", {});
  return ids.map((id) => data[id] || knownTracks.get(id)).filter(Boolean).slice(0, 20);
}
