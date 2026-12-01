// 好看听书网（tongdianhua.com）— MyGo Music 插件
//
// 站点是苹果 CMS（seacms）stui 模板：
//   /                             首页：热门推荐 + 军事/评书/相声小品/百家讲坛 四个 tab + 言情/武侠/悬疑/历史 书架
//   /list/<栏目ID>.html           分类第 1 页，/list/<栏目ID>-<N>.html 其余页
//   /detail/<书籍ID>.html         书籍详情页：封面、播讲、类型、状态、简介、全部分集
//   /play/<播放ID>-<源>-<集>.html 单集播放页，音频直链明文写在 var now="..." 里
//   /search.php?searchword=<词>   搜索；结果分页用 &page=N
//
// 书籍 ID 与播放 ID 不是同一个（书籍 ID 一般是 "1" + 播放 ID，
// 例如 12807 ↔ 2807、1728 ↔ 728），分集一律以详情页里的 /play/ 链接为准。
//
// 音频来自喜马拉雅 CDN（aod.cos.tx.xmcdn.com），常见 -aacv2-48K.m4a（HE-AAC v2），
// 部分播放器解不出声（表现为点了没反应），默认用本机 ffmpeg 转 MP3 再播放。

const BASE = "https://www.tongdianhua.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REFERER = BASE + "/";
const SITE = "好看听书网";
const PAGE_TTL = 5 * 60 * 1000;
const STREAM_TTL = 10 * 60 * 1000;
const EPISODES_PER_PAGE = 100;

