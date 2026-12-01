// 囧贼听书（jiongzei.com）— MyGo Music 插件
//
// 站点是 UTF-8 的听书站：首页、分类 /jiongzei/<分类>.html（第 1 页）和
// /jiongzei/<分类>-<页>.html（第 2 页起），每页 16 部。
// 专辑 /tingshu/<id>.html 内含完整章节列表，单集 /play/<vid>-0-<part>.html
// 里的 var now 就是 CDN 音频直链；多数是 m4a，也有 mp3。
// 站内搜索 /search.php 会触发系统安全验证，插件改用分类首页 + 首页的本地目录搜索。

const BASE = "https://jiongzei.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REFERER = BASE + "/";
const PAGE_TTL = 5 * 60 * 1000;

const CATEGORIES = [
  { id: "61", name: "言情" },
  { id: "62", name: "武侠" },
  { id: "63", name: "悬疑" },
  { id: "64", name: "历史" },
  { id: "65", name: "军事" },
  { id: "66", name: "评书" },
  { id: "67", name: "相声小品" },
  { id: "68", name: "百家讲坛" },
  { id: "69", name: "商业财经" },
  { id: "610", name: "健康养生" },
];

const CATEGORY_MAP = new Map(CATEGORIES.map((item) => [item.id, item]));

let pageCache = new Map();
let catalogCache = null;
let catalogAt = 0;

function fail(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function stripTags(value) {
  return String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

function absUrl(value, base) {
  if (!value) return "";
  try {
    return new URL(String(value).replace(/&amp;/g, "&"), base || REFERER).toString();
  } catch (_) {
    return "";
  }
}

async function request(url, referer) {
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "user-agent": UA,
          referer: referer || REFERER,
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-language": "zh-CN,zh;q=0.9,en;q=0.6",
        },
        redirect: "follow",
      });
      if (!response.ok) {
        if ([408, 425, 429, 500, 502, 503, 504].includes(response.status) && attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 600 + attempt * 500));
          continue;
        }
        throw fail("unavailable", "囧贼听书返回 HTTP " + response.status + "：" + url);
      }
      const text = await response.text();
      if (!text || text.length < 160 || text.includes("系统安全验证")) {
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 600 + attempt * 500));
          continue;
        }
        throw fail("unavailable", "囧贼听书页面被安全验证拦截，请稍后重试");
      }
      return text;
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 600 + attempt * 500));
        continue;
      }
    }
  }
  throw lastError || fail("unavailable", "囧贼听书请求失败");
}

async function pageHtml(path, referer) {
  const url = path.startsWith("http") ? path : BASE + path;
  const hit = pageCache.get(url);
  if (hit && Date.now() - hit.at < PAGE_TTL) return hit.html;
  const html = await request(url, referer || REFERER);
  pageCache.set(url, { html, at: Date.now() });
  if (pageCache.size > 80) {
    const oldest = [...pageCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) pageCache.delete(oldest[0]);
  }
  return html;
}

