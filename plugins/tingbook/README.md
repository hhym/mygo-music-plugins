# 天方听书（tingbook）

MyGo Music 插件：在线收听 [天方听书](https://www.tingbook.com)（阅文集团）的有声小说、评书、曲艺、亲子课堂。听书要账号，插件内置**微信扫码登录**。

## 安装

1. 在「设置 → 插件 → +」里选择 `tingbook-1.2.0.zip` 安装。
2. 需要 MyGo Music 0.1.20 及以上（用到了 `host.webSignIn`）。

## 能做什么

- **首页**：编辑推荐 8 本、新书榜 6 本，再加「亲子课堂」「曲艺评书」两块按站点推荐位取的 6 本，最后是全部分类入口。
- **分类浏览**：站点两级分类，父分类进子分类列表，子分类进书目，一页 20 本，能翻到尾页（实测「曲艺评书 · 评书」12 本一页完，「原创小说 · 科幻悬疑」70 本 4 页）。
- **榜单**：新书榜、畅销榜，各能一直翻到没有更多为止。
- **我的书架**（侧栏在「畅销榜」下面）：登录后读站点的「我的收听」和「我的收藏」，一页 20 本，卡片带最新更新和上次收听/收藏时间，都能翻页；没登录会直接提示扫码，书架空着时给「从分类里找书」的入口，不报错。
- **专辑**：一本书就是整本的章节目录（实测《黎明医生》481 集全在一页里，0.85 秒取完），每集带站点给的时长，点任意一集直接播。
- **搜索**：站点的搜索接口这几天一直是 500（见下），插件会明说「搜索现在没响应」，让你从分类或榜单找书；搜索框的联想词仍然可用，来自站点热搜。
- **播放**：`stream` 模式，取站点给的 `node.tingbook.com` 直链（mp3，公开可读、支持 Range 续读）交给本机解码，只在线收听，不下载。音频地址不需要 Cookie，插件也不会把登录 Cookie 递给 CDN。

## 登录：为什么要扫码，怎么扫

天方听书的音频直链接口 `/api/chapter/getAudioByChapter` 不登录直接回 `401:请先登录！`，所以「听」这件事必须有账号。站点用的是**阅文通行证**，插件的 `signIn()` 按这个顺序来：

1. **先认已有的 Cookie**。本机存过，或者「设置 → 插件 → 天方听书 → Cookie」里贴过，就先拿它问一次 `/api/user/getUserInfo`；认了就直接登进去（顺手把设置里那条落到本机，之后不再依赖设置），不弹窗口。
2. **没 Cookie 或 Cookie 过期，才弹窗**。`host.webSignIn` 打开 `passport.yuewen.com` 的扫码页，参数照抄站点自己那一次调用：`appid=20&areaid=1&auto=0&autotime=15&ticket=1&unionShow=0&target=top&tab=weixin`，回跳参数 **`returnurl`（小写）** 指向 `https://www.tingbook.com/api/user/login?areaId=1&returnUrl=<首页>`。写成 `returnUrl` 通行证不认，扫完会落回它的默认页，本站一个 Cookie 都种不上——这是 1.0.0 最容易出错的地方。

   `auto` 特意从站点的 `1` 改成 `0`：`0` 会让通行证把 `autoLoginFlag` 置成 `"0"`，不再拿窗口里残留的登录态去自动登录——那个登录态一旦被风控（账号安全分低、有隐患），窗口就直接停在「阅文安全 - 阅文集团」的账号安全页，永远等不到 `ywkey`。

   `tab=weixin` 是通行证页认的参数（实测页面 init 配置里的 `tab` 从 `qidian` 变成 `weixin`），窗口一打开就是「微信登录」面板，不用用户自己在那三个 tab 里点。
3. **等 `ywkey`、`ywguid` 落地**。`until: ["ywkey","ywguid"]`，两个都出现窗口才关，返回 `{cookie}`。
4. **校验，最多三次**。站点刚种下 Cookie 时 `getUserInfo` 偶尔还会 401，间隔 400ms 再问，三次都不认才判失败并清掉本地 Cookie。
5. **失败分支分得开**：窗口被关/超时 → `setup`「登录窗口没走完」；窗口关太快、Cookie 里根本没有 `ywkey` → `setup`「窗口关得太早」；站点死活不认 → `signIn`「扫码完成了但站点没认这个登录」。三种都提示了下一步该干嘛。

**退路**：窗口登录走不通（老版本应用、网络、公司网络挡了通行证），自己在浏览器登录 tingbook.com，把 Cookie 整条粘到设置里的 Cookie 框，再点一次「登录」——第 1 步会替你验通并存好。

`account()` 未登录或 Cookie 已失效都返回 `null`，失效那条会当场清掉，不在每一页上白等一次；`signOut()` 只清本机 Cookie，不动站点会话，并且**在这次运行里不再读设置里那条旧 Cookie**（想再用设置里那条，重启应用或重新粘贴即可）。

## 站点实情（决定了实现方式）

站点是 Vue SPA，页面本身不装数据，全部走同站 `/api/`（GET，返回 `{code:200,msg:"成功",data:…}`）。接口是从入口 bundle 的 33 个 chunk 里扒出 `Layout-CHUsIssv.js` 的封装后逐个验出来的：

| 用途 | 接口 |
| --- | --- |
| 分类树 | `/api/front/getFrontCategories` |
| 首页推荐 | `/api/front/getFrontCoverRecommend?type=1\|2\|3` |
| 榜单 | `/api/front/getFrontRank?type=1\|2&pageIndex=0` |
| 分类书目 | `/api/book/getAudioBooksByCategory?categoryId=&subCategoryId=&pageSize=20&pageIndex=1` |
| 书详情 | `/api/book/getAudioBookDetailByBookId?bookId=` |
| 章节 | `/api/chapter/getChaptersByBookId?bookId=&pageSize=100&pageIndex=1` |
| 音频直链 | `/api/chapter/getAudioByChapter?chapterId=&bookId=`（**要登录，且两个参数缺一不可**，少 `bookId` 回 403「参数错误」；回 `cosUrl`、`fileSize`(KB)、`audioDuration`(秒)） |
| 热搜 / 搜索 | `/api/search/getSearchHotKey`、`/api/search/relevantSearch?searchKey=`（**搜索现挂**，恒 500） |
| 我的信息 | `/api/user/getUserInfo`（未登录 401） |
| 我的收听 | `/api/user/getListenHistory?pageSize=20&pageIndex=1`（要登录；回 `{pageIndex,total,bookInfo}`，条目带 `listenTime` 毫秒） |
| 我的收藏 | `/api/user/getCollectList?pageSize=20&pageIndex=1`（要登录；**书架空着时回 `20002 找不到有效书籍` 而不是 200**，插件按「空」处理，不当错误） |

三个坑：

- **音频接口要两个 id**。`getAudioByChapter` 只给 `chapterId` 会回 403「参数错误」（未登录时是 401），必须同时给 `bookId`。所以 track id 写成 `<bookId>:<chapterId>`，播放时拆开一起送。
- **`chapterId`/`bookId` 超过 JS 安全整数**。`chapterId` 是 17 位（如 `16844760405150068`），直接 `JSON.parse` 会把末几位改掉（同一响应两次数值会从 …119 变成 …120，播放就串集）。插件在 `parseJson()` 里先把 `id / chapterId / bookId / lastChapterId / dubActorId` 后面 ≥16 位的整数包成字符串再 parse，所以 track id 原样保留。
- **封面不带 `Referer` 回 403**。封面在 `image.tingbook.com`，裸取回 `403 Forbidden`，带上 `Referer: https://www.tingbook.com/` 才是 `200 image/jpeg`。所以 `plugin.json` 里加了 `requestHeaders`（应用替插件取图的流量会带上它），否则榜单、首页的卡片全是灰块。音频 `node.tingbook.com` 不要 Referer，公开可读、支持 Range。
- **搜索接口是坏的**。`searchKey` 是正确参数名（缺 `pageSize/pageIndex` 回 400），参数齐了回 500；换 `key/keyword/search/type` 各种变体都是 400/500，POST 405。这是站点自己的毛病，插件不硬顶，转成 `unavailable` 并给出说明。

## 变更

- 1.2.0：加「我的书架」。侧栏导航放在「畅销榜」下面，读站点 `getListenHistory`（我的收听）与 `getCollectList`（我的收藏）两段，合并成两段列表，各自可翻页；`api()` 加了 `opts.soft`，站点回 20002「找不到有效书籍」时按空处理；未登录直接抛 `signIn`，两段都空时给分类/新书榜入口。
- 1.1.1：修封面。`image.tingbook.com` 无 Referer 回 403，补 `requestHeaders` 给应用取图带上 `referer`，榜单/首页不再是灰块；登录窗口 `auto` 改 `0`，避免通行证已有登录态时被导去「阅文安全」页而要不到扫码；「窗口关得太早」的提示补了这种情况的处理办法；登录窗口直达「微信扫码」面板。
- 1.1.0：重做登录。已有 Cookie 先验通再弹窗；回跳参数改用站点真正的 `returnurl`（小写）；扫码后校验重试三次；窗口关太早/没拿到 `ywkey`/站点不认三种失败分开报；`account` 失效即清；`signOut` 不再回头捡设置里的旧 Cookie。
- 1.0.1：修播放。音频接口必须同时带 `bookId` 与 `chapterId`，1.0.0 只带 chapterId 会 403；track id 随之改成 `<bookId>:<chapterId>`；网络权限补上 `*.tingbook.com`（音频在 node.tingbook.com）；账号字段按真实返回改成 `nickName` + `smallAvatar/mediumAvatar/bigAvatar` + `ywGuid`。
- 1.0.0：首版。

## 时长

这次不用量：章节接口每集自带 `audioDuration`（秒），书详情还有 `totalAudioTime`（全书秒数）。插件把秒乘 1000 交给播放器（`Track.Duration` 是毫秒），《黎明医生》481 集实测 481 集全有，冷启动一次 0.9 秒。个别集站点给 0 就显示 0:00，不估假数字。

## 开发

```sh
npm run check     # node --check index.js
npm test          # 离线：真实响应片段当夹具，VM + 桩 host（含 webSignIn 桩）
npm run test:live # 真站点联调（需要能直连 www.tingbook.com）
```

- `tests/harness.mjs` 用 `node:vm` 的 `SourceTextModule` 加载插件，与宿主一致；`storage` 可注入，`webSignIn` 可注入桩实现，用来验证「拿到 Cookie → 校验 → 落盘 → account 返回昵称 → signOut 清空」整条链。
- `tests/pages.mjs` 覆盖首页分区、分类两级、榜单翻页、专辑 481 集的 id 与毫秒时长；`tests/stream.mjs` 覆盖未登录报 `signIn`、带 Cookie 取 `cosUrl` 并回传 `headers.cookie`、会员集 403、搜索 500；`tests/login.mjs` 覆盖扫码登录与两种失败分支。

## 说明

- 只调用站点公开接口，扫码登录就是站点自己的阅文通行证登录，不绕过任何限制、不破解会员内容。包月/会员集站点回 403，插件照实提示「这一集要会员」，不会想办法白拿。
- 记得把账号和 Cookie 当隐私看：Cookie 只存在本机 `host.storage`。
- 本仓库只放运行所需的四个文件（`plugin.json`、`index.js`、`README.md`、`locales/zh-CN.json`），上面提到的 `tests/*.mjs` 属开发目录，不随仓库发布。
- 完整免责声明见仓库根 [DISCLAIMER.md](../../DISCLAIMER.md)。
