// 115网盘（115.com）— MyGo Music 插件
//
// 115 没有公开的「在线听书」接口，这里把网盘当成曲库：
//   一个文件夹 = 一张专辑，文件夹里的音频文件 = 曲目。
//
// 接口全部来自 115 网页版（webapi.115.com，Cookie 鉴权），
// 与 lvzhenbo/115-plus-desktop 用的是同一套 115 后端，只是那个客户端走
// 开放平台（proapi.115.com + OAuth access_token，需要 AppID/AppKey），
// 普通用户拿不到 AppID，所以插件改走网页版 Cookie：
//
//   GET  /files?aid=1&cid=<目录>&offset=&limit=&show_dir=&type=3   列目录/列音频
//   GET  /files/download?pickcode=<提取码>                          取下载直链
//   GET  /files/search?search_value=<词>&cid=<目录>                 站内搜索
//   GET  /user/info                                                账号信息（可失败）
//
// 登录用 host.webSignIn 打开 115 网页扫码，拿 UID / CID / SEID 三个 Cookie；
// 也可以在设置里直接粘贴整段 Cookie。
// 下载直链有效期不长，这里缓存 20 分钟，到点重新申请。

const API = "https://webapi.115.com";
const WEB = "https://115.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REFERER = WEB + "/";
const PAGE_SIZE = 1000;
const STREAM_TTL = 20 * 60 * 1000;
const AUDIO_EXT = new Set([
  "mp3", "m4a", "m4b", "aac", "flac", "wav", "ape", "ogg", "oga", "opus",
  "wma", "amr", "aif", "aiff", "tta", "wv", "dsf", "dff", "mgg", "mid",
]);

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

// ---------- 登录 ----------

function normalizeCookie(raw) {
  const value = String(raw || "")
    .trim()
    .replace(/^cookie\s*:\s*/i, "")
    .replace(/\r?\n/g, "; ");
  if (!value || !value.includes("=")) return "";
  return value
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.includes("="))
    .join("; ");
}

function currentCookie() {
  return normalizeCookie(host.setting("cookie")) || normalizeCookie(stored("authCookie", ""));
}

function forgetCookie() {
  keep("authCookie", "");
  keep("account", null);
  keep("dirNames", {});
  keep("dirParents", {});
}

function isAuthError(data) {
  const code = Number((data && (data.errno || data.errNo || data.code)) || 0);
  const message = String((data && (data.error || data.message)) || "");
  if (code === 990001 || code === 40140125 || code === 40140121) return true;
  return /登录|login/i.test(message) && (data.state === false || data.state === 0);
}

export async function signIn() {
  if (typeof host.webSignIn !== "function") {
    throw fail("signIn", "当前客户端不支持网页登录，请在设置里粘贴 115 Cookie");
  }
  let cookie = "";
  try {
    const result = await host.webSignIn({
      url: WEB + "/",
      cookiesOf: API + "/files",
      until: ["UID", "CID", "SEID"],
      userAgent: UA,
    });
    cookie = normalizeCookie(result && result.cookie);
  } catch (error) {
    throw fail("signIn", (error && error.message) || "115 登录失败");
  }
  if (!cookie) throw fail("signIn", "没有拿到 115 登录 Cookie，请重试");
  const account = await verify(cookie);
  keep("authCookie", cookie);
  keep("account", account);
  return account;
}

async function downloadInfo(pickcode) {
  const cookie = currentCookie();
  if (!cookie) throw fail("signIn", "请先登录 115 网盘");
  const url = API + "/files/download?pickcode=" + encodeURIComponent(String(pickcode));
  let response;
  try {
    response = await fetch(url, {
      headers: {
        cookie,
        referer: REFERER,
        "user-agent": UA,
        accept: "application/json, text/plain, */*",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.6",
      },
      redirect: "follow",
    });
  } catch (error) {
    throw fail("unavailable", "连不上 115：" + ((error && error.message) || "网络错误"));
  }
  if (!response.ok) throw fail("unavailable", "115 返回 HTTP " + response.status);
  let cookies = [];
  try {
    const list =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [response.headers.get("set-cookie") || ""];
    cookies = list.map((line) => String(line || "").split(";")[0].trim()).filter(Boolean);
  } catch (_) {
    cookies = [];
  }
  let data;
  try {
    data = JSON.parse(await response.text());
  } catch (_) {
    throw fail("unavailable", "115 返回的数据解析失败");
  }
  if (isAuthError(data)) {
    forgetCookie();
    throw fail("signIn", "115 登录已失效，请重新登录");
  }
  return { data, cookies };
}

