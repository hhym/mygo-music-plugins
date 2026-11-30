# MvBox点歌台 1.4.1

MyGo Music 插件。1.4.1 按“可播放音乐库”重写：不再以点歌站目录为主，而是把 MVBOX 空间里实际验证可播放的作品整理成曲库、歌手和分组页面。

- 插件 ID：`mvbox-plugin`
- 版本：`1.4.1`
- 曲库：**1654 首 / 73 位歌手**
- 原创：1148 首；伴奏：506 首
- 已剔除 5 首 HTTP 404 的旧作品
- 直链：1653 首 HTTPS，1 首仅 HTTP（祁隆《兄弟（伴奏）》）
- 播放：每条曲目直接使用已验证的 CDN 地址，不再请求已停服的 `d.mvbox.cn/util/getUrl.htm`

## 页面

- `home`：可播放音乐库；统计、浏览入口、原创精选、伴奏精选、热门歌手
- `library`：全部曲库，按 73 位歌手分组，每组列出原创和伴奏
- `library:yc`：原创曲库，1148 首，按歌手分组
- `library:bz`：伴奏曲库，506 首，按歌手分组
- `artists`：歌手目录，73 位，带 51VV 头像和原创/伴奏数量
- `artist:<uid>`：某位歌手的原创、伴奏分组，例如 `artist:3632888`（祁隆）
- 搜索：在 1654 首曲库里本地搜索歌名或歌手，每页 60 条
- `liked`：喜欢；`recent` / `played`：最近播放与记录

## 与 1.3.5 的差异

| 能力 | 1.3.5 | 1.4.1 |
| --- | --- | --- |
| 首页 | 点歌站热门伴奏、榜单、最新、分类 | 可播放曲库统计与精选 |
| 曲库 | 需要逐页抓空间页，含 5 首 404 | 内置 1654 首已验证曲目，404 已剔除 |
| 歌手页 | 实时抓取，坏链播放时才报错 | 静态分组，打开即可播 |
| 搜索 | 点歌站站内搜索，异常回退分类 | 本地搜索全部 1654 首 |
| 播放 | 先试 getUrl，失败再抓空间页 | 直接播放已保存的 CDN 直链 |
| 分类/榜单/最新 | 有 | 移除，改为曲库/原创/伴奏/歌手四个入口 |
| 登录 | Cookie / 账号密码 / SSO | 保留，接口不变 |
| 体积 | 30 KB | 约 221 KB（曲库内嵌） |

## 登录

插件导出 `signIn`、`account`、`signOut`，并保留 `account` 个人页。曲库公开可播，不登录也能用。

三种方式，优先级从高到低：

1. **Cookie**：设置里粘贴已登录 `www.mvbox.cn` 的 Cookie 请求头。保存时依次调 `www.mvbox.cn/xmldata/getUser.jsp` 和 `sso.mvbox.cn/client/clientreaduser` 校验；无效或过期直接报 `signIn`。
2. **账号密码**：填写 `MvBox account` 和 `MvBox password`，`signIn()` 走 `https://sso.mvbox.cn/LoginServlet?mem_pass=on&username=...&loginpass=...`；返回 `PSP_ik(0)` 后用响应 `Set-Cookie` 再读用户。
3. **SSO 网页**：前两项为空时，用 `host.webSignIn` 打开 `https://sso.mvbox.cn/`，等待 `loginid` Cookie 后交给插件。

Cookie 和密码会以明文保存在插件设置里，这是 MyGo 设置存储的机制；不想保存凭证就用网页登录。

## 数据与播放

曲库来自 51VV 热门歌手 7 页的 73 位歌手，逐位进入 MVBOX 空间：

- `space.mvbox.cn/<uid>/yc/<work>.html` 的 `fileUrl` 是原创 MP3
- `space.mvbox.cn/<uid>/bz/<work>.html` 的 `fileUrl` 是伴奏 MP3
- `space.mvbox.cn/<uid>/sp/<work>.html` 的 `playURL` 是 MP4（AAC 音轨），按 `m4a` 处理

1.4.1 的 1654 条全部用 `Range: bytes=0-2047` 验证过：返回 200/206 且正文大于 1 KB。5 条 404 没有写入曲库：

1. 祁隆 / 伴奏 / 《爱到最后》
2. 李泽坚 / 原创 / 《再见爱人》
3. 刚辉 / 原创 / 《曾经的约定》
4. 刚辉 / 原创 / 《下辈子做我的女朋友好吗》
5. 刚辉 / 原创 / 《爱你的心永不改变》

## 封面与头像

- 歌手头像来自 `images.51vv.com`，通过 `requestHeaders` 带 `referer: https://www.51vv.com/`
- 歌曲不伪造封面，使用歌手头像作为所属专辑图
- 曲库页面不再携带点歌站广告或播放器壳

## 文件

```text
mvbox-plugin/
├── plugin.json
├── index.js
├── icon.png
├── README.md
├── LINKS.md
└── locales/zh-CN.json
```

`LINKS.md` 保留 1.3.x 对安装包链接的提取记录；1.4.1 的播放已不再依赖这些旧接口。


## 1.4.1 兼容修复

- `browse` 对未知 page 不再抛 `No such page`，改为返回“曲库导航”并给出全部入口。
- 旧侧栏缓存里的 `categories` / `ranks` / `latest` / `cat:*` / `rank:*` / `latest:*` 统一落到可播放曲库。
- `browse` 收到空 page 或 `home` 时直接返回首页。
- 歌手页 uid 不存在时返回曲库导航，不再报错。
