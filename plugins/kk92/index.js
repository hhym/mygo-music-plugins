// 92KK 嗨瑶音乐网（www.92kk.com）— MyGo Music 插件
//
// 站点用 UTF-8。播放页把音频路径做 Base64 + 异或 + Base64 混淆，
// 解码后前面拼上 https://st.92kk.com。

const BASE = "https://www.92kk.com";
const AUDIO_BASE = "https://st.92kk.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REFERER = BASE + "/";
const PAGE_TTL = 2 * 60 * 1000;

const t = (text) => host.t(text);

function fail(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function stored(key, fallback) {
  const value = host.storage.get(key);
  return value === undefined || value === null ? fallback : value;
}

function keep(key, value) {
  host.storage.set(key, value);
}

const knownTracks = new Map();
function rememberTracks(tracks) {
  for (const track of tracks || []) if (track && track.id) knownTracks.set(track.id, track);
}
function trackBy(id) {
  return knownTracks.get(id) || stored("likedTracks", {})[id] || stored("historyTracks", {})[id] || null;
}

const pageCache = new Map();
async function pageHtml(path) {
  const url = path.startsWith("http") ? path : BASE + path;
  const cached = pageCache.get(url);
  if (cached && Date.now() - cached.at < PAGE_TTL) return cached.html;
  let response;
  try {
    response = await fetch(url, { headers: { "user-agent": UA, referer: REFERER, "accept-language": "zh-CN,zh;q=0.9" } });
  } catch (error) {
    throw fail("unavailable", `连不上 92KK：${error && error.message ? error.message : error}`);
  }
  if (!response.ok) throw fail("unavailable", `92KK 返回了 ${response.status}`);
  const html = await response.text();
  pageCache.set(url, { html, at: Date.now() });
  if (pageCache.size > 80) {
    const oldest = [...pageCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) pageCache.delete(oldest[0]);
  }
  return html;
}

function unescapeHtml(text) {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (m, name) => {
      if (name === "amp") return "&";
      if (name === "lt") return "<";
      if (name === "gt") return ">";
      if (name === "quot") return '"';
      if (name === "apos") return "'";
      return " ";
    });
}
function textOf(html) {
  return unescapeHtml(String(html).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/[\s\u00a0]+/g, " ")
    .trim();
}
function imageOf(html) {
  const img = String(html).match(/<img[^>]+(?:data-original|data-lazy-src|data-src|src)=["']([^"']+)["']/i);
  if (!img) return "";
  let url = img[1];
  if (url.startsWith("//")) url = "https:" + url;
  if (url.startsWith("/")) url = BASE + url;
  return url;
}
function cleanName(name) {
  return textOf(name).replace(/\.(?:mp3|m4a|wav|flac)$/i, "").trim();
}