async function verify(cookie) {
  try {
    const data = await apiGet("/user/info", {}, cookie);
    if (data && data.state) {
      const info = data.data || {};
      return {
        id: String(info.user_id || info.uid || ""),
        name: String(info.user_name || info.nickname || info.user_nick || "115 用户"),
        imageUrl: String(info.headimg || info.face || ""),
        page: "account",
      };
    }
  } catch (_) {
    // 账号信息拿不到不算登录失败，下面用文件列表兜底。
  }
  return { id: "", name: "115 用户", imageUrl: "", page: "account" };
}

export async function setSetting({ key, value } = {}) {
  if (key !== "cookie") return;
  const cookie = normalizeCookie(value);
  if (!cookie) {
    forgetCookie();
    return;
  }
  const account = await verify(cookie);
  keep("authCookie", cookie);
  keep("account", account);
}

export function account() {
  return stored("account", null) || null;
}

// ---------- 网络 ----------

async function apiGet(path, params, cookieOverride) {
  const cookie = cookieOverride || currentCookie();
  if (!cookie) throw fail("signIn", "请先登录 115 网盘（设置里粘贴 Cookie，或用网页扫码登录）");
  const query = Object.entries(params || {})
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => key + "=" + encodeURIComponent(String(value)))
    .join("&");
  const url = API + path + (query ? "?" + query : "");
  let response;
  try {
    response = await fetch(url, {
      headers: {
        cookie,
        referer: REFERER,
        "user-agent": UA,
        accept: "application/json, text/plain, */*",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.6",
      },
      redirect: "follow",
    });
  } catch (error) {
    throw fail("unavailable", "连不上 115：" + ((error && error.message) || "网络错误"));
  }
  if (!response.ok) throw fail("unavailable", "115 返回 HTTP " + response.status);
  const text = await response.text();
  if (!text || text[0] !== "{") {
    throw fail("unavailable", "115 返回了网页而不是数据（Cookie 可能已失效）");
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    throw fail("unavailable", "115 返回的数据解析失败");
  }
  if (isAuthError(data)) {
    forgetCookie();
    throw fail("signIn", "115 登录已失效，请重新登录");
  }
  return data;
}

// ---------- 目录 ----------

function rootCid() {
  const raw = String(host.setting("rootCid") || "").trim();
  return /^\d+$/.test(raw) ? raw : "0";
}

function extOf(name) {
  const match = String(name || "").match(/\.([a-z0-9]{1,5})$/i);
  return match ? match[1].toLowerCase() : "";
}

function isAudio(name) {
  return AUDIO_EXT.has(extOf(name));
}

function isFolderItem(item) {
  if (!item) return false;
  // 115 的目录项同样带 18 位 pc，不能用 pc 判断；fc=0 才是文件夹，fc=1 是文件
  const fc = item.fc === undefined || item.fc === null ? "" : String(item.fc);
  if (fc === "0") return true;
  if (fc === "1") return false;
  if (/^\d+$/.test(String(item.cid || "")) && !extOf(item.n)) return true;
  return false;
}

function folderCidOf(item) {
  const cid = String((item && (item.cid || item.cid_str)) || "");
  return /^\d+$/.test(cid) ? cid : "";
}

function rememberDir(cid, name, parentCid) {
  if (!/^\d+$/.test(String(cid || ""))) return;
  const names = stored("dirNames", {});
  const parents = stored("dirParents", {});
  names[cid] = String(name || ("目录 " + cid));
  if (!parents[cid] && parentCid !== undefined && parentCid !== null) parents[cid] = String(parentCid);
  const keys = Object.keys(names);
  if (keys.length > 800) {
    for (const old of keys.slice(0, keys.length - 800)) {
      delete names[old];
      delete parents[old];
    }
  }
  keep("dirNames", names);
  keep("dirParents", parents);
}

function dirName(cid) {
  if (String(cid) === "0") return "根目录";
  const names = stored("dirNames", {});
  return names[String(cid)] || ("目录 " + cid);
}

function parentOf(cid) {
  const parents = stored("dirParents", {});
  const value = parents[String(cid)];
  return value === undefined ? "" : value;
}