// 站点栏目（导航里的 /list/<id>.html）
const CATEGORIES = [
  { id: 11, name: "言情" },
  { id: 12, name: "武侠" },
  { id: 13, name: "悬疑小说" },
  { id: 14, name: "历史小说" },
  { id: 15, name: "军事小说" },
  { id: 16, name: "评书小说" },
  { id: 17, name: "相声小品" },
  { id: 18, name: "百家讲坛" },
  { id: 19, name: "商业财经" },
  { id: 110, name: "健康养生" },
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
        lastError = fail("unavailable", `${SITE}暂时返回了 ${response.status}`);
        if (attempt < 2) await sleep(700 * (attempt + 1));
        continue;
      }
      if (!response.ok) throw fail("unavailable", `${SITE}返回了 ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (error && error.code) throw error;
      if (attempt < 2) await sleep(700 * (attempt + 1));
    }
  }
  throw fail("unavailable", `连不上${SITE}：${lastError && lastError.message ? lastError.message : lastError}`);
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
// <li class="col-md-6 col-sm-4 col-xs-3">
//   <div class="stui-vodlist__box">
//     <a class="stui-vodlist__thumb lazyload" href="/detail/119706.html" title="昏婚欲睡 | 君颜讲故事"
//        data-original="封面"><span class="play hidden-xs"></span></a>   （列表页这里还有 <span class="pic-text text-right">连载,1504集</span>）
//     <div class="stui-vodlist__detail">
//       <h4 class="title text-overflow"><a href="/detail/119706.html" title="...">短标题</a></h4>
//       <p class="text text-overflow text-muted hidden-xs">播讲：xxx</p>
//     </div>
//   </div>
// </li>
// 搜索页是 stui-vodlist__media：class="v-thumb stui-vodlist__thumb lazyload"，其余一致。

const JUNK_NAMES = /^(内详|未知|佚名|暂无|无)$/;

function parseCards(html, limit = 60) {
  const out = [];
  const seen = new Set();
  const source = String(html);
  const re = /<a\b[^>]*class=["'][^"']*stui-vodlist__thumb[^"']*["'][^>]*href=["']\/detail\/(\d+)\.html["'][^>]*title=["']([^"']*)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi;
  let m;
  while ((m = re.exec(source)) && out.length < limit) {
    const id = m[1];
    const name = textOf(m[2]);
    if (!id || !name || seen.has(id)) continue;
    let cover = m[0].match(/data-original=["']([^"']+)["']/i);
    cover = cover ? absolute(cover[1]) : "";
    if (/load\.gif/i.test(cover)) cover = "";
    // 状态与集数有的写在卡片图片上的 <span class="pic-text">（在 <a> 里面），
    // 有的在后面的 <p class="text">，两处一起看
    const tail = source.slice(m.index + m[0].length, m.index + m[0].length + 700);
    const stop = tail.indexOf("</li>");
    const seg = stop > 0 ? tail.slice(0, stop) : tail;
    const meta = textOf(m[3]) + " " + textOf(seg);
    const pubM = seg.match(/<p[^>]*class=["'][^"']*text[^"']*["'][^>]*>([\s\S]{0,120}?)<\/p>/i)
      || seg.match(/<p[^>]*>[\s\S]{0,60}主演：([\s\S]{0,80}?)<\/p>/i);
    let publisher = pubM ? textOf(pubM[1]).replace(/^(播讲|演播|主播|主演|作者)\s*[:：]\s*/, "") : "";
    if (JUNK_NAMES.test(publisher)) publisher = "";
    const countM = meta.match(/(\d+)\s*集/);
    seen.add(id);
    out.push({
      id,
      name,
      imageUrl: cover,
      publisher,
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
  if (title) return title;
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
  text = text.replace(/^.*?(简介|剧情简介)\s*[:：]?\s*/, "");
  return text.replace(/[\s-]+$/g, "").trim();
}

function parseEpisodes(html) {
  const source = String(html);
  const start = source.indexOf("stui-content__playlist");
  const end = start >= 0 ? source.indexOf("</ul>", start) : -1;
  const seg = start >= 0 ? source.slice(start, end > 0 ? end + 5 : undefined) : source;
  const found = [];
  const seen = new Set();
  const re = /<a\b([^>]*)href=["']\/play\/(\d+)-(\d+)-(\d+)\.html["'][^>]*>/gi;
  let m;
  while ((m = re.exec(seg))) {
    const key = `${m[3]}-${m[4]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const titleM = m[1].match(/title=["']([^"']*)["']/i) || m[0].match(/title=["']([^"']*)["']/i);
    found.push({
      title: titleM ? unescapeHtml(titleM[1]).trim() : "",
      playId: m[2],
      sid: Number(m[3]),
      nid: Number(m[4]),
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
  const nameM = source.match(/<h3[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]{0,200}?)<\/h3>/i);
  const name = nameM ? textOf(nameM[1]).replace(/[（(]\s*[)）]$/, "") : metaOf(source, "title");
  const coverM = source.match(/<div[^>]*class=["'][^"']*stui-content__thumb[^"']*["'][^>]*>[\s\S]{0,400}?<img[^>]*(?:data-original|src)=["']([^"']+)["']/i)
    || source.match(/<img[^>]*data-original=["']([^"']+)["']/i);
  const pubM = source.match(/<p[^>]*class=["']data["'][^>]*>[\s\S]{0,60}?<span[^>]*>主演：<\/span>([\s\S]{0,200}?)<\/p>/i)
    || source.match(/<span[^>]*>播讲：<\/span>([\s\S]{0,160}?)<\/p>/i);
  const typeM = source.match(/<span[^>]*>类型：<\/span><a[^>]*>([\s\S]{0,60}?)<\/a>/i);
  const stateM = source.match(/<span[^>]*class=["'][^"']*pic-text[^"']*["'][^>]*>([\s\S]{0,60}?)<\/span>/i);
  const fullM = source.match(/<span[^>]*class=["']detail-content["'][^>]*>([\s\S]{0,4000}?)<\/span>/i)
    || source.match(/<span[^>]*class=["']detail-sketch["'][^>]*>([\s\S]{0,2000}?)<\/span>/i);
  const altName = source.match(/<title>《([^》]+)》/);

  const episodes = parseEpisodes(source);
  const statusText = stateM ? textOf(stateM[1]) : "";
  const countM = statusText.match(/(\d+)\s*集/);
  const book = {
    id: String(id),
    name: name || (altName ? unescapeHtml(altName[1]) : ""),
    imageUrl: coverM && !/load\.gif/i.test(coverM[1]) ? absolute(coverM[1]) : metaOf(source, "image"),
    description: fullM ? cleanIntro(fullM[1]) : metaOf(source, "description"),
    publisher: pubM ? textOf(pubM[1]) : "",
    category: typeM ? textOf(typeM[1]) : "",
    status: statusText,
    episodeCount: episodes.length || (countM ? Number(countM[1]) : 0),
  };
  if (JUNK_NAMES.test(book.publisher)) book.publisher = "";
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
  const html = await pageHtml(`/detail/${key}.html`);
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

function cleanHeading(inner) {
  return textOf(String(inner).replace(/<img[^>]*>/gi, " "))
    .replace(/(更多|»+|>>+)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function paneBooks(source, from, to) {
  const body = source.slice(from, to);
  return parseCards(body, 80);
}

function homeSections(html) {
  const source = String(html);
  const out = [];
  const seenIds = new Set();

  // 首页第一块是「热门推荐」标题 + 四个 tab（军事小说 / 评书小说 / 相声小品 / 百家讲坛），
  // 各 tab 的内容在 <ul id="homeN">；后面才是「最新言情 / 武侠 / 悬疑 / 历史」四个书架。
  // 两类区块按出现位置串成一条流，每个区块取到下一个区块之前为止，避免最后一个 tab
  // 把后面书架的书全吞进去。
  const tabs = [...source.matchAll(/<a\s+href=["']#home\d["'][^>]*>([\s\S]{0,40}?)<\/a>/gi)]
    .map((m) => cleanHeading(m[1]))
    .filter(Boolean);

  const marks = [];
  [...source.matchAll(/<ul\s+id=["']home(\d)["'][^>]*>/gi)].forEach((pane, i) => {
    marks.push({ at: pane.index, end: pane.index + pane[0].length, title: tabs[i] || "推荐", kind: "pane" });
  });
  const re = /<h3[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]{0,160}?)<\/h3>/gi;
  let m;
  while ((m = re.exec(source))) {
    marks.push({ at: m.index, end: m.index + m[0].length, title: cleanHeading(m[1]), kind: "head" });
  }
  marks.sort((a, b) => a.at - b.at);

  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i];
    const title = mark.title;
    if (!title) continue;
    // 「热门推荐」这一块的内容就是四个 tab，本身没有卡片；友情链接也不要
    if (mark.kind === "head" && /热门推荐|友情链接|^mp3$/.test(title)) continue;
    const from = mark.end;
    const to = i + 1 < marks.length ? marks[i + 1].at : from + 15000;
    const books = paneBooks(source, from, to).filter((book) => !seenIds.has(book.id));
    if (!books.length) continue;
    books.forEach((book) => seenIds.add(book.id));
    const name = mark.kind === "head"
      ? (title.replace(/^最新/, "").replace(/有声小说$/, "") || title)
      : title;
    out.push({ title: name, shows: books.map(toShow) });
  }
  return out;
}

export async function home() {
  const html = await pageHtml("/");
  const sections = homeSections(html);
  if (!sections.length) {
    const books = parseCards(html, 60);
    if (books.length) sections.push({ title: "有声小说", shows: books.map(toShow) });
  }
  sections.push({
    title: "按分类找书",
    links: CATEGORIES.map((cat) => ({ title: cat.name, page: `cat:${cat.id}:1` })),
  });
  return {
    title: SITE,
    subtitle: "有声小说、评书、相声、百家讲坛，在线收听",
    sections,
  };
}

// ---------- 分类 / 搜索 ----------

function pageCountOf(html) {
  const m = String(html).match(/<span[^>]*class=["'][^"']*num[^"']*["'][^>]*>\s*\d+\s*\/\s*(\d+)\s*<\/span>/);
  return m ? Number(m[1]) : 0;
}

function totalOf(html) {
  const m = String(html).match(/共有\s*[“"']?\s*(\d+)\s*[”"']?\s*部/);
  return m ? Number(m[1]) : 0;
}

async function categoryPage(id, n) {
  const cat = CATEGORIES.find((item) => String(item.id) === String(id));
  if (!cat) throw fail("unavailable", "没有这个分类");
  const current = Math.max(1, Number(n) || 1);
  const html = await pageHtml(current === 1 ? `/list/${cat.id}.html` : `/list/${cat.id}-${current}.html`);
  const books = parseCards(html, 72);
  const pages = pageCountOf(html);
  return {
    title: cat.name,
    subtitle: `${SITE} · 第 ${current} 页`,
    sections: [{
      title: `${cat.name} · 第 ${current} 页`,
      shows: books.map(toShow),
      empty: "这一页没有书",
      morePage: (pages ? current < pages : books.length >= 30) ? `cat:${cat.id}:${current + 1}` : "",
    }],
  };
}

async function searchPage(keyword, n) {
  const word = String(keyword || "").trim();
  if (!word) throw fail("unavailable", "请先输入要搜的关键词");
  const current = Math.max(1, Number(n) || 1);
  const path = `/search.php?page=${current}&searchword=${encodeURIComponent(word)}&searchtype=`;
  const html = await pageHtml(path);
  // 结果列表是 ul.stui-vodlist__media；页面底下还有「猜你喜欢」，别把那些当成搜索结果
  const start = html.indexOf("stui-vodlist__media");
  const end = start >= 0 ? html.indexOf("</ul>", start) : -1;
  const region = start >= 0 ? html.slice(start, end > 0 ? end : undefined) : html;
  const books = parseCards(region, 72);
  const total = totalOf(html);
  const pages = pageCountOf(html);
  return {
    title: `搜索「${word}」`,
    subtitle: total ? `共 ${total} 个结果` : "没有找到相关有声书",
    sections: [{
      title: `搜索「${word}」 · 第 ${current} 页`,
      shows: books.map(toShow),
      empty: "没有找到相关有声书，换个关键词试试",
      morePage: pages ? (current < pages ? `search:${encodeURIComponent(word)}:${current + 1}` : "") : "",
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
      subtitle: `${SITE}的全部栏目`,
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
  // 书籍 ID 一般是 "1" 加上播放 ID（12807 → 2807、1728 → 728）
  const text = String(albumId);
  return text.startsWith("1") && text.length > 3 ? text.slice(1) : text;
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
  if (!url || url === "#") throw fail("unavailable", "这一集没有给出可播放的音频地址");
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
// 站内音频来自喜马拉雅 CDN，大量是 -aacv2-48K.m4a（HE-AAC v2），
// 这种文件能正常下载（HTTP 200/206），但播放器解不出声，表现为"点了没反应"。
// 默认对全部非 mp3 转码（实测普通 .m4a 也常是 HE-AAC），设置里可改。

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
  // 宿主自带的 ffmpeg（葫芦音乐 / MyGo 安装目录里那份）
  try {
    if (host.ffmpegPath) list.push(host.ffmpegPath);
  } catch (error) { /* 忽略 */ }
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
  return `${dir}${isWindows() ? "\\" : "/"}tongdianhua-${slot}.mp3`;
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
        // 有声书单集常有 40 分钟，宿主给插件的单次调用只有 30 秒，
        // 所以转码参数按"语音够用 + 尽快出"来配：16 kHz 单声道 32 kbps。
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "32k",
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
// 先在后台把第 1 集转好，点播放时通常已经就绪。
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
      const job = ensureTranscode(key, encodeAudioUrl(url));
      // 宿主给插件的单次调用上限是 30 秒，长单集不一定转得完：先等 24 秒，
      // 转不完就让后台继续跑，提示用户再点一次（第二次会直接拿到已转好的文件）。
      const path = await Promise.race([job, sleep(24000).then(() => null)]);
      if (!path) {
        throw fail("unavailable", `第 ${ref.nid + 1} 集正在后台转码（长单集要二三十秒），稍等几秒再点一次播放就好。`);
      }
      result = { url: fileURL(path), type: "mp3" };
    } catch (error) {
      if (error && error.code) throw error;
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
