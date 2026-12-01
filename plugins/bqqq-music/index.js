// 显示名：轻轻音乐网（bqqq-music）
// 轻轻音乐网（https://www.bqqq.cc/）— MyGo Music 插件
//
// 站点本身是静态壳，搜索、详情、播放地址、歌词、歌单都走公开接口：
//   https://puduoduo.top/api.php?act=searchmusic|songdetail|musicurl|lyric|playlist
// 首页的「新歌速递」从 www.bqqq.cc 首页 HTML 里取，接口只作为兜底。

const SITE = "https://www.bqqq.cc";
const API = "https://puduoduo.top/api.php";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PAGE_SIZE = 60;
const CACHE_TTL = 5 * 60 * 1000;
const LATEST_TTL = 5 * 60 * 1000;

const t = (text) => host.t(text);

function fail(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const cache = new Map();
let latestCache = null;

function cached(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.data;
  return null;
}

function keep(key, data) {
  cache.set(key, { data, at: Date.now() });
  if (cache.size > 80) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) cache.delete(oldest[0]);
  }
}

function queryString(params) {
  return Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
}

async function api(params, attempt = 0) {
  const url = `${API}?${queryString(params)}`;
  const hit = cached(url);
  if (hit) return hit;

  let response;
  try {
    response = await fetch(url, {
      headers: {
        "user-agent": UA,
        accept: "application/json,text/plain,*/*",
        referer: `${SITE}/`,
      },
    });
  } catch (error) {
    if (attempt < 2) {
      await wait(500 + attempt * 400);
      return api(params, attempt + 1);
    }
    throw fail("unavailable", `连不上轻轻音乐网接口：${error && error.message ? error.message : error}`);
  }

  if (!response.ok) {
    if (attempt < 2) {
      await wait(500 + attempt * 400);
      return api(params, attempt + 1);
    }
    throw fail("upstream", `轻轻音乐网接口返回 HTTP ${response.status}`);
  }

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    if (attempt < 2) {
      await wait(500 + attempt * 400);
      return api(params, attempt + 1);
    }
    throw fail("unavailable", "轻轻音乐网接口返回了无法解析的内容");
  }

  if (!data || data.code !== 200) {
    throw fail("unavailable", data && data.message ? String(data.message) : "轻轻音乐网接口暂时不可用");
  }
  keep(url, data);
  return data;
}