async function listFiles(cid, offset, { audioOnly = false } = {}) {
  const params = {
    aid: 1,
    cid: String(cid),
    o: "user_ptime",
    asc: 0,
    offset: Math.max(0, Number(offset) || 0),
    limit: PAGE_SIZE,
    show_dir: audioOnly ? 0 : 1,
    code: 0,
    scid: 0,
    snap: 0,
    natsort: 1,
    record_open_time: 1,
    source: "file",
    format: "json",
    star: 0,
  };
  if (audioOnly) params.type = 3;
  const data = await apiGet("/files", params);
  if (!data || data.state === false) {
    throw fail("unavailable", String((data && (data.error || data.message)) || "115 目录读取失败"));
  }
  const items = Array.isArray(data.data) ? data.data : [];
  const count = Number(data.count || items.length);
  return {
    items,
    count,
    hasMore: items.length >= PAGE_SIZE && (Number(offset) || 0) + items.length < count,
  };
}

async function listAudio(cid, offset) {
  // type=3 不按 cid 生效，只能整夹拉取后本地过滤音频
  const page = await listFiles(cid, offset);
  const items = page.items.filter((item) => !isFolderItem(item) && isAudio(item.n));
  const start = Math.max(0, Number(offset) || 0);
  const hasMore = page.items.length >= PAGE_SIZE && start + page.items.length < page.count;
  return { items, count: page.count, hasMore };
}

// ---------- 模型转换 ----------

function fileId(item) {
  return "f:" + String(item.pc || "");
}

function folderId(cid) {
  return "d:" + String(cid);
}

function audioShow(item, parentCid) {
  const name = String(item.n || "");
  return {
    id: fileId(item),
    name: name.replace(/\.([a-z0-9]{1,5})$/i, ""),
    imageUrl: "",
    description: "115 网盘 · " + dirName(parentCid) + " · " + formatSize(item.s),
    category: extOf(name).toUpperCase(),
    total: 1,
  };
}

function folderShow(cid, name, count) {
  return {
    id: folderId(cid),
    name: name || dirName(cid),
    imageUrl: "",
    description: "115 网盘文件夹" + (count ? " · " + count + " 个音频" : ""),
    category: "文件夹",
    total: Number(count) || 0,
  };
}

function formatSize(bytes) {
  const size = Number(bytes);
  if (!size || size <= 0) return "";
  if (size < 1024) return size + " B";
  if (size < 1024 * 1024) return (size / 1024).toFixed(0) + " KB";
  if (size < 1024 * 1024 * 1024) return (size / 1024 / 1024).toFixed(1) + " MB";
  return (size / 1024 / 1024 / 1024).toFixed(2) + " GB";
}

function albumOf(show) {
  return {
    id: show.id,
    name: show.name,
    imageUrl: show.imageUrl || "",
    artists: [{ id: "pan115", name: "115 网盘" }],
  };
}

const knownTracks = new Map();
const knownShows = new Map();

function rememberShow(show) {
  rememberShows([show]);
}

function rememberShows(list) {
  if (!list || !list.length) return;
  const data = stored("showMeta", {});
  for (const show of list) {
    if (!show || !show.id) continue;
    knownShows.set(show.id, show);
    data[show.id] = show;
  }
  const keys = Object.keys(data);
  if (keys.length > 600) for (const old of keys.slice(0, keys.length - 600)) delete data[old];
  keep("showMeta", data);
}

function showMeta(id) {
  return knownShows.get(id) || stored("showMeta", {})[id] || null;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return "";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n) => (n < 10 ? "0" + n : String(n));
  return h ? h + ":" + pad(m) + ":" + pad(sec) : m + ":" + pad(sec);
}

function toEpisode(show, item, index) {
  const album = albumOf(show);
  const seconds = Number(item.audio_play_long || item.play_long || 0);
  const format = (extOf(item.n) || String(item.ico || "")).toUpperCase();
  const track = {
    id: fileId(item),
    name: String(item.n || "").replace(/\.([a-z0-9]{1,5})$/i, "") || "第" + (index + 1) + "首",
    artists: album.artists,
    album,
    duration: seconds > 0 ? seconds * 1000 : 0,
    showId: show.id,
    description: [
      format,
      formatDuration(seconds),
      formatSize(item.s),
      item.t ? String(item.t).slice(0, 10) : "",
    ]
      .filter(Boolean)
      .join(" · "),
  };
  knownTracks.set(track.id, track);
  return track;
}

function linkFor(dirCid, page) {
  return "dir:" + dirCid + ":" + page;
}