function parseTracks(html) {
  const out = [];
  const seen = new Set();
  const source = String(html);
  const re = /<a[^>]+href=["'][^"']*\/play\/([0-9a-zA-Z]+)\.html["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(source))) {
    const id = m[1];
    if (seen.has(id)) continue;
    // 榜单条目把排名和封面都放在 <a> 内部，先去掉排名再取标题，避免出现“1 曲名”。
    const inner = m[2].replace(/<span[^>]*class=["'][^"']*rno[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, " ");
    let name = cleanName(inner);
    if (!name) {
      const tag = m[0].match(/title=["']([^"']+)["']/i);
      name = tag ? cleanName(tag[1]) : "";
    }
    if (!name) continue;
    // 封面优先从 <a> 内部找；老版列表把 <img> 放在链接前面时再回退到 before。
    const before = source.slice(Math.max(0, m.index - 500), m.index);
    const image = imageOf(inner) || imageOf(before.slice(before.lastIndexOf("<img")));
    seen.add(id);
    out.push({
      id,
      name,
      artists: [{ id: "92kk", name: "嗨瑶音乐" }],
      album: { id: "", name: "DJ舞曲", imageUrl: image },
      duration: 0,
      url: `${BASE}/play/${id}.html`,
    });
  }
  rememberTracks(out);
  return out;
}

function parseCategories(html) {
  const out = [];
  const seen = new Set();
  const re = /<a[^>]+href=["'][^"']*\/(dance|taoqu)\/lists-id-(\d+)-1\.html["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html)))) {
    const name = textOf(m[3]);
    if (!name) continue;
    const key = `${m[1]}:${m[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: m[2], type: m[1], name });
  }
  return out;
}

function listRegion(html) {
  const source = String(html);
  const start = source.indexOf('<div class="list-main');
  if (start < 0) return source;
  const end = source.indexOf('<aside class="list-side', start);
  return end > start ? source.slice(start, end) : source.slice(start);
}

async function categoryPage(type, id, page) {
  const html = await pageHtml(`/${type}/lists-id-${id}-${page}.html`);
  const tracks = parseTracks(listRegion(html));
  const links = [];
  if (page > 1) links.push({ title: t("Previous"), page: `category:${type}:${id}:${page - 1}` });
  if (tracks.length >= 10) links.push({ title: t("Next"), page: `category:${type}:${id}:${page + 1}` });
  return { title: "舞曲分类", subtitle: `第 ${page} 页`, sections: [{ title: "舞曲", tracks }, ...(links.length ? [{ title: t("Pages"), links }] : [])] };
}

function b64Decode(input) {
  let text = String(input).trim().replace(/-/g, "+").replace(/_/g, "/");
  while (text.length % 4) text += "=";
  const binary = atob(text);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function decodeDance(encoded) {
  const once = b64Decode(encoded);
  const key = "1121";
  let xored = "";
  for (let i = 0; i < once.length; i += 1) {
    xored += String.fromCharCode(once.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return b64Decode(xored);
}

function encodePath(path) {
  return String(path)
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")
    .replace(/%2F/gi, "/");
}

async function searchTracks(term, offset) {
  const encoded = encodeURIComponent(term);
  const candidates = [`/search?key=${encoded}`, `/search.html?key=${encoded}`];
  for (const path of candidates) {
    try {
      const tracks = parseTracks(listRegion(await pageHtml(path)));
      if (tracks.length) return tracks.slice(offset, offset + 30);
    } catch (error) {
      // 换下一个入口
    }
  }
  return [];
}

export async function home() {
  const html = await pageHtml("/");
  const tracks = parseTracks(html).slice(0, 30);
  const categories = parseCategories(html).slice(0, 20);
  const sections = [];
  if (tracks.length) sections.push({ title: "最新舞曲", tracks });
  if (categories.length) {
    sections.push({ title: t("Categories"), links: categories.map((item) => ({ title: item.name, page: `category:${item.type}:${item.id}:1` })) });
  }
  return { title: "嗨瑶音乐", subtitle: "92KK DJ舞曲、慢摇、串烧", sections };
}

export async function browse({ page }) {
  const hit = String(page || "").match(/^category:(dance|taoqu):(\d+):(\d+)$/);
  if (hit) return categoryPage(hit[1], hit[2], Number(hit[3]));
  if (page === "categories") {
    const categories = parseCategories(await pageHtml("/")).slice(0, 40);
    return { title: t("Categories"), sections: [{ title: "舞曲分类", links: categories.map((item) => ({ title: item.name, page: `category:${item.type}:${item.id}:1` })) }] };
  }
  throw fail("unavailable", "没有这个页面");
}

export async function search({ query, kind, offset = 0 }) {
  const type = kind || "tracks";
  if (type !== "tracks" && type !== "track") return { tracks: [], more: false };
  const term = String(query || "").trim();
  if (!term) return { tracks: [], more: false };
  const tracks = await searchTracks(term, offset);
  return { tracks, more: tracks.length >= 30 };
}

export async function suggest({ query }) {
  const term = String(query || "").trim();
  if (!term) return [];
  try {
    return (await searchTracks(term, 0)).slice(0, 10).map((track) => `${track.artists[0].name} - ${track.name}`);
  } catch (error) {
    return [];
  }
}

export async function lyrics() {
  return { lrc: "" };
}

export async function stream({ id }) {
  const slug = String(id || "").replace(/^\/play\//, "").replace(/\.html$/, "");
  if (!slug) throw fail("unavailable", "无效的歌曲编号");
  const html = await pageHtml(`/play/${slug}.html`);
  const match = html.match(/danceFilePath\s*=\s*["']([^"']+)/i);
  if (!match) throw fail("unavailable", "这首歌暂时没有可用的音频");

  // 站点目前是 Base64 → XOR("1121") → Base64；若以后改成直接给路径，则回退到原文。
  let path = "";
  try {
    path = decodeDance(match[1]);
  } catch (error) {
    path = "";
  }
  const raw = unescapeHtml(match[1]).trim();
  if (!path || (!path.startsWith("/") && !path.startsWith("http"))) {
    if (/^(?:\/|https?:\/\/)/i.test(raw)) path = raw;
  }
  if (!path) throw fail("unavailable", "音频地址解析失败");

  const url = path.startsWith("http") ? path : AUDIO_BASE + encodePath(path.startsWith("/") ? path : "/" + path);
  const ext = (path.split("?")[0].match(/\.([0-9a-z]+)$/i) || [])[1];
  return {
    url,
    type: ext ? ext.toLowerCase() : "mp3",
    headers: { referer: `${BASE}/play/${slug}.html` },
  };
}

export function like({ id, on }) {
  const key = String(id);
  const ids = new Set(stored("liked", []));
  const kept = stored("likedTracks", {});
  if (on) {
    ids.add(key);
    const track = trackBy(key);
    if (track) {
      kept[key] = track;
      keep("likedTracks", kept);
    }
  } else {
    ids.delete(key);
  }
  keep("liked", [...ids]);
}

export function isLiked({ ids }) {
  const liked = new Set(stored("liked", []));
  const result = {};
  for (const id of ids) result[id] = liked.has(String(id));
  return result;
}

export function liked({ offset = 0 }) {
  const ids = stored("liked", []).slice().reverse();
  const data = stored("likedTracks", {});
  const tracks = ids.map((id) => data[id]).filter(Boolean).slice(offset, offset + 60);
  return { tracks, more: ids.length > offset + 60 };
}

export function played({ id }) {
  const key = String(id);
  const history = stored("history", []).filter((entry) => entry !== key);
  history.push(key);
  keep("history", history.slice(-40));
  const track = knownTracks.get(key);
  if (track) {
    const data = stored("historyTracks", {});
    data[key] = track;
    const ids = new Set(history.slice(-40));
    for (const old of Object.keys(data)) if (!ids.has(old)) delete data[old];
    keep("historyTracks", data);
  }
}

export function recent() {
  const ids = stored("history", []).slice().reverse();
  const data = stored("historyTracks", {});
  return ids.map((id) => data[id] || knownTracks.get(id)).filter(Boolean).slice(0, 20);
}