function categoryOf(block) {
  const href = String(block).match(/href=["']\/jiongzei\/(\d+)\.html["'][^>]*>([\s\S]*?)<\/a>/i);
  if (!href) return { id: "", name: "" };
  return { id: href[1], name: stripTags(href[2]).replace(/^\[|\]$/g, "") };
}

function authorOf(block) {
  const text = String(block);
  const patterns = [
    /icon-user[^>]*><\/i>\s*<a[^>]*>([\s\S]*?)<\/a>/i,
    /作者：\s*<a[^>]*>([\s\S]*?)<\/a>/i,
    /作者：([^<，。]+)/i,
    /icon-user[^>]*><\/i>\s*([^<]+)/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const name = stripTags(match[1]);
    if (name) return name;
  }
  return "";
}

function episodesOf(block) {
  const match = String(block).match(/(?:连载|完结|更新至)[，,\s]*(\d+)\s*集/);
  return match ? Number(match[1]) : 0;
}

function parseCards(html, categoryName) {
  const out = [];
  const seen = new Set();
  const blocks = String(html).split(/<li[^>]*class="[^"]*col-[^"]*"[^>]*>/i).slice(1);
  for (const block of blocks) {
    const link = block.match(/href=["']\/tingshu\/(\d+)\.html["']/i);
    if (!link) continue;
    const id = link[1];
    if (seen.has(id)) continue;
    const image = (block.match(/<img[^>]*src=["']([^"']+)["']/i) || [])[1] || "";
    const alt = (block.match(/<img[^>]*alt=["']([^"']*)["']/i) || [])[1] || "";
    const title =
      stripTags((block.match(/<a[^>]*class="[^"]*f-bold[^"]*"[^>]*>([\s\S]*?)<\/a>/i) || [])[1]) ||
      stripTags(alt);
    if (!title) continue;
    const cat = categoryOf(block);
    const author = authorOf(block);
    const description = stripTags((block.match(/<p[^>]*class="[^"]*f-gray[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || [])[1]);
    seen.add(id);
    out.push({
      id,
      name: title,
      imageUrl: absUrl(image, BASE),
      artists: author ? [{ id: "", name: author }] : [],
      released: "",
      category: cat.name || categoryName || "",
      description,
      total: episodesOf(block),
    });
  }
  return out;
}

function browseUrl(id, page) {
  return page <= 1 ? "/jiongzei/" + id + ".html" : "/jiongzei/" + id + "-" + page + ".html";
}

function pageInfo(html, id, page) {
  let last = page;
  for (const match of String(html).matchAll(new RegExp("/jiongzei/" + id + "-(\\d+)\\.html", "g"))) {
    last = Math.max(last, Number(match[1]));
  }
  return { page, last, hasNext: page < last };
}

async function catalog() {
  if (catalogCache && Date.now() - catalogAt < PAGE_TTL) return catalogCache;
  const batches = [];
  for (let i = 0; i < CATEGORIES.length; i += 5) batches.push(CATEGORIES.slice(i, i + 5));
  const lists = [];
  for (const batch of batches) {
    const results = await Promise.all(
      batch.map(async (meta) => {
        try {
          return parseCards(await pageHtml(browseUrl(meta.id, 1)), meta.name);
        } catch (_) {
          return [];
        }
      })
    );
    lists.push(...results);
  }
  let home = [];
  let latest = [];
  try {
    const html = await pageHtml("/");
    home = parseCards(html);
    latest = latestSection(html);
  } catch (_) {}
  const seen = new Set();
  const all = [];
  for (const item of lists.flat().concat(home, latest)) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    all.push(item);
  }
  const byId = new Map(all.map((item) => [item.id, item]));
  for (const item of latest) {
    const card = byId.get(item.id);
    if (card && card.imageUrl && !item.imageUrl) item.imageUrl = card.imageUrl;
  }
  catalogCache = all;
  catalogAt = Date.now();
  return all;
}

function categoryLinks() {
  return CATEGORIES.map((meta) => ({ title: meta.name, page: "list:" + meta.id + ":1" }));
}

function parseLatest(html) {
  const out = [];
  const seen = new Set();
  const rows = String(html).split(/<li[^>]*class="[^"]*clearfix[^"]*"[^>]*>/i).slice(1);
  for (const row of rows) {
    const link = row.match(/href=["']\/tingshu\/(\d+)\.html["'][^>]*class=["'][^"']*tx-c1[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
      row.match(/<a[^>]*href=["']\/tingshu\/(\d+)\.html["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const id = link[1];
    if (seen.has(id)) continue;
    const title = stripTags(link[2]);
    if (!title) continue;
    const cat = categoryOf(row);
    const total = episodesOf(row);
    seen.add(id);
    out.push({
      id,
      name: title,
      imageUrl: "",
      artists: [],
      released: "",
      category: cat.name || "",
      description: "",
      total,
    });
  }
  return out;
}

function latestSection(html) {
  const start = html.indexOf("推荐小说列表");
  if (start < 0) return [];
  const end = html.indexOf("猜你喜欢", start);
  const chunk = html.slice(start, end > start ? end : start + 24000);
  return parseLatest(chunk);
}

export async function home() {
  const html = await pageHtml("/");
  const all = parseCards(html);
  const latest = latestSection(html);
  const byId = new Map(all.map((item) => [item.id, item]));
  for (const item of latest) {
    const card = byId.get(item.id);
    if (card && card.imageUrl && !item.imageUrl) item.imageUrl = card.imageUrl;
  }
  const seen = new Set();
  const picks = all.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  return {
    title: "囧贼听书",
    subtitle: "评书 · 相声小品 · 有声小说 · 百家讲坛",
    description:
      "囧贼听书在线目录。首页与分类页每页 16 部，专辑页一次列出全部章节；播放地址从单集页的 var now 读取。站内搜索有安全验证，插件用本地目录搜索。",
    sections: [
      { title: "推荐收听", albums: picks.slice(0, 24), empty: "推荐内容暂时为空" },
      { title: "最新上架", albums: latest.slice(0, 24), empty: "最新上架暂时为空" },
      { title: "分类浏览", links: categoryLinks() },
    ],
  };
}

export async function browse({ page } = {}) {
  const raw = String(page || "latest");
  if (raw === "latest") {
    const html = await pageHtml("/");
    const latest = latestSection(html);
    return {
      title: "最新上架",
      subtitle: latest.length + " 部",
      sections: [{ title: "最新上架", albums: latest, empty: "最新上架暂时为空" }],
    };
  }

  if (raw === "categories") {
    return {
      title: "分类浏览",
      subtitle: CATEGORIES.length + " 个分类",
      sections: [{ title: "全部分类", links: categoryLinks() }],
    };
  }

  const match = raw.match(/^list:([0-9]+):([0-9]+)$/);
  if (match) {
    const id = match[1];
    const p = Math.max(1, Number(match[2]));
    const meta = CATEGORY_MAP.get(id);
    if (!meta) throw fail("unavailable", "未知分类：" + id);
    const html = await pageHtml(browseUrl(id, p));
    const albums = parseCards(html, meta.name);
    if (!albums.length) throw fail("unavailable", meta.name + " 第 " + p + " 页没有解析到专辑");
    const info = pageInfo(html, id, p);
    const links = [];
    if (p > 1) links.push({ title: "上一页", page: "list:" + id + ":" + (p - 1) });
    if (info.hasNext) links.push({ title: "下一页", page: "list:" + id + ":" + (p + 1) });
    links.push({ title: "返回全部分类", page: "categories" });
    return {
      title: meta.name + (p > 1 ? " · 第 " + p + " 页" : ""),
      subtitle: albums.length + " 部 · 共 " + info.last + " 页",
      sections: [{ title: meta.name, albums }, { title: "翻页", links }],
    };
  }

  throw fail("unavailable", "未知页面：" + raw);
}

export async function album({ id } = {}) {
  const bookId = String(id || "");
  if (!/^\d+$/.test(bookId)) throw fail("unavailable", "专辑编号不正确：" + bookId);
  const url = "/tingshu/" + bookId + ".html";
  const html = await pageHtml(url);
  const title = stripTags((html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]) || "未命名专辑";
  const image = (html.match(/<span[^>]*class="[^"]*img-box[^"]*"[^>]*>[\s\S]*?<img[^>]*src=["']([^"']+)["']/i) || [])[1] ||
    (html.match(/<img[^>]*class="[^"]*img-box[^"]*"[^>]*src=["']([^"']+)["']/i) || [])[1] ||
    (html.match(/<img[^>]*src=["']([^"']+)["'][^>]*alt=/i) || [])[1] || "";
  const place = (html.match(/<div[^>]*class="[^"]*place[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || [])[1] || "";
  const cat = categoryOf(place);
  const author = authorOf(html);
  const announcer = stripTags((html.match(/由\s*<a[^>]*>([\s\S]*?)<\/a>[\s\S]{0,40}?播音/i) || [])[1]);
  const description = stripTags((html.match(/内容介绍：([\s\S]*?)<\/p>/i) || [])[1]);

  const albumMeta = {
    id: bookId,
    name: title,
    imageUrl: absUrl(image, BASE + url),
    artists: author ? [{ id: "", name: author }] : [],
    released: "",
    category: cat.name || "",
    description,
    announcer,
  };

  const tracks = [];
  const seen = new Set();
  const re = /<a\b[^>]*title=["']([^"']*)["'][^>]*href=["']\/play\/(\d+)-0-(\d+)\.html["']/gi;
  let match;
  while ((match = re.exec(html))) {
    const name = stripTags(match[1]);
    const vid = match[2];
    const part = Number(match[3]);
    const idKey = vid + "-" + part;
    if (!name || seen.has(idKey)) continue;
    seen.add(idKey);
    tracks.push({ id: idKey, name, vid, part });
  }

  if (!tracks.length) {
    const fallback = /<a\b[^>]*href=["']\/play\/(\d+)-0-(\d+)\.html["'][^>]*>([\s\S]*?)<\/a>/gi;
    while ((match = fallback.exec(html))) {
      const vid = match[1];
      const part = Number(match[2]);
      const name = stripTags(match[3]);
      const idKey = vid + "-" + part;
      if (!name || name === "开始收听" || seen.has(idKey)) continue;
      seen.add(idKey);
      tracks.push({ id: idKey, name, vid, part });
    }
  }

  tracks.sort((a, b) => a.part - b.part);

  return {
    album: albumMeta,
    tracks: tracks.map((track) => ({
      id: track.id,
      name: track.name,
      artists: announcer ? [{ id: "", name: announcer }] : albumMeta.artists,
      album: albumMeta,
      duration: 0,
      url: BASE + "/play/" + track.vid + "-0-" + track.part + ".html",
    })),
  };
}

export async function search({ query, kind } = {}) {
  const term = String(query || "").trim().toLowerCase();
  const all = await catalog();
  const list = term
    ? all.filter((item) => item.name.toLowerCase().includes(term) || (item.description || "").toLowerCase().includes(term))
    : all.slice(0, 48);
  const albums = list.slice(0, 60);

  if (kind === "tracks") return { tracks: [], more: false };
  if (kind === "albums") return { albums, more: list.length > 60 };
  return { tracks: [], albums, artists: [], playlists: [], shows: [], more: list.length > 60 };
}

export async function suggest({ query } = {}) {
  const term = String(query || "").trim().toLowerCase();
  if (!term) return [];
  try {
    const home = parseCards(await pageHtml("/"));
    const hits = home.filter((item) => item.name.toLowerCase().includes(term));
    if (hits.length) return hits.slice(0, 10).map((item) => item.name);
    const all = await catalog();
    return all
      .filter((item) => item.name.toLowerCase().includes(term))
      .slice(0, 10)
      .map((item) => item.name);
  } catch (_) {
    return [];
  }
}

export async function stream({ id } = {}) {
  const trackId = String(id || "");
  const match = trackId.match(/^(\d+)-(\d+)$/);
  if (!match) throw fail("unavailable", "章节编号不正确：" + trackId);
  const url = BASE + "/play/" + match[1] + "-0-" + match[2] + ".html";
  const html = await pageHtml(url);
  const now = (html.match(/(?:var|let|const)\s+now\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
  if (!now) throw fail("unavailable", "这一集没有可用的播放地址");
  let audio = now.replace(/&amp;/g, "&").trim();
  if (audio.startsWith("//")) audio = "https:" + audio;
  let finalUrl;
  try {
    finalUrl = new URL(audio, BASE).toString();
  } catch (_) {
    throw fail("unavailable", "播放地址格式不正确");
  }
  const path = finalUrl.split("?")[0].toLowerCase();
  let type = "mp3";
  if (path.endsWith(".m4a")) type = "m4a";
  else if (path.endsWith(".aac")) type = "aac";
  else if (path.endsWith(".flac")) type = "flac";
  else if (path.endsWith(".ogg")) type = "ogg";
  return {
    url: finalUrl,
    type,
    headers: {
      referer: url,
      "user-agent": UA,
    },
  };
}