function dirLinks(cid, page, hasMore) {
  const links = [];
  if (String(cid) !== rootCid()) {
    const parent = parentOf(cid);
    if (parent !== "") links.push({ title: "上一级：" + dirName(parent), page: linkFor(parent, 1) });
  }
  links.push({ title: "网盘根目录", page: "root" });
  if (page > 1) links.push({ title: "上一页", page: linkFor(cid, page - 1) });
  if (hasMore) links.push({ title: "下一页", page: linkFor(cid, page + 1) });
  return links;
}

// ---------- 首页 / 浏览 ----------

export async function home() {
  const cookie = currentCookie();
  if (!cookie) throw fail("signIn", "请先登录 115 网盘");
  const cid = rootCid();
  const page = await listFiles(cid, 0);
  const folders = [];
  const audios = [];
  for (const item of page.items) {
    if (isFolderItem(item)) {
      const id = folderCidOf(item);
      if (!id) continue;
      rememberDir(id, item.n, cid);
      folders.push(folderShow(id, String(item.n || "")));
    } else if (isAudio(item.n)) {
      audios.push(audioShow(item, cid));
    }
  }
  rememberShows([...folders, ...audios]);
  const gotAccount = stored("account", null);

  return {
    title: "115 网盘",
    subtitle: gotAccount && gotAccount.name ? gotAccount.name + " · " + dirName(cid) : dirName(cid),
    description:
      "把 115 网盘当曲库：文件夹是专辑，里面的音频是曲目。音频从 115 直链播放，下载地址每次现开、缓存 20 分钟。",
    sections: [
      { title: "文件夹", shows: folders, empty: "这个目录下没有子文件夹" },
      { title: "音频文件", shows: audios, empty: "这个目录下没有音频" },
      {
        title: "去哪里找",
        links: [
          { title: "浏览整个目录（" + dirName(cid) + "）", page: "root" },
          { title: "我的订阅", page: "shows" },
        ],
      },
    ],
    account: gotAccount,
  };
}

function summarize(items, parentCid, { foldersToo }) {
  const folders = [];
  const audios = [];
  for (const item of items) {
    if (isFolderItem(item)) {
      if (!foldersToo) continue;
      const id = folderCidOf(item);
      if (!id) continue;
      rememberDir(id, item.n, parentCid);
      folders.push(folderShow(id, String(item.n || "")));
    } else if (isAudio(item.n)) {
      audios.push(audioShow(item, parentCid));
    }
  }
  rememberShows(audios);
  return { folders, audios };
}

async function dirPage(cid, pageNumber) {
  const page = Math.max(1, Number(pageNumber) || 1);
  const offset = (page - 1) * PAGE_SIZE;
  const data = await listFiles(cid, offset);
  const { folders, audios } = summarize(data.items, cid, { foldersToo: true });
  if (page === 1 && !folders.length && !audios.length) {
    throw fail("unavailable", dirName(cid) + " 里没有文件夹或音频文件");
  }
  const sections = [];
  if (folders.length) sections.push({ title: "文件夹", shows: folders });
  sections.push({ title: "音频文件", shows: audios, empty: "这个目录下没有音频" });
  sections.push({ title: "返回 / 翻页", links: dirLinks(cid, page, data.hasMore) });
  return {
    title: dirName(cid) + (page > 1 ? " · 第 " + page + " 页" : ""),
    subtitle: "共 " + data.count + " 项，其中音频可播",
    sections,
  };
}

export async function browse({ page } = {}) {
  const raw = String(page || "root");
  if (raw === "root") return dirPage(rootCid(), 1);
  const match = raw.match(/^dir:(\d+):(\d+)$/);
  if (match) return dirPage(match[1], match[2]);
  if (raw === "shows") return { title: "我的订阅", sections: [{ title: "我的订阅", shows: await shows() }] };
  throw fail("unavailable", "没有这个页面：" + raw);
}

// ---------- 专辑 / 单曲 ----------

const folderTracksCache = new Map();

