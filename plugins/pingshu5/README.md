# 单田芳评书网 插件

站点：http://www.pingshu5.net

按 MyGo Music 插件规范实现。0.2.0 重写了首页界面，首页现在按**专辑卡片**展示，不再把单个章节当专辑；点进专辑后进入完整章节列表。

## 功能

- 首页：单田芳、袁阔成、连丽如评书专辑卡片，带封面
- 分类入口已按用户要求屏蔽：首页不再显示「分类」卡片区块，侧栏也移除了「分类」导航
- 搜索：`/plus/search.php?kwtype=0&q=<关键词>`，按专辑返回
- 专辑：`/pbook/<slug>/`、`/ykc/<slug>/`、`/llr/<slug>/`，解析书名、封面、作者、简介和全部章节
- 播放：章节页 `<source src>`，支持 `res.wx.qq.com` 微信语音和 `aod.cos.tx.xmcdn.com` 的 m4a
- 喜欢、最近播放

## 专辑列表示例

`http://www.pingshu5.net/pbook/fsyy140h/`（《封神演义》140 回）：

- 专辑 ID：`album:pbook:fsyy140h`
- 封面：`http://img.pingshu5.net/uploads/pbook/2013618183858.jpg`
- 章节：140 集，第一集 `/pbook/4584.html`，最后一集 `/pbook/4723.html`

专辑页章节链接格式：

```text
/pbook/<id>.html   单田芳
/ykc/<id>.html     袁阔成
/llr/<id>.html     连丽如
```

## 播放

- `https://res.wx.qq.com/voice/getvoice?mediaid=...`：没有扩展名，按微信语音单独放行，返回 `audio/mp3`
- `https://aod.cos.tx.xmcdn.com/...m4a`：必须带当前播放页 Referer，插件会带上，返回 `audio/x-m4a`
- 两种地址都支持 `Range`，实测 `206 Partial Content`

## 权限

`www.pingshu5.net`、`pingshu5.net`、`*.pingshu5.net`、`img.pingshu5.net`、`res.wx.qq.com`、`aod.cos.tx.xmcdn.com`、`*.xmcdn.com`。