function clean(value) {
  return String(value == null ? "" : value)
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function https(url) {
  if (!url) return "";
  let out = String(url).trim();
  if (out.startsWith("//")) out = "https:" + out;
  if (/^http:\/\//i.test(out)) out = "https://" + out.slice(7);
  return out;
}

function artistsOf(value) {
  const raw = Array.isArray(value) ? value : [value];
  const names = [];
  for (const item of raw) {
    const text = clean(item);
    if (!text) continue;
    for (const name of text.split(/\s*\/\s*|\s*、\s*|\s*&\s*/)) {
      const one = clean(name);
      if (one && !names.includes(one)) names.push(one);
    }
  }
  return names.map((name) => ({ id: "", name }));
}

function albumOf(name, cover) {
  return { id: "", name: clean(name) || "未命名专辑", imageUrl: https(cover) };
}

function trackOf(item) {
  const id = String((item && item.id) || "");
  if (!id) return null;
  const name = clean(item.name);
  if (!name) return null;
  return {
    id,
    name,
    artists: artistsOf(item.artists || item.artist),
    album: albumOf(item.album || name, item.picUrl || item.cover || ""),
    duration: Number(item.duration || 0) || 0,
    url: "",
  };
}

const knownTracks = new Map();

function remember(tracks) {
  for (const track of tracks || []) if (track && track.id) knownTracks.set(track.id, track);
}

function trackBy(id) {
  return knownTracks.get(id) || stored("likedTracks", {})[id] || stored("historyTracks", {})[id] || null;
}

function stored(key, fallback) {
  const value = host.storage.get(key);
  return value === undefined || value === null ? fallback : value;
}

function rememberStorage(key, value) {
  host.storage.set(key, value);
}

// 站点导航里的五个歌单；歌单 id 是网易云榜单 id。
const CHARTS = [
  { id: "3778678", label: "Hot chart", description: "华语热歌" },
  { id: "19723756", label: "Rising chart", description: "流行飙升" },
  { id: "5059644681", label: "Japanese chart", description: "日语精选" },
  { id: "2809513713", label: "Western chart", description: "欧美热歌" },
  { id: "5059633707", label: "Rock chart", description: "摇滚精选" },
];

function chartById(id) {
  return CHARTS.find((item) => item.id === String(id)) || null;
}

async function playlistData(id) {
  const data = await api({ act: "playlist", id });
  const playlist = data && data.data;
  if (!playlist || !Array.isArray(playlist.tracks)) {
    throw fail("unavailable", "这个歌单暂时无法读取");
  }
  const tracks = playlist.tracks.map(trackOf).filter(Boolean);
  remember(tracks);
  return {
    id: String(playlist.id || id),
    name: clean(playlist.name),
    imageUrl: https(playlist.coverImgUrl || ""),
    description: clean(playlist.description || ""),
    trackCount: Number(playlist.trackCount || tracks.length) || tracks.length,
    tracks,
  };
}

async function enrichCovers(tracks) {
  const pending = (tracks || []).filter((track) => track && track.id && !track.album.imageUrl);
  let next = 0;
  async function worker() {
    while (next < pending.length) {
      const track = pending[next++];
      try {
        const data = await api({ act: "songdetail", id: track.id });
        const info = (data && data.data) || {};
        if (info.cover) track.album.imageUrl = https(info.cover);
        if (info.name) track.name = clean(info.name);
        if (info.artists) track.artists = artistsOf(info.artists);
      } catch (error) {
        // 单首详情失败不影响整个列表，缺封面就留空。
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, pending.length) }, worker));
  return tracks;
}

async function latestTracks() {
  if (latestCache && Date.now() - latestCache.at < LATEST_TTL) return latestCache.tracks;
  const tracks = [];
  try {
    const response = await fetch(`${SITE}/`, {
      headers: {
        "user-agent": UA,
        accept: "text/html,application/xhtml+xml",
        referer: `${SITE}/`,
      },
    });
    if (!response.ok) throw fail("upstream", `首页 HTTP ${response.status}`);
    const html = await response.text();
    const re =
      /<a\s+href="\/player\.html\?id=(\d+)"\s+class="listen-song">([\s\S]*?)<\/a>\s*<span\s+class="listen-time">([\s\S]*?)<\/span>/gi;
    let match;
    const seen = new Set();
    while ((match = re.exec(html))) {
      const id = match[1];
      if (seen.has(id)) continue;
      const track = trackOf({ id, name: clean(match[2]), artists: clean(match[3]) });
      if (track) {
        seen.add(id);
        tracks.push(track);
      }
    }
    if (tracks.length) {
      await enrichCovers(tracks);
      remember(tracks);
    }
  } catch (error) {
    // 首页 HTML 失败时返回空数组，首页其余部分仍然可用。
  }
  latestCache = { at: Date.now(), tracks };
  return tracks;
}

function chartPage(chart, offset) {
  return playlistData(chart.id).then((playlist) => {
    const start = Math.max(0, Number(offset) || 0);
    const page = playlist.tracks.slice(start, start + PAGE_SIZE);
    const next = start + PAGE_SIZE < playlist.tracks.length ? start + PAGE_SIZE : 0;
    const title = playlist.name || t(chart.label);
    return {
      title,
      subtitle: `${t(chart.description)} · ${playlist.trackCount} 首`,
      imageUrl: playlist.imageUrl,
      description: playlist.description || `${t(chart.description)}，来自轻轻音乐网。`,
      sections: [
        {
          title,
          tracks: page,
          morePage: next ? `chart:${chart.id}:${next}` : "",
          pageTitle: title,
          subtitle: next ? `第 ${Math.floor(start / PAGE_SIZE) + 1} 页` : "",
        },
      ],
    };
  });
}

function chartsPage() {
  return Promise.all(
    CHARTS.map(async (chart) => {
      try {
        const playlist = await playlistData(chart.id);
        return {
          title: playlist.name || t(chart.label),
          subtitle: `${t(chart.description)} · ${playlist.trackCount} 首`,
          imageUrl: playlist.imageUrl,
          tracks: playlist.tracks.slice(0, 8),
          morePage: `chart:${chart.id}`,
        };
      } catch (error) {
        return null;
      }
    }),
  ).then((sections) => {
    const filled = sections.filter(Boolean);
    filled.push({
      title: t("All charts"),
      links: CHARTS.map((chart) => ({
        title: t(chart.label),
        subtitle: t(chart.description),
        page: `chart:${chart.id}`,
      })),
    });
    return {
      title: t("Charts"),
      subtitle: "轻轻音乐网 · 网易云榜单",
      description: "热歌、飙升、日语、欧美与摇滚五个榜单，点开即可播放。",
      sections: filled,
    };
  });
}

export async function home() {
  const sections = [];
  for (const chart of CHARTS.slice(0, 2)) {
    try {
      const playlist = await playlistData(chart.id);
      if (playlist.tracks.length) {
        sections.push({
          title: playlist.name || t(chart.label),
          subtitle: `${playlist.trackCount} 首 · ${t(chart.description)}`,
          imageUrl: playlist.imageUrl,
          tracks: playlist.tracks.slice(0, 12),
          morePage: `chart:${chart.id}`,
          pageTitle: playlist.name || t(chart.label),
        });
      }
    } catch (error) {
      // 单个榜单失败不影响首页。
    }
  }

  const latest = await latestTracks();
  if (latest.length) {
    sections.push({
      title: t("New releases"),
      subtitle: "轻轻音乐网首页新歌速递",
      tracks: latest.slice(0, 12),
      morePage: "latest",
      pageTitle: t("New releases"),
    });
  }

  sections.push({
    title: t("Genres"),
    links: CHARTS.map((chart) => ({
      title: t(chart.label),
      subtitle: t(chart.description),
      page: `chart:${chart.id}`,
    })),
  });

  return {
    title: "轻轻音乐网",
    subtitle: "MP3 在线试听 · 搜索 · 歌单 · 歌词",
    description: "来自 bqqq.cc 的公开接口，歌曲、榜单与搜索均可直接播放。",
    sections,
  };
}

export async function browse({ page }) {
  const raw = String(page || "").trim();
  if (!raw || raw === "home") return home();
  if (raw === "charts") return chartsPage();
  if (raw === "latest") {
    const tracks = await latestTracks();
    return {
      title: t("New releases"),
      subtitle: `${tracks.length} 首`,
      description: "轻轻音乐网首页「新歌速递」。",
      sections: tracks.length ? [{ title: t("New releases"), tracks }] : [],
    };
  }
  const match = raw.match(/^chart:(\d+)(?::(\d+))?$/);
  if (match) {
    const chart = chartById(match[1]);
    if (!chart) throw fail("unavailable", "没有这个榜单");
    return chartPage(chart, match[2] || 0);
  }
  return {
    title: t("Charts"),
    subtitle: "轻轻音乐网",
    description: `没有找到「${raw}」，已返回榜单入口。`,
    sections: [
      {
        title: t("All charts"),
        links: CHARTS.map((chart) => ({
          title: t(chart.label),
          subtitle: t(chart.description),
          page: `chart:${chart.id}`,
        })),
      },
    ],
  };
}

export async function playlist({ id }) {
  const raw = String(id || "").replace(/^chart:/, "").split(":")[0];
  const chart = chartById(raw);
  const playlist = await playlistData(raw);
  return {
    id: `chart:${raw}`,
    name: playlist.name || (chart ? t(chart.label) : ""),
    imageUrl: playlist.imageUrl,
    description: playlist.description || (chart ? t(chart.description) : ""),
    trackCount: playlist.trackCount,
    tracks: playlist.tracks,
  };
}

export async function search({ query, kind, offset = 0 }) {
  if ((kind || "tracks") !== "tracks") return { tracks: [], more: false };
  const term = String(query || "").trim();
  if (!term) return { tracks: [], more: false };
  if (Number(offset) > 0) return { tracks: [], more: false };
  const data = await api({ act: "searchmusic", word: term, limit: 50 });
  const songs = (data.data && data.data.songs) || [];
  const tracks = songs.map(trackOf).filter(Boolean);
  remember(tracks);
  return { tracks, more: false };
}

export async function suggest({ query }) {
  const term = String(query || "").trim();
  if (!term) return [];
  try {
    const data = await api({ act: "searchmusic", word: term, limit: 8 });
    return ((data.data && data.data.songs) || [])
      .map((item) => {
        const artist = clean(item.artists || "");
        const name = clean(item.name || "");
        return artist ? `${artist} - ${name}` : name;
      })
      .filter(Boolean)
      .slice(0, 10);
  } catch (error) {
    return [];
  }
}

export async function lyrics({ id }) {
  const songId = String(id || "");
  if (!songId) return {};
  try {
    const data = await api({ act: "lyric", id: songId });
    const lrc = String((data.data && data.data.lyric) || "").trim();
    return lrc ? { lrc } : {};
  } catch (error) {
    return {};
  }
}

function trackFromId(id) {
  const songId = String(id || "");
  if (!songId) throw fail("unavailable", "缺少歌曲 id");
  return trackBy(songId) || { id: songId, name: "", artists: [], album: { id: "", name: "", imageUrl: "" }, duration: 0 };
}

export async function stream({ id, quality }) {
  const songId = String(id || "");
  if (!songId) throw fail("unavailable", "缺少歌曲 id");
  const wanted =
    quality === "lossless" || quality === "flac"
      ? "lossless"
      : quality === "high"
        ? "exhigh"
        : "standard";
  const levels = wanted === "lossless" ? ["lossless", "exhigh", "standard"] : wanted === "exhigh" ? ["exhigh", "standard"] : ["standard"];
  let lastError = null;
  for (const level of levels) {
    try {
      const data = await api({ act: "musicurl", id: songId, quality: level });
      const info = data.data || {};
      if (!info.url) throw fail("unavailable", "接口没有返回播放地址");
      const url = https(info.url);
      const path = url.split("?")[0].toLowerCase();
      const type = path.endsWith(".flac") ? "flac" : path.endsWith(".m4a") ? "m4a" : path.endsWith(".ogg") ? "ogg" : "mp3";
      const track = trackFromId(songId);
      if (track && track.id) {
        track.duration = track.duration || 0;
        knownTracks.set(track.id, track);
      }
      return {
        url,
        type,
        size: Number(info.size || 0) || undefined,
        headers: { referer: `${SITE}/` },
      };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || fail("unavailable", "这首歌暂时没有可用的音频");
}

export function like({ id, on }) {
  const ids = new Set(stored("liked", []));
  const kept = stored("likedTracks", {});
  if (on) {
    ids.add(id);
    const track = trackBy(id);
    if (track) {
      kept[id] = track;
      rememberStorage("likedTracks", kept);
    }
  } else {
    ids.delete(id);
  }
  rememberStorage("liked", [...ids]);
}

export function isLiked({ ids }) {
  const liked = new Set(stored("liked", []));
  return Object.fromEntries(ids.map((id) => [id, liked.has(id)]));
}

export function liked({ offset = 0 }) {
  const ids = stored("liked", []).slice().reverse();
  const data = stored("likedTracks", {});
  const tracks = ids.map((id) => data[id]).filter(Boolean).slice(offset, offset + PAGE_SIZE);
  return { tracks, more: ids.length > offset + PAGE_SIZE };
}

export function played({ id }) {
  const history = stored("history", []).filter((entry) => entry !== id);
  history.push(id);
  rememberStorage("history", history.slice(-40));
  const track = knownTracks.get(id);
  if (track) {
    const data = stored("historyTracks", {});
    data[id] = track;
    const ids = new Set(history.slice(-40));
    for (const key of Object.keys(data)) if (!ids.has(key)) delete data[key];
    rememberStorage("historyTracks", data);
  }
}

export function recent() {
  const ids = stored("history", []).slice().reverse();
  const data = stored("historyTracks", {});
  return ids.map((id) => data[id] || knownTracks.get(id)).filter(Boolean).slice(0, 20);
}