// 一个文件夹里的音频；若直接没有音频（音频都在子文件夹里），顺带扫一层子文件夹
async function collectFolderAudio(cid) {
  const key = String(cid);
  const hit = folderTracksCache.get(key);
  if (hit) return hit;
  const audios = [];
  let folders = [];
  let count = 0;
  const page = await listFiles(cid, 0);
  count = page.count;
  for (const item of page.items) {
    if (isFolderItem(item)) {
      const sub = folderCidOf(item);
      if (sub) folders.push({ cid: sub, name: String(item.n || "") });
    } else if (isAudio(item.n)) {
      audios.push(item);
    }
  }
  if (!audios.length && folders.length && folders.length <= 40) {
    for (const folder of folders) {
      try {
        const sub = await listFiles(folder.cid, 0);
        rememberDir(folder.cid, folder.name, cid);
        for (const item of sub.items) {
          if (!isFolderItem(item) && isAudio(item.n)) audios.push(item);
        }
      } catch (_) {
        // 单个子目录读失败不影响其它
      }
    }
  }
  folderTracksCache.set(key, audios);
  if (folderTracksCache.size > 30) folderTracksCache.delete(folderTracksCache.keys().next().value);
  return audios;
}

async function openFolder(cid, offset) {
  const show = showMeta(folderId(cid)) || folderShow(cid);
  const start = Math.max(0, Number(offset) || 0);
  const audio = await collectFolderAudio(cid);
  const chunk = audio.slice(start, start + 300);
  const tracks = chunk.map((item, i) => toEpisode(show, item, start + i));
  return { show, tracks, count: audio.length, hasMore: start + chunk.length < audio.length };
}

function openFile(pickcode) {
  const id = "f:" + pickcode;
  const show = showMeta(id) || {
    id,
    name: "单曲",
    imageUrl: "",
    description: "115 网盘单曲",
    category: "",
    total: 1,
  };
  const name = knownTracks.get(id) ? knownTracks.get(id).name : show.name;
  const item = { n: name, pc: pickcode, s: 0 };
  return { show, tracks: [toEpisode(show, item, 0)], count: 1, hasMore: false };
}

export async function album({ id } = {}) {
  const key = String(id || "");
  if (key.startsWith("d:")) {
    const cid = key.slice(2);
    if (!/^\d+$/.test(cid)) throw fail("unavailable", "文件夹编号不正确");
    const data = await openFolder(cid, 0);
    rememberShow(data.show);
    return { album: albumOf(data.show), tracks: data.tracks };
  }
  if (key.startsWith("f:")) {
    const data = openFile(key.slice(2));
    rememberShow(data.show);
    return { album: albumOf(data.show), tracks: data.tracks };
  }
  throw fail("unavailable", "专辑编号不正确：" + key);
}

export async function show({ id, offset = 0 } = {}) {
  const key = String(id || "");
  if (key.startsWith("d:")) {
    const cid = key.slice(2);
    if (!/^\d+$/.test(cid)) throw fail("unavailable", "文件夹编号不正确");
    const data = await openFolder(cid, offset);
    rememberShow(data.show);
    return { show: data.show, episodes: data.tracks, more: data.hasMore };
  }
  if (key.startsWith("f:")) {
    const data = openFile(key.slice(2));
    rememberShow(data.show);
    return { show: data.show, episodes: data.tracks, more: false };
  }
  throw fail("unavailable", "专辑编号不正确：" + key);
}

export async function subscribeShow({ id, on } = {}) {
  const key = String(id || "").trim();
  if (!key) return;
  const ids = new Set(stored("subscribed", []));
  if (on) {
    ids.add(key);
    const show = showMeta(key);
    if (show) {
      const data = stored("showMeta", {});
      data[key] = show;
      keep("showMeta", data);
    }
  } else ids.delete(key);
  keep("subscribed", [...ids]);
}

export async function shows() {
  const ids = stored("subscribed", []).slice().reverse();
  const list = ids.map((id) => showMeta(id)).filter(Boolean);
  if (list.length) return list;
  const page = await listFiles(rootCid(), 0);
  const { folders, audios } = summarize(page.items, rootCid(), { foldersToo: true });
  return [...folders, ...audios].slice(0, 30);
}

// ---------- 搜索 ----------

function localIndexMatches(term) {
  const data = stored("showMeta", {});
  const list = Object.values(data).filter((item) => item && item.name);
  return list.filter((item) => item.name.toLowerCase().includes(term));
}

