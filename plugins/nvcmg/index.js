// 玫瑰听书网（nvcmg.com）— MyGo Music 插件
//
// 站点是苹果 CMS 魔改模板（模板目录 /templets/iallnews/），页面结构：
//   /                             首页：焦点轮播 + 推荐/排行榜分栏
//   /mg/<分类ID>.html             分类列表第 1 页，/mg/<分类ID>-<N>.html 其余页
//   /mp3/<书籍ID>.html            书籍详情页：封面、演播、类型、简介、全部分集
//   /play/<播放ID>-<源>-<集>.html  单集播放页，音频直链明文写在 var now="..." 里
//
// 注意：书籍 ID 与播放 ID 不是同一个（书籍 ID 通常是 "120" + 播放 ID），
// 唯一可靠的对应关系来自详情页里的分集链接，所以分集编号按 "源-集" 记录，
// 播放时再按编号回到播放页取直链。
//
// 数据模型：每本书是一个 Show（有声书），每一集是它的 episode（track）。

const BASE = "https://nvcmg.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REFERER = BASE + "/";
const PAGE_TTL = 5 * 60 * 1000;
const STREAM_TTL = 10 * 60 * 1000;
const EPISODES_PER_PAGE = 100;

// 站点栏目（导航里的 /mg/<id>.html）
const CATEGORIES = [
  { id: 2203, name: "悬疑" },
  { id: 2201, name: "言情" },
  { id: 2202, name: "武侠" },
  { id: 2206, name: "评书" },
  { id: 2207, name: "相声小品" },
  { id: 2208, name: "百家讲坛" },
  { id: 2204, name: "历史" },
  { id: 2205, name: "军事" },
  { id: 2209, name: "商业财经" },
  { id: 22010, name: "健康养生" },
  { id: 22011, name: "单田芳评书" },
  { id: 22012, name: "袁阔成评书" },
  { id: 22013, name: "刘兰芳评书" },
  { id: 22014, name: "连丽如评书" },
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
        lastError = fail("unavailable", `玫瑰听书网暂时返回了 ${response.status}`);
        if (attempt < 2) await sleep(700 * (attempt + 1));
        continue;
      }
      if (!response.ok) throw fail("unavailable", `玫瑰听书网返回了 ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (error && error.code) throw error;
      if (attempt < 2) await sleep(700 * (attempt + 1));
    }
  }
  throw fail("unavailable", `连不上玫瑰听书网：${lastError && lastError.message ? lastError.message : lastError}`);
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

const JUNK_NAMES = /^(内详|未知|佚名|暂无|无)$/;

function parseCards(html, limit = 40) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*href=["']\/mp3\/(\d+)\.html["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html))) && out.length < limit) {
    const id = m[1];
    const body = m[2];
    if (seen.has(id)) continue;
    const nameM = body.match(/<p[^>]*class=["']name["'][^>]*>([\s\S]*?)<\/p>/i)
      || body.match(/<span[^>]*class=["']az["'][^>]*>([\s\S]*?)<\/span>/i)
      || body.match(/<img[^>]*alt=["']([^"']+)["']/i)
      || m[0].match(/<a\b[^>]*title=["']([^"']+)["']/i);
    const name = nameM ? textOf(nameM[1]) : "";
    if (!name) continue;
    const img = body.match(/<img[^>]*data-original=["']([^"']+)["']/i)
      || body.match(/<img[^>]*src=["']([^"']+)["']/i);
    let cover = img ? absolute(img[1]) : "";
    if (/load\.gif/i.test(cover)) cover = "";
    const actors = [...body.matchAll(/<p[^>]*class=["']actor["'][^>]*>([\s\S]*?)<\/p>/gi)]
      .map((x) => textOf(x[1]))
      .filter((x) => x && x !== "0/" && !/^0$/.test(x));    const otherM = body.match(/<p[^>]*class=["']other["'][^>]*>([\s\S]*?)<\/p>/i);
    const meta = otherM ? textOf(otherM[1]) : "";
    const countM = meta.match(/(\d+)\s*集/);
    seen.add(id);
    out.push({
      id,
      name,
      imageUrl: cover,
      publisher: actors[0] && !JUNK_NAMES.test(actors[0]) ? actors[0] : "",
      category: actors[1] || "",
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
    description: book.description || bits.join(" · "),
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

function toEpisode(book, item, index) {
  const name = item.title || `第${index + 1}集`;
  return {
    id: `${book.id}:${item.sid}-${item.nid}`,
    name,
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
  const cut = text.indexOf("小说简介");
  if (cut >= 0) text = text.slice(cut + 4).replace(/^[:：]\s*/, "");
  else text = text.replace(/^欢迎在线收听由[\s\S]*?收听愉快!/, "");
  text = text.split("听最新有声小说")[0].split("上玫瑰听书网")[0].split("https://nvcmg.com")[0];
  return text.replace(/[\s-]+$/g, "").trim();
}

function parseEpisodes(html) {
  const source = String(html);
  const start = source.indexOf('id="vlink_1"');
  const end = start >= 0 ? source.indexOf("</ul>", start) : -1;
  const seg = start >= 0 ? source.slice(start, end > 0 ? end + 5 : undefined) : source;
  const found = [];
  const seen = new Set();
  const re = /<a\b[^>]*href=["']\/play\/(\d+)-(\d+)-(\d+)\.html["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(seg))) {
    const key = `${m[2]}-${m[3]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const titleAttr = m[0].match(/title=["']([^"']*)["']/i);
    const title = titleAttr ? unescapeHtml(titleAttr[1]).trim() : textOf(m[4]);
    found.push({ playId: m[1], sid: Number(m[2]), nid: Number(m[3]), title });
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

function parseAlbumPage(html, id) {
  const source = String(html);
  const nameM = source.match(/<dt class="name">([\s\S]*?)<\/dt>/i);
  const bzM = nameM ? nameM[1].match(/<span[^>]*class=["']bz["'][^>]*>([\s\S]*?)<\/span>/i) : null;
  let name = nameM ? textOf(nameM[1].replace(/<span[^>]*class=["']bz["'][^>]*>[\s\S]*?<\/span>/gi, " ")) : "";
  name = name.replace(/加载中[\s\S]*$/, "").replace(/\s*热度[\s\S]*$/, "").trim();
  const cover = source.match(/<div class="ct-l">[\s\S]*?<img[^>]*(?:data-original|src)=["']([^"']+)["']/i);
  const pub = source.match(/<dt>\s*<span>\s*主演：?<\/span>([\s\S]*?)<\/dt>/i);
  const type = source.match(/<dt>\s*<span>\s*类型：?<\/span>([\s\S]*?)<\/dt>/i);
  const year = source.match(/<dd>\s*<span>\s*年份：?<\/span>([\s\S]*?)<\/dd>/i);
  const area = source.match(/<dd>\s*<span>\s*地区：?<\/span>([\s\S]*?)<\/dd>/i);
  const intro = source.match(/<div[^>]*name="ee"[^>]*class="ee"[^>]*>([\s\S]*?)<\/div>/i)
    || source.match(/class="ee"[^>]*>([\s\S]*?)<\/div>/i);
  const altName = source.match(/<title>《([^》]+)》/);

  const episodes = parseEpisodes(source);
  const book = {
    id: String(id),
    name: name || (altName ? unescapeHtml(altName[1]) : ""),
    imageUrl: cover ? absolute(cover[1]) : "",
    description: intro ? cleanIntro(intro[1]) : "",
    publisher: pub && !JUNK_NAMES.test(textOf(pub[1])) ? textOf(pub[1]).replace(/\s+/g, " ") : "",
    category: type ? textOf(type[1]) : "",
    year: year ? textOf(year[1]) : "",
    area: area ? textOf(area[1]) : "",
    status: bzM ? textOf(bzM[1]) : "",
    episodeCount: episodes.length,
  };
  if (!book.name) throw fail("unavailable", `没有找到这本书（${id}）`);
  return { book, episodes };
}

const albumCache = new Map();
const episodeIndex = new Map();

async function loadAlbum(id) {
  const key = String(id || "").trim().replace(/^album:/, "");
  if (!/^\d+$/.test(key)) throw fail("unavailable", "无效的书籍编号");
  const cached = albumCache.get(key);
  if (cached && Date.now() - cached.at < PAGE_TTL) return cached.data;
  const html = await pageHtml(`/mp3/${key}.html`);
  const data = parseAlbumPage(html, key);
  albumCache.set(key, { data, at: Date.now() });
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

function parseFeatured(html) {
  const out = [];
  const seen = new Set();
  const blocks = String(html).split('<li class="channel-silder-panel">').slice(1);
  for (const block of blocks) {
    const id = (block.match(/href=["']\/mp3\/(\d+)\.html["']/) || [])[1];
    if (!id || seen.has(id)) continue;
    const img = (block.match(/<img[^>]*src=["']([^"']+)["']/) || [])[1];
    const titleM = block.match(/<a[^>]*title=["']([^"']+)["']/i)
      || block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const name = titleM ? textOf(titleM[1]) : "";
    if (!name) continue;
    seen.add(id);
    out.push({ id, name, imageUrl: img ? absolute(img[1]) : "", publisher: "", category: "", episodeCount: 0 });
  }
  return out;
}

function cleanHeading(inner) {
  const source = String(inner);
  // 分栏标题里常带一条 "更多XX >>" 的分类入口，用它的文字当栏目名
  const more = source.match(/更多\s*([^<»>]+)/);
  if (more) return more[1].replace(/\s*>>.*$/, "").trim();
  let text = source.replace(/<span[^>]*class=["']hitkey["'][^>]*>[\s\S]*?<\/span>/gi, " ");
  text = textOf(text);
  return text.replace(/[\s]+/g, " ").replace(/^(更多|»+|>>+)\s*/g, "").replace(/\s+(»+|>>+)$/g, "").trim();
}

function homeSections(html) {
  const source = String(html);
  const marks = [];
  const re = /<h1[^>]*class=["']title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/gi;
  let m;
  while ((m = re.exec(source))) marks.push({ start: m.index, end: m.index + m[0].length, title: cleanHeading(m[1]) });
  const out = [];
  for (let i = 0; i < marks.length; i++) {
    const from = marks[i].end;
    const to = i + 1 < marks.length ? marks[i + 1].start : from + 4000;
    const body = source.slice(from, to);
    const books = parseCards(body, 30);
    if (!books.length) continue;
    // 各栏目的 "XX排行榜" 与前面带封面的书单重复，只留首页总榜
    const title = marks[i].title || "推荐";
    if (/排行榜$/.test(title) && title !== "今日收听排行榜") continue;
    out.push({ title, shows: books.map(toShow) });
  }
  return out;
}

export async function home() {
  const html = await pageHtml("/");
  const sections = [];
  const featured = parseFeatured(html);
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
    title: "玫瑰听书网",
    subtitle: "有声小说、评书、相声，在线收听",
    sections,
  };
}

// ---------- 分类页 ----------

function pagerOf(html) {
  const m = String(html).match(/页次\s*:\s*(\d+)\s*\/\s*(\d+)\s*页/);
  if (!m) return { current: 1, total: 1 };
  return { current: Number(m[1]), total: Number(m[2]) };
}

async function categoryPage(id, n) {
  const cat = CATEGORIES.find((item) => String(item.id) === String(id));
  if (!cat) throw fail("unavailable", "没有这个分类");
  const current = Math.max(1, Number(n) || 1);
  const html = await pageHtml(current === 1 ? `/mg/${cat.id}.html` : `/mg/${cat.id}-${current}.html`);
  const books = parseCards(html, 25);
  const pager = pagerOf(html);
  return {
    title: cat.name,
    subtitle: `玫瑰听书网 · 第 ${current} 页`,
    sections: [{
      title: `${cat.name} · 第 ${current} 页`,
      shows: books.map(toShow),
      empty: "这一页没有书",
      morePage: pager.total > current ? `cat:${cat.id}:${current + 1}` : "",
    }],
  };
}

export async function browse({ page }) {
  const value = String(page || "");
  const cat = value.match(/^cat:(\d+):(\d+)$/);
  if (cat) return categoryPage(cat[1], cat[2]);
  if (value === "categories" || value === "cats") {
    return {
      title: "分类",
      subtitle: "玫瑰听书网的全部栏目",
      sections: [{
        title: "按分类找书",
        links: CATEGORIES.map((item) => ({ title: item.name, page: `cat:${item.id}:1` })),
      }],
    };
  }
  throw fail("unavailable", "没有这个页面");
}

// ---------- 书籍页（Show） ----------

export async function show({ id, offset = 0 }) {
  const data = await loadAlbum(id);
  indexEpisodes(data.book, data.episodes);
  const start = Math.max(0, Number(offset) || 0);
  const slice = data.episodes.slice(start, start + EPISODES_PER_PAGE);
  const tracks = slice.map((item, i) => toEpisode(data.book, item, start + i));
  for (const track of tracks) knownTracks.set(track.id, track);
  return {
    show: toShow(data.book),
    episodes: tracks,
    more: start + EPISODES_PER_PAGE < data.episodes.length,
  };
}

export async function album({ id }) {
  const data = await loadAlbum(id);
  indexEpisodes(data.book, data.episodes);
  const tracks = data.episodes.slice(0, EPISODES_PER_PAGE)
    .map((item, i) => toEpisode(data.book, item, i));
  for (const track of tracks) knownTracks.set(track.id, track);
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
const knownTracks = new Map();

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
  // 兼容直接粘贴播放页时用的 播放ID:集 形式
  m = text.match(/^p:(\d+):(\d+)$/);
  if (m) return { playId: m[1], sid: 0, nid: Number(m[2]), album: "" };
  m = text.match(/^(\d+):(\d+)$/);
  if (m) return { album: m[1], sid: 0, nid: Number(m[2]) };
  return null;
}

function directPlayId(albumId) {
  // 书籍 ID 一般是 "120" 加上播放 ID
  const text = String(albumId);
  return text.startsWith("120") && text.length > 3 ? text.slice(3) : text;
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
  const url = now ? unescapeHtml(now[1]).replace(/\\\//g, "/").trim() : "";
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
// 站内音频全部来自喜马拉雅 CDN，文件名形如 xxx-aacv2-48K.m4a，编码是 HE-AAC v2。
// 这种文件能正常下载（HTTP 200/206），但部分播放器（含 MyGo 当前版本）解不出声音，
// 表现出来就是"点了播放没反应"。这里按我听评书网插件（qmtsw）的做法，
// 用本机 ffmpeg 转成 MP3 后交给播放器，结果落在插件数据目录里复用。

const TC_SLOTS = 8;
const isWindows = () => /win/i.test(host.platform || "");

function settingOf(key) {
  try {
    return host.setting ? host.setting(key) : "";
  } catch (error) {
    return "";
  }
}

function transcodeOn() {
  const value = settingOf("transcode");
  if (value === undefined || value === null || value === "") return true;
  return String(value) !== "0";
}

function ffmpegCandidates() {
  const list = [];
  // 播放器自带的 ffmpeg 优先：宿主校验过的内置二进制会作为 host.ffmpegPath 给插件，
  // 用户不用再装系统 ffmpeg。
  const builtin = typeof host.ffmpegPath === "string" ? String(host.ffmpegPath) : "";
  if (builtin) list.push(builtin);
  const custom = String(settingOf("ffmpegPath") || "").trim();
  if (custom) list.push(custom);
  if (isWindows()) {
    list.push("ffmpeg.exe", "ffmpeg");
    list.push("C:\\ffmpeg\\bin\\ffmpeg.exe", "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe");
  } else {
    list.push("ffmpeg", "/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg", "/snap/bin/ffmpeg");
  }
  // 兜底：host.dataDir 是 <数据目录>/plugin-data/<id>，内置 ffmpeg 放在 <数据目录>/ffmpeg/ffmpeg.exe
  if (isWindows()) {
    const dd = String(host.dataDir || "");
    const up = dd.replace(/[\\/]plugin-data[\\/].*$/i, "");
    if (up && up !== dd) list.push(up + "\\ffmpeg\\ffmpeg.exe");
  }
  return [...new Set(list)];
}

function localPathFor(slot) {
  const dir = String(host.dataDir || "").replace(/[\\/]+$/, "");
  if (!dir) throw new Error("客户端没有提供插件数据目录，无法缓存转码结果");
  return `${dir}${isWindows() ? "\\" : "/"}nvcmg-${slot}.mp3`;
}

function fileURL(path) {
  let value = String(path).replace(/\\/g, "/");
  if (/^[A-Za-z]:/.test(value)) value = "/" + value;
  if (!value.startsWith("/")) value = "/" + value;
  return "file://" + value.split("/").map((part) => encodeURIComponent(part).replace(/%3A/gi, ":")).join("/");
}

async function runFFmpeg(url, target) {
  if (typeof host.spawn !== "function") throw new Error("当前客户端版本不允许插件调用外部程序");
  // 分两类保留报错：ffmpeg 真跑起来了但转码失败（带它自己的 stderr，最有用），
  // 以及压根没启动（找不到 / 被权限拒）。别让后面一个「路径不存在」把前面
  // 真正的 ffmpeg 报错盖掉。
  let launched = "";
  let early = "";
  for (const bin of ffmpegCandidates()) {
    let proc = null;
    try {
      proc = host.spawn(bin, [
        "-y", "-hide_banner", "-loglevel", "error",
        "-headers", `Referer: ${REFERER}\r\n`,
        "-user_agent", UA,
        "-i", url,
        "-vn", "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k",
        "-f", "mp3", target,
      ]);
    } catch (error) {
      early = early || `${bin}: ${error}`;
      continue;
    }
    if (!proc) { early = early || `${bin}: 系统拒绝启动`; continue; }
    let code = 0;
    try { code = await proc.wait(); } catch (error) { early = early || `${bin}: ${error}`; continue; }
    let said = "";
    try { said = (await proc.errorOutput()) || ""; } catch (error) { /* 忽略取日志失败 */ }
    if ((code === undefined || code === null || code === 0) && !said) return;
    const msg = `${bin}: ${String(said).trim().slice(0, 160) || `退出码 ${code}`}`;
    // 优先记住带 ffmpeg 自己 stderr 的那条；都没有 stderr 时记住第一条退出码。
    if (said.trim() || !launched) launched = msg;
  }
  throw new Error(launched || early || "没找到 ffmpeg");
}

function slotHash(key) {
  let hash = 0;
  for (const ch of String(key)) hash = (hash * 31 + ch.charCodeAt(0)) % 1024;
  return hash % TC_SLOTS;
}

async function prepareLocal(key, url) {
  const slots = stored("tcSlots", []);
  const list = Array.isArray(slots) ? slots.slice() : [];
  let slot = list.indexOf(key);
  if (slot < 0) {
    slot = list.findIndex((item) => !item);
    if (slot < 0) slot = slotHash(key);
  } else {
    return localPathFor(slot); // 这一集已经转好了
  }
  const path = localPathFor(slot);
  await runFFmpeg(url, path);
  list[slot] = key;
  keep("tcSlots", list);
  return path;
}

export async function stream({ id }) {
  const ref = parseEpisodeRef(id);
  if (!ref) throw fail("unavailable", "无效的分集编号");
  const key = String(id);

  const cached = streamCache.get(key);
  if (cached && Date.now() - cached.at < STREAM_TTL) return cached.result;

  const url = await audioUrlFor(ref);
  let result;
  if (typeOf(url) === "mp3" || !transcodeOn()) {
    result = {
      url: encodeAudioUrl(url),
      type: typeOf(url),
      headers: { referer: REFERER, "user-agent": UA },
    };
  } else {
    try {
      const path = await prepareLocal(key, encodeAudioUrl(url));
      result = { url: fileURL(path), type: "mp3", title: "" };
    } catch (error) {
      const why = String(error && error.message ? error.message : error);
      let advice = "装好 ffmpeg 后重试，或在插件设置里把「转码播放」填 0 直接播放原文件。";
      if (/allow|grant|permission/i.test(why)) {
        advice = "到插件页这张插件卡片上点「允许程序 / Allow Programs」，再回来播放。";
      }
      throw fail("setup", `这一集是 HE-AAC 音频，需要本机 ffmpeg 转码才能出声（${why}）。${advice}`);
    }
  }

  streamCache.set(key, { result, at: Date.now() });
  if (streamCache.size > 80) {
    const oldest = [...streamCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) streamCache.delete(oldest[0]);
  }
  return result;
}

// ---------- 喜欢 / 最近收听 ----------

function likeEpisode({ id, on }) {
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

export function like(params) {
  return likeEpisode(params);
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
