# 囧贼听书 — MyGo Music 插件

站点：<https://jiongzei.com/>

版本：`1.0.0`  
插件 ID：`jiongzei`

## 功能

- 首页「推荐收听」「最新上架」：从首页卡片提取，去重后展示
- 分类浏览：言情、武侠、悬疑、历史、军事、评书、相声小品、百家讲坛、商业财经、健康养生
- 分类分页：每页 16 部，按 `/jiongzei/<分类>-<页>.html` 翻页
- 专辑页：解析 `作者`、`播音`、`内容介绍` 和全部章节
- 搜索：站内 `search.php` 有系统安全验证，插件改用 10 个分类首页 + 首页的本地目录匹配
- 播放：单集页 `/play/<vid>-0-<part>.html` 里的 `var now` 直接作为音频地址，多数为 m4a

## 播放链路

```text
专辑：https://jiongzei.com/tingshu/<id>.html
单集：https://jiongzei.com/play/<vid>-0-<part>.html
音频：单集页 var now = "https://aod.cos.tx.xmcdn.com/...m4a"
```

插件从单集页读取 `var now`，按扩展名返回 `m4a` / `mp3` / `aac`，并带站点 Referer 与浏览器 UA。

## 已知限制

- 站内搜索会触发系统安全验证，插件不绕过验证，只搜索本地目录（约 250 部）。
- 站点部分老专辑的喜马 CDN 文件已失效（返回 `NoSuchKey`），播放会失败；新专辑正常。例如《百听不厌丨水浒传》第一集实测 `HTTP 200 audio/x-m4a`。
- 专辑页可能一次列出数百集（如《掌家小农女》697 集），首屏解析会稍慢。
- 分类共 10 个；首页导航没有的戏曲、儿童、鬼故事等分类未纳入。

## 安装

把 `囧贼听书-mygo插件.zip` 放进 MyGo 插件目录，或在应用内选择本地插件安装。

## 文件

```text
jiongzei-plugin/
├── plugin.json
├── index.js
├── README.md
└── locales/
    └── zh-CN.json
```