async function searchPage(keyword, pageNumber) {
  const term = String(keyword || "").trim();
  if (!term) throw fail("unavailable", "请先输入关键词");
  const page = Math.max(1, Number(pageNumber) || 1);
  let items = [];
  let total = 0;
  try {
    const data = await apiGet("/files/search", {
      aid: 1,
      cid: rootCid(),
      search_value: term,
      limit: 30,
      offset: (page - 1) * 30,
      type: 3,
      source: "file",
      format: "json",
    });
    if (data && data.state !== false) {
      items = (Array.isArray(data.data) ? data.data : []).filter((item) => !isFolderItem(item) && isAudio(item.n));
      total = Number(data.count || items.length);
    }
  } catch (error) {
    if (error && error.code === "signIn") throw error;
    items = [];
  }
  if (!items.length && page === 1) {
    const local = localIndexMatches(term.toLowerCase());
    if (local.length) {
      return {
        title: "搜索「" + term + "」",
        subtitle: "115 搜索没有结果，下面是看过/订阅过的本地索引",
        sections: [{ title: "本地索引", shows: local.slice(0, 30) }],
      };
    }
  }
  return {
    title: "搜索「" + term + "」",
    subtitle: total ? "共 " + total + " 个结果" : "没有找到音频",
    sections: [
      {
        title: "音频",
        shows: items.map((item) => audioShow(item, rootCid())),
        empty: "没有找到音频；115 搜索只覆盖当前根目录，换个词或把根目录设小一点试试",
      },
      {
        title: "翻页",
        links: [
          page > 1 ? { title: "上一页", page: "search:" + encodeURIComponent(term) + ":" + (page - 1) } : null,
          items.length >= 30 && page * 30 < Math.max(total, page * 30 + 1)
            ? { title: "下一页", page: "search:" + encodeURIComponent(term) + ":" + (page + 1) }
            : null,
        ].filter(Boolean),
      },
    ],
  };
}

export async function search({ keyword, page, query, kind } = {}) {
  const word = keyword || query || "";
  if (kind === "tracks") return { tracks: [], more: false };
  if (kind === "albums") {
    const result = await searchPage(word, page);
    return { albums: result.sections[0].shows || [], more: false };
  }
  return searchPage(word, page);
}

export async function suggest({ query } = {}) {
  const term = String(query || "").trim().toLowerCase();
  if (!term) return [];
  const local = localIndexMatches(term).slice(0, 10).map((item) => item.name);
  if (local.length) return local;
  try {
    const data = await apiGet("/files/search", {
      aid: 1,
      cid: rootCid(),
      search_value: term,
      limit: 10,
      offset: 0,
      type: 3,
      source: "file",
      format: "json",
    });
    return (Array.isArray(data.data) ? data.data : [])
      .filter((item) => !isFolderItem(item) && isAudio(item.n))
      .slice(0, 10)
      .map((item) => String(item.n || "").replace(/\.([a-z0-9]{1,5})$/i, ""));
  } catch (_) {
    return [];
  }
}

// ---------- 播放 ----------

const streamCache = new Map();

async function downloadUrl(pickcode) {
  const hit = streamCache.get(pickcode);
  if (hit && Date.now() - hit.at < STREAM_TTL) return hit;
  const { data, cookies } = await downloadInfo(pickcode);
  const payload = (data && data.data) || data || {};
  const url = String(payload.file_url || (data && data.file_url) || payload.url || "");
  if (!data || data.state === false || !url) {
    throw fail("unavailable", "115 没有给出下载地址：" + String((data && (data.error || data.message)) || "未知原因"));
  }
  const entry = { url, cookies, at: Date.now() };
  streamCache.set(pickcode, entry);
  if (streamCache.size > 60) {
    const oldest = [...streamCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) streamCache.delete(oldest[0]);
  }
  return entry;
}

export async function stream({ id } = {}) {
  const key = String(id || "");
  if (!key.startsWith("f:")) throw fail("unavailable", "这不是 115 的文件：" + key);
  const pickcode = key.slice(2).replace(/^\/+/, "");
  if (!pickcode) throw fail("unavailable", "文件提取码为空");
  const track = knownTracks.get(key);
  const info = await downloadUrl(pickcode);
  const url = info.url;
  const path = String(url).split("?")[0].toLowerCase();
  let type = extOf(path) || "mp3";
  if (track) {
    const guess = extOf(track.name);
    if (guess && AUDIO_EXT.has(guess)) type = guess;
  }
  if (type === "m4b") type = "m4a";
  const cookie = [currentCookie()].concat(info.cookies || []).filter(Boolean).join("; ");
  return {
    url,
    type,
    headers: {
      referer: REFERER,
      "user-agent": UA,
      cookie,
    },
  };
}

// ---------- 喜欢 / 历史 ----------

export function like({ id, on } = {}) {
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
  } else ids.delete(key);
  keep("liked", [...ids]);
}

export function isLiked({ ids } = {}) {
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

export function played({ id } = {}) {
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
