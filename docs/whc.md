# WHC 页面投递 — Tampermonkey 用户脚本

在 WNACG / E-Hentai 的图库页面右下角显示一个小面板，**手动点击**后把**当前页面 URL** 用表单字段 `url` POST 给 WHC（由 Dagu 排队下载入库）。在列表页，还给图库链接加一枚小的悬浮「**下载**」按钮：点击它提交**该链接的 href**，不打开链接、不提交列表页 URL。覆盖 WNACG 列表（`<img>` 缩略图）、e-hentai Compact 标准列表（标题链接右上角，v1.1.1）和 e-hentai **Thumbnail 缩略图视图**（`dm_t`；v1.1.1 同一脚本已自动支持，见 §3.4）。**v1.1.2 起**还直接把 WNACG 的**分页图库 URL**（`photos-index-page-5-aid-N.html` / `photos-slide-page-…`）当作当前页提交，见 §3.5。**v1.3.0 起**在 `localStorage` 记一份最小提交账本：已发送过的目标（受理、失败或未知）都会锁定、不会重复 POST，见 §3.6。

- **产物**：[whc.user.js](../whc.user.js)（单文件，可直接导入 Tampermonkey；无构建、无外部依赖、无外部资源）
- **当前版本**：1.3.0（在 1.1.2 的基础上加入本地提交账本：`localStorage` 的 `whc.submissions.v1`；任一入口发送前同步 claim，202→accepted / HTTP 错误→failed / 超时等→unknown，**全部永久锁定不重复提交**，刷新/跨 tab 同步，详见 §3.6）
- **只在这些站点注入**：`www.wnacg.com`、`wnacg.com`、`e-hentai.org`（不含 ExHentai）。其他站点（包括 Noco、Dagu 管理页、邮箱/支付等）不运行。
- **不含任何真实入口 URL / 令牌**。入口 URL 由你首次使用时粘贴，只存在 Tampermonkey 的脚本存储（`GM_setValue("whc.endpointUrl", …)`）。

---

## 1. 安装 / 升级

1. Chrome 点 Tampermonkey 图标 → **管理面板**（Dashboard）。
2. 打开 **实用工具 → 导入文件**，选择 [whc.user.js](../whc.user.js)；或点 **+ 新建脚本**，用 [whc.user.js](../whc.user.js) 全文替换编辑器内容。
3. 确认 / 保存（Ctrl/Cmd+S）。编辑器顶部应看到 `@version 1.3.0`、`@noframes`，且 `@match` 只有这三条：
   - `https://www.wnacg.com/*`
   - `https://wnacg.com/*`
   - `https://e-hentai.org/*`
4. 刷新已经打开的图库页面。脚本在 `document-idle` 后建立右下角面板；有符合条件的缩略图时还会建立 overlay 按钮。

> **升级**：重新导入/全文粘贴新版 [whc.user.js](../whc.user.js) 并保存（不会自动更新，没有 `updateURL`）。脚本存储里的入口 URL 不变。若后端以后新增来源站点，需要后端白名单 + 本脚本 `@match`（及 URL 识别）**一起扩展**。
>
> **卸载**：Tampermonkey 管理面板删除本脚本即可；脚本存储随脚本删除。也可先点菜单「清除 WHC 投递地址」。
> 

## 2. 首次配置入口 URL（只需一次）

入口 URL **带令牌，等同密码**：由管理员单独提供（**不在仓库**；脚本**不会去读本地文件**）。请粘贴完整一行，形如 `https://da.c.gatepro.cn/whc/…`。**不要**截图、贴群、提交 git 或放进 README。

设置方式（二选一）：

1. 在图库页面点面板上的「**投递到 WHC**」→ 首次会弹出输入框 → 粘贴完整入口 URL → 确定。合法则保存并**立即提交当前页**。
2. 点 Tampermonkey 图标 →「WHC 页面投递」菜单 →
   - **设置 WHC 投递地址**：弹框粘贴 → 保存（**不会发送请求**）。
   - **清除 WHC 投递地址**：删除已保存配置。

输入框只接受这一种形状（不能改发到其它主机）：

```
https://da.c.gatepro.cn/whc/<token>      # token: [A-Za-z0-9._~-]{1,256}，可带一个尾 /
```

- 仅 HTTPS、仅 `da.c.gatepro.cn` 的 `/whc/<单段>`；不许 query、fragment、额外路径、userinfo、端口、空格/控制符。保存时去首尾空白和单个尾斜杠。
- 不符合则**不保存、不发请求**，面板显示格式错误。已保存的坏值同样不会发送。
- 令牌轮换后用菜单重新粘贴完整入口 URL。

## 3. 使用

### 3.1 右下角面板（当前页面）

1. 打开图库详情页，等右下角「WHC · 图库投递」面板出现。
2. 点「**投递到 WHC**」。按钮变「正在提交…」并禁用（请求中重复点击/强制触发不会发第二次请求）。
3. 面板内显示结果（纯文本 `textContent`，不会自动消失）：
   - **成功**（HTTP 2xx 且 JSON `ok:true`）：显示 `已提交到 Dagu（HTTP 202，已受理）` 与 `runId`（无则显示「未返回」）。
     - 这只表示 Dagu **已受理排队**，**不代表下载完成**，也不保证页面来源一定被支持；后台 DAG 会继续校验/下载/归档。
     - 脚本**不轮询**、不自动重试；此目标已写入本地账本（accepted）并保持锁定，**再次点击不会重复提交**（§3.6）。
   - **失败**：按状态显示原因与服务器可读说明。
   - **不确定**：超时 / 网络错误 / 中止 / 非预期响应 → 黄色「**结果未知，可能已受理；请先不要重复提交，稍后再试**」。不自动重试；记入本地账本为 unknown 并保持锁定（按钮「结果未知（已锁定）」），不会再次发送。
4. 点「收起 / 展开」可折叠面板；不占导航、不挡整页控件。

### 3.2 列表页缩略图上的「下载」按钮（新增，v1.1.0）

打开 WNACG 的图库列表（如 `/albums.html`、`/albums-index.html`、`/albums-index-cate-*.html`、`/albums-favorite_ranking.html` 等），页面会在**每张符合条件的内容缩略图的右下角**浮一枚小按钮：

- 初始「**下载**」→ 点击后「**提交中…**」→ 「**已受理**」（202 成功）或「**提交失败**」（错误）/「**待确认**」（超时/网络/非 JSON 等未知结果）/「**等待确认**」（刷新后遗留的 pending）。鼠标悬停有说明（`title`），`aria-label` 为「…：投递此链接到 WHC」。**发送过的按钮之后都保持锁定**（`aria-disabled="true"`，不再是可点的「重试」/「下载」，见 §3.6）。
- **点击按钮只提交该缩略图链接的 `anchor.href`**（原样，含 query/hash；点击瞬间读取），**不会**被入口跳到或打开链接，**不是**提交当前列表页地址。按钮的 click handler 只对自己调用 `preventDefault` + `stopPropagation`；不注册全站点击监听。
- 提交的就是普通 POST 的 `url` 字段（见 §4），`runId` 等结果显示在右下角面板「所选链接：…」以及按钮状态。成功只表示已受理，不代表下载完成。
- **每个链接独立状态**：A 在提交中时 B 仍可点（各自一个 GM POST）；**同一个**链接提交中再点会被忽略，且**任何结果（success/failed/unknown）后都不会再发**——账本永久锁定（§3.6）。
- 仅拦截这些按钮所在的 overlay 区域；不会阻止页面滚动、普通链接或站内 JS。面板与按钮都读同一个已存入口 URL（未设置时点按钮会先弹配置）。

**怎么判定「内容缩略图链接」**（全部发生在本地，不发请求、不加载图片）：

1. 只看 `a[href]`，且 href 必须是当前后端支持的 HTTPS 图库地址（与 §5 相同：WNACG 的 `photos-index` / `download-index` / `photos-slide` `-aid-<数字>.html`，或 e-hentai 的 `/g/<数字>/<4–64hex>/`）。其它链接（首页、分类、导航、广告、站外）**一律不加按钮**，也不可点它提交非法链接。
2. 锚点本身或其内部必须有**显著的图片层**，二者任一即可：
   - `<img>`（含 `<picture>` 内的 `<img>`；`data-src`/`srcset` lazy 未加载也算）——用 `getBoundingClientRect()`，**不看** `naturalWidth`/`complete` 等加载状态；
   - 字面 CSS `background-image: url(...)`（`getComputedStyle` 读 anchor 自身/后代及其 `::before`/`::after`），或有非空 `data-bg` / `data-background-image` 的延迟背景。
3. 显著 = 层宽、高都 **≥ 48 CSS px** 且面积 ≥ 2304 px²。站点 `<li>` 的背景、评分雪碧图、logo、表情、20–30px 图标、纯渐变都不算。**纯文字标题链接不加按钮**（即使 href 指向同一作品）。
4. **同一作品只留一枚**：按 `(aid)` / `(gid, token)` 归并（忽略 query/fragment/尾斜/大小写 hex/WNACG 各 index 名与分页 `-page-<数字>` 的差异——同 `aid` 的 page 变体只留面积最大的那个图片层）；图库图片锚点 + 同 href 的文字标题锚点只选图片层；多个候选时优先 `img` 层，否则更大的背景层。**提交的 URL 始终是该锚点点击瞬间的 `href` 原值，不做改写**。
5. **e-hentai 标准 compact 列表的行旁路（v1.1.1 新增）**：该站真实列表的缩略图不在链接内，所以另有一条行绑定规则 → 见 §3.3。

**实际页面结构说明（重要）**：

- 匿名只读查看的 WNACG 列表页（`/`、`/albums.html`、`/albums-index*.html` 等）每页约 20 张卡；结构是 `li.gallary_item > div.pic_box > a > img`，同卡下方另有纯文字 `.info .title a`。这些页面缩略图**是 `<img>`，没有字面 background-image**（整页 `background-image` 为 0）。脚本的 `<img>` 分支就是为它；背景图分支是为其它/未来的图库列表与懒加载背景实现保留（用本地 fixture 验证）。
- **e-hentai 标准 compact 列表**（`table.itg.gltc`）结构：`tr > td.gl2c > div.glthumb#it<gid> > img`，缩略图默认是 `visibility:hidden; position:absolute` 的 **hover 预览**，**没有 `<a>` 包裹、也没有 onclick**；唯一 gallery 链接在兄弟 `td.gl3c.glname > a[href="https://e-hentai.org/g/<gid>/<tok>/"]`（该 td 的 onmouseover 让站点 JS 显示预览）。**v1.1.1 起**脚本为这种行在**可见标题链接的右上角**加一枚「下载」按钮（不改站点 CSS、不依赖 hover），绑定该行唯一 gallery `href`——详见 §3.3。**此处不是“缩略图上的按钮”**（那张图默认不可见）。
- 上述实查是设计依据，不是 live 成功证据；演示截图与自动验收来自**本地 fixture**。e-hentai.org 匿名访问返回 451 年龄验证页，未绕过；e-h 的证据来自把匿名返回的页面 HTML（外有 451 壳、内是真实列表 DOM）+ 真实 `g.css` 脱敏后本地 fulfill 的 fixture。

**overlay 的低干扰/性能**：独立 `div` 宿主（id 固定）在 **closed Shadow DOM**，`position: fixed`、全屏仅用于定位，`pointer-events: none`（只有 72×30 的小按钮 `auto`），`z-index:2147483646`；按钮放在可见缩略图**右下角内侧/贴视口裁切**，不遮住常见导航，桌面/手机均按视口裁边。

- 初始扫描并建立**所有**卡片记录（包括首屏外），但按钮只在层与视口有可见交集时显示；`scroll`（capture、passive）与 `resize` 用 `requestAnimationFrame` 重新定位（同一帧去重），**滚到首屏外卡片即出现，无需 DOM 变动**。层被隐藏/移出视口 → 按钮 hidden。
- `MutationObserver`（childList + subtree + 少量 attributes：`class/style/hidden/href/src/srcset/data-src`）在 DOM 变化后用 rAF 重新扫描；列表动态加载/删除时按钮跟着出现/移除；没有 `setInterval`、`setTimeout` 轮询、没有逐帧扫描循环。无 `requestAnimationFrame` 时退化为当次同步执行。
- 正在提交中的记录即使锚点被页面移除也不会丢结果：按钮隐藏、保留记录，结束后清理。overlay 的样式在 Shadow DOM 内，不影响站点 CSS；不点击/触发页面链接。

**已知限制**：缩略图不在受支持图库链接内的非标准布局、且不属于下面 §3.3 的 e-h 标准 `table.itg.gltc` 行时不会出现按钮；小于 48px 的缩略图、没有背景图/图片层的链接不加；只有通过 `class/style/href/src/srcset/data-src` 变化或 DOM 变化触发的更新才重扫（其它 attribute 的 JS 懒加载改完需等下一次变化）；超过每个锚点 160 个后代元素的极复杂结构只检查前 160 个。WNACG 按钮可能盖住缩略图右下角一小块（72×30）；e-h 按钮在标题链接右上角，可能遮住标题行右端 72px 的空白/标签（不遮标题开头）。

### 3.3 e-hentai 标准列表 `table.itg.gltc` 的行绑定按钮（v1.1.1 新增）

在 `https://e-hentai.org/` 的标准 compact 图库列表（`table.itg.gltc`，每作品一行）上，脚本按**行**添加一枚「下载」按钮：

- **定位**：按钮固定在**该行可见标题链接 `td.gl3c.glname > a` 的右上角**（`right - 72 - 6`, `top + 3`），在同一标题链接矩形内、不挡标题开头，未 hover 即可见、可点；**不是**放在默认 `visibility:hidden` 的 `.glthumb` 缩略图预览区域，也不修改站点 CSS/不触发 hover 预览。标题链接正常点击（开头/正文区域）完全不受影响（脚本不注册全站 click、也不对该链接 `preventDefault`）。
- **行绑定与防误投**（只在 `e-hentai.org` 页面执行该分支，WNACG 不跑）：
  1. 只处理 `table.itg.gltc .glthumb`；由它沿 parentNode 找到所在 `<tr>`。
  2. 在该行 `td.gl3c.glname a[href]` 里找 **`classifySource` 支持**的 e-hentai gallery 链接（`https://e-hentai.org/g/<数字>/<4–64hex>/`，可带 query/hash/尾斜）。
  3. 必须**恰好同一个 href**（重复的同 href 不算歧义）；出现**不同**的两个/多个 gallery href → 该行歧义，**不加按钮、不猜**；一个都没有 → 不加。
  4. `div.glthumb` 的 id 必须是 `it<gid>`，且 gid（去前导 0）与该行 gallery href 的 gid **一致**；不一致或没有 id → 不加。
  5. 标题锚点自身必须可见（display/visibility/opacity 非隐藏）且尺寸 ≥36×20 CSS px（真实约 774×45；比缩略图 48×48 门槛单独放宽，因为这是标题链接不是图片层）。
  6. **去重**：按既有 `targetKey`（`ehentai:<gid>/<token小写>`）判断；若该目标已有常规 `a[href]` 内 `<img>`/背景图候选（比如站点改版把图放进链接内），**常规候选优先**，行旁路只补缺，同 gallery 绝不两枚按钮。
- **点击提交的 URL**：点击该按钮时读该行选定 `anchor.href` 的**当前原值**（`https://e-hentai.org/g/<gid>/<tok>/`，保留 query/hash），阻止本次点击跳转；此前已确认 `classifySource` 仍通过，否则不发请求。**不提交当前列表页 URL**，不读页面文字，不发送额外字段。
- **默认隐藏的缩略图不影响**：`.glthumb`（`visibility:hidden; position:absolute; z-index:98`）和内部 `img` 的几何 rect 仍有效但不可见；行旁路**不用** `styleHides` 过滤预览层，也**不拿**它的 rect 定位按钮（否则按钮会浮在不可见/交叉的预览位置）。若站点以后默认展示缩略图，按钮仍在标题链接右上角，稳定不跳。
- **动态更新/状态**：与 §3.2 同一套 records / rAF 定位 / 去重 / `MutationObserver`（新增/删除行、class/style/href…变化会重扫）；每行独立 pending/success/error/warning，同目标 pending 时忽略重复点击，不同行可并行；结果也显示在右下角面板。
- **已知限制**：这条**行绑定旁路**只覆盖观察到的 `table.itg.gltc` 标准 compact 结构；其它 e-h 布局（如 Minimal 列表 `table.itg.gltm`、扩展视图、没有 `.glthumb` 的行、没有 `td.gl3c.glname` 的行、多个不同 gallery 链接的行、gid 不匹配）不走行绑定、不加标题旁按钮。**Thumbnail 缩略图视图（`dm_t`）由 §3.2 的常规「`a[href]` 内显著 `<img>`」规则自动覆盖，见 §3.4**。不修改页面 DOM/CSS，不依赖站点 JS 的 hover 预览，也不调用 `show_image_pane` 等页面函数。按钮宽 72px 固定在标题链接右端；若窄屏/自定义样式使标题链接不足，可能裁切。

### 3.4 e-hentai Thumbnail 缩略图视图 `dm_t`（v1.1.1 原生覆盖，本轮补测试/文档）

用户把 e-hentai 的显示模式切成 **Thumbnail** 后，页面是独立的缩略图网格；**现有 v1.1.1 脚本无需改动就能给每张可见缩略图加自己的「下载」按钮**（本轮只加 fixture / 测试 / 文档）。

- **怎么算 Thumbnail 视图**：e-hentai 站内显示模式下拉框 value=`t` 时跳转 `https://e-hentai.org/?inline_set=dm_t`。匿名请求这个地址会 `302` 并 `Set-Cookie: sl=dm_1`，随后 `GET /` 返回 200 的 Thumbnail HTML（35,698 B；不绕过任何验证，也不保存真实 cj）。`dm_l` 是 Compact（§3.3 的 `table.itg.gltc`）；`dm_m`（Minimal，`table.itg.gltm`）当前没有按钮，可切回 Thumbnail/Compact 或用右下角面板。脚本**不读取、不写入 cookie**，只是对匿名拿到的 HTML 做离线结构分析。
- **缩略图视图真实结构**（匿名首页实查）：`<div class="itg gld">` → 25 个 `<div class="gl1t">` 卡片。每卡：`<div class="gl3t" style="height:…;width:…"><a href="https://e-hentai.org/g/<gid>/<tok>/"><img …></a></div>`（图在 `<a>` 内）；另有同 href 的标题 `<a><div class="gl4t glname glink">TITLE</div></a>`，以及 `.gl5t` 页脚里的 torrent 小图标链接。卡片尺寸因图高不同（如 233×375 等），有 `@supports(display:grid)` 的 5 列 grid 响应式布局（页面内联样式 + `g.css`）。
- **自动套用的规则**：这些 `<a>` 就是 §3.2 说的常规「gallery `a[href]` + 内部显著 `<img>`」。所以 25 个图片锚点 → 25 条 record / 25 枚按钮（**不是 50**：标题纯文字锚点无按钮、torrent 15px 小 icon 无按钮，且同 `targetKey` 去重）；按钮在**图片的右下角内侧**（`right-6`, `bottom-6`），不依赖 hover、不点开走图、不改页面 DOM/CSS，也不读页面文字。**不是**把按钮放在隐藏的 `.glthumb` hover 预览上（那是 Compact 列表，由 §3.3 行旁路处理）。
- **动态/滚动/状态**：与 §3.2 相同——每个链接独立 `下载 → 提交中… → 已受理/提交失败/待确认/等待确认`，之后保持锁定（§3.6）；同一 img 按钮提交中与之后都锁定，其它卡片不受影响；`scroll`/`resize` 用 rAF 重定位，首屏外卡片滚入后出现；`MutationObserver` 处理动态 DOM；点击提交的是**被点缩略图所在锚点当前的 `href`**（保留 query/hash），阻止本次跳转、不提交列表页 URL。
- **验证**：`test/ehentai-thumbview.test.mjs` 7 个单测（真脚本 + 假 DOM）与 `test/browser-eh-thumbview-smoke.mjs` 的 headless Chrome 截图/断言。fixture [test/fixtures/ehentai-thumbview.html](../test/fixtures/ehentai-thumbview.html) 由匿名真实 dm_t HTML/CSS 清洗：25 卡、合成 gid `6600000+`、假 token `aaaaaaaaaaaa`、本地 data-URI 图、去脚本。Chrome 实测 25 卡 / 25 图锚点 / 50 gallery 锚点（含标题）/ 25 按钮，初始 8 个可见且都在自己缩略图内、无重叠；CDP 鼠标点第一枚 → 1 个 mock POST `url=https%3A%2F%2Fe-hentai.org%2Fg%2F6600000%2Faaaaaaaaaaaa%2F`、无跳转 →「已受理」；滚到底（scrollY 2372）后 5 个可见、仍 1 请求；点图片普通区域未被脚本拦截（`defaultPrevented=false`）。另有同伴用匿名真实 dm_t HTML 实测 v1.1.1：25 record/25 按钮、初始 10 可见、底部滚动后 14 可见、点第 0 个只发 1 个 mock POST 并对应其 gallery href、普通点击照常跳转。
- **限制**：`dm_m` Minimal 视图暂时无按钮；若站点大幅改版使缩略图不再位于 gallery `a[href]` 内且失去显著 img/背景层，则不显示按钮（可回退右下角面板）；按钮可能覆盖缩略图右下角 72×30 小块。不宣称所有 e-h 皮肤都覆盖。

### 3.5 WNACG 分页图库 URL（v1.1.2 新增）

WNACG 的分页看图页 URL 形如 `https://www.wnacg.com/photos-index-page-5-aid-414198.html`（另有 `photos-slide-page-5-aid-414198.html`）。v1.1.1 之前这样的当前页会被判为「暂不支持」。**v1.1.2** 起与 WHC 后端的校验/规范化规则一致：

- 允许的路径：`/{photos-index|photos-slide}-page-<1..999999>-aid-<1..12位数字>.html`，可带一个尾 `/`、可带 query/hash；page 必须是 1–6 位数字且数值 ≥1（`page-0`、7 位、`page-abc` 拒绝）。`download-index` **没有**分页形态（`download-index-page-…` 仍拒绝）。旧三形态 `/{photos-index|download-index|photos-slide}-aid-<数字>.html` 不变。
- **点右下角主按钮「投递到 WHC」**：当前页就是分页 URL 时**直接提交这个原 href**（不显示「暂不支持」，也不需要点 override）。请求正文仍是 `url=<encodeURIComponent(location.href)>`——**不剥离 page、不自行改写为 base**；page 的含义与规范化（canonical 统一为 `https://www.wnacg.com/photos-index-aid-<aid>.html`）由后端处理，后端会用同一 aid 做幂等。
- **点击之后**：与 §5 相同——`202 {ok:true,runId}` 只代表 Dagu 已受理（不代表下载完成）。分页 URL 已由后端规范化到整本 `aid`；若该作品已在库，后端会跳过。
- **列表/推荐缩略图按钮**：任何符合上述形态的图库 `a[href]`（如推荐区 `a.ar_item` 的 base album 链接）照常得到「下载」按钮并提交它自己的 href；分页页上的**每张图片卡片链接是 `photos-view-id-<id>.html`**（不是图库），所以没有按钮；**分页文字链接**（`photos-index-page-1-aid-…` 等纯文字 `a`）无图片层、没有按钮；`feed-index-aid`、`comment-index-aid`、`download-index-page` 等仍不支持。当前页分页 URL 可用主面板投递。
- **去重**：同一 `aid` 的 base、`photos-slide`、不同 page 变体的缩略图锚点仍只留**一枚**按钮（按 `targetKey = wnacg:<去前导0的aid>`）；不同 `aid` 各自一枚。按钮提交的是「被选中的那个锚点」当时的 href（保留其 page/query/hash）。
- **只读实查（2026-12-18，匿名）**：真实 page-5 页面 `/photos-index-page-5-aid-414198.html` 是 049–060 页，12 张卡片是 `a[href="/photos-view-id-…"] > img`（24 个 img 重复其中 12 个 view-id），另有 6 个推荐作品 `.ar_item`（`a.ar_item > .ar_cover > img`，href 为 `photos-index-aid-<其它aid>.html`）、9 个页数文字链接与 feed/comment 文字链接——脚本只给 6 个推荐作品各一枚按钮，view-id/文字链不加按钮。该样本 **未提交任何真实请求**（不在库，真实提交会触发下载）；仅读公开 HTML 与 mock 测试。
- **测试**：`test/wnacg-pages.test.mjs`（5 个：主面板分页直投 / 严格边界拒绝 / 同 aid 多种 page 变体去重 / 真实 page-5 形状推荐区 6 按钮 / page-5 slide 缩略按钮），`npm run test:wnacg-pages`。

### 3.6 本地提交记录 / 防重复提交（v1.3.0 新增）

- **存储位置**：当前页面 origin 的 `window.localStorage`，key `whc.submissions.v1`，JSON 形如 `{v:1, records:{...}}`。只读写这一个 key；不写 cookie、不清站点其它数据。
- **身份**：WNACG 按 **aid**（如 `wnacg:413137`；photos-index/photos-slide/download-index、`-page-…` 分页、query/hash/尾斜都是同一作品）；e-hentai 按 **gid**（如 `ehentai:4410253`，**不区分**路径十六进制 token 大小写或 token 本身，所以同一 gallery 的不同 token、列表缩略图与详情页都是同一目标）；通过「仍要提交当前页」的未知页面用 `url:` + 16 位单向散列，不存原 URL。WNACG 与 e-h 的命名空间不同。
- **每条记录**：`status` ∈ `pending` / `accepted` / `failed` / `unknown`，加 `at` / `updatedAt` 毫秒时间戳、成功时的 `runId`、错误时的短 `code`（如 `http_400`）。**不存**入口 URL、入口令牌、e-h 路径 token、完整 URL、请求体、headers、服务端 message。
- **规则**：**点一次就会把该目标锁定**。在调用 `GM_xmlhttpRequest` 之前**同步**写入 `pending` claim。202 `ok:true` → `accepted`；HTTP 错误（400/401/405/413/415/429/5xx）或 2xx `ok:false` → `failed`；超时 / onerror / onabort / 非 JSON 2xx → `unknown`；刷新或崩溃遗留的 `pending` → 显示「等待确认（已锁定）」/ 按钮「等待确认」。**任何状态都不会自动重试，也不能再手动重发**（accepted、failed、unknown 全部锁定，避免重复排队；失败≠成功，但一样不再发）。
- **所有入口共享同一账本**：右下角「投递到 WHC」当前页、「仍要提交当前页」override、WNACG 列表缩略图、e-h Compact 行按钮、e-h Thumbnail 卡片按钮，都读写同一 identity。在列表点某 aid 的「下载」后，打开该作品页，主面板显示已锁定；在 page5 主面板提交后，同 aid 的缩略图按钮（含 photos-slide / 其它分页）也锁定；e-h 手动页与缩略图同理。不同目标各自独立：A 在提交中时 B 仍可提交（可并发）。
- **按钮状态**：`下载` → `提交中…` → `已受理` / `提交失败` / `待确认` / `等待确认`。锁定按钮用 **`aria-disabled="true"`**（不是 HTML `disabled`）：click handler 仍先 `preventDefault` / `stopPropagation` / `stopImmediatePropagation`，再查账本阻止重发，所以不会「点穿」到底层缩略图链接或站点代码。
- **主面板按钮**：「投递到 WHC」→「正在提交…」→「已受理（已锁定）」/「提交失败（已锁定）」/「结果未知（已锁定）」/「等待确认（已锁定）」。成功后仍显示 `runId`。
- **跨标签页**：监听 `window` 的 `storage` 事件（同 origin 的其它 tab 修改 ledger 时触发），让其它 tab 的按钮/面板即时同步。点击时也会先重读 localStorage，所以 storage event 尚未到达时也能挡住已写入的 claim。`localStorage` 没有原子 CAS：两个 tab 在毫秒级**同时**点同一目标，理论上有极小的竞态窗口（best effort），后端幂等是最后防线。
- **坏数据 / 存储异常**：JSON 损坏、schema 版本不符、记录字段非法 → 当作空账本，下一次成功 claim 会把它覆盖修复。`localStorage.getItem/setItem` 抛错（被禁用、quota）不崩溃：仍会用**内存 claim** 锁住，并在状态文字提示「注意：本浏览器无法写入本地记录（localStorage）…」；这种内存锁刷新后可能丢失，提示里会告诉你不要重复点。存储恢复后会把内存记录合并写回。
- **没有后台动作**：没有定时器、没有轮询、不自动提交；只有你点击才发送。
- **限制（如实）**：① 只在**同一浏览器、同一 origin、未清站点数据**时识别。`www.wnacg.com` 与 `wnacg.com` 的 localStorage 互不相通（各 host 一份），e-hentai 的 origin 是 `e-hentai.org`。② 无痕模式 / 其它浏览器 / 其它设备 / 换 host / 手动清站点数据后记录消失，可再次手动点（后端对已处理 URL 幂等跳过）。③ localStorage 同源页面脚本可读：里面只有 aid/gid、状态、时间、runId（可选），**没有**入口 URL、令牌或完整 URL；但能看出你提交过哪些作品。④ `pending` 表示「已发（或即将发）请求、尚未收到结果」；刷新后永远显示「等待确认」，脚本不会自动恢复/重发，请凭 runId 在 Dagu 查询。⑤ 失败也锁定是有意的；如需重新尝试，得手动重置（见下）。⑥ 未配置 / prompt 取消 / 入口格式无效 / 只是「当前页面暂不支持」警告：**不写 claim、不发请求、不锁**；真正点「仍要提交当前页」发出后才记录。
- **重置记录**：浏览器站点设置里清除该站点数据，或 DevTools → Application → Local Storage 删除 `whc.submissions.v1` 这一项（不影响站点其它 key），然后刷新。**菜单「清除 WHC 投递地址」只删入口配置，不清提交记录**；重设入口后仍认出已提交过的目标。

## 4. 请求契约（与后端一致）

每次点击时读取**点击瞬间**的地址：详情页面板用 `location.href`；缩略图按钮用该 `anchor.href`。测试了 query、Unicode、`&`、`#` 原样往返；不剥离、不改写，由后端规范化。请求正文只：

```
POST <已保存的完整入口 URL>
Content-Type: application/x-www-form-urlencoded;charset=UTF-8

url=<encodeURIComponent(...)>          # new URLSearchParams({ url: href }).toString()
```

- **仅一个 `url` 字段**；不发送 title、不发送 Authorization / API key / X-*、不读 cookie。`GM_xmlhttpRequest` 设置 `anonymous: true`（不带 cookie）与 20 秒 timeout。
- 不自动重试、没有定时器、没有轮询、没有 fetch；只有你点击才发请求。请求前会在内存里校验入口匹配固定 host/path，并先同步写入本地账本的 `pending` claim（§3.6）。
- 脚本不设 Referer 头（`GM_xmlhttpRequest` 是否附带来源 Referer 由 Tampermonkey/浏览器决定，不属于脚本字段）。

## 5. 结果文案 / 错误对照

| HTTP / 情形 | 面板 / 按钮 |
| --- | --- |
| 2xx + JSON `ok:true` | 成功，显示 runId（后台继续处理）；按钮「已受理」 |
| 2xx 但不是预期 JSON | 不叫成功；显示「结果未知」；按钮「待确认」，locked（unknown） |
| 2xx `ok:false` | 显示服务端说明；「没有受理」；按钮「提交失败」，locked（failed） |
| 400 | 「请求被拒绝（HTTP 400）」+ 服务端 message/error（截断）；多为 URL/表单问题 |
| 401 | 「入口地址中的令牌无效或已更新」→ 菜单重新粘贴完整入口 URL |
| 405 / 415 | 入口不接受该方法/请求格式（确认入口 URL 是否完整） |
| 413 | 「URL 或请求过长（HTTP 413）」 |
| 429 | 「提交太频繁（HTTP 429），请稍后再试」 |
| 502 / 503 / 504 | 「Dagu 暂时无法接收（HTTP 502/503/504），请稍后重试」+ 服务端说明；记 failed 并锁定 |
| 其它 4xx/5xx | 「请求失败（HTTP xxx）」+ 服务端说明（若提供） |
| timeout / onerror / onabort | 「结果未知，可能已受理；请先不要重复提交，稍后再试」；记 unknown 并锁定 |

- **不**把服务器返回的任意 HTML 渲染成页面：所有文本只赋给 `textContent`，不拼 `innerHTML`；服务器说明清洗控制字符、**截断**，状态里若回显了入口 URL 或其 token 会替换为 `[已隐藏]`。
- 面板/按钮**不显示已保存的入口地址**，prompt 初始值永远为空串；无 console 日志。
- **失败/未知后也不解锁**（v1.3.0，§3.6）：任何已发送的请求都把该目标记入账本并永久锁定，按钮/主面板不再接受重发。服务器说明只是提示。若要重置该目标，需手动清除站点数据或删除 `whc.submissions.v1`。

## 6. 权限与安全边界

UserScript 头（完整见文件顶部）：

- `@match` 只有 `https://www.wnacg.com/*`, `https://wnacg.com/*`, `https://e-hentai.org/*`
- `@noframes`、`@run-at document-idle`、`@version 1.3.0`、`@namespace local.whc.userscript`
- `@grant`：`GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_registerMenuCommand`, `GM_xmlhttpRequest`（仅此 5 个）
- `@connect da.c.gatepro.cn`（仅这一个跨域目标）

### 6.1 哪些页面会直接提交（面板）

脚本按当前后端契约做了**前置识别**（只避免明显无效请求，不代替后端校验）：

| 页面 | 行为 |
| --- | --- |
| `https://www.wnacg.com/{photos-index\|download-index\|photos-slide}-aid-<数字>.html`（`wnacg.com` 裸域亦可，可带 query/hash） | 直接提交当前 `location.href` |
| `https://www.wnacg.com/{photos-index\|photos-slide}-page-<1..999999>-aid-<数字>.html`（裸域亦可，可带 query/hash/尾斜；v1.1.2） | 直接提交当前 `location.href`（保留 page，不改写） |
| `https://e-hentai.org/g/<数字>/<4–64 位十六进制>/`（可无尾斜、可带 query/hash） | 直接提交当前 `location.href` |
| 这两站上的其它页面（首页/列表/搜索、HTTP 网址、路径不符等） | 主按钮点击**不发请求**，显示「当前页面暂不支持直接投递」，并出现次级按钮「**仍要提交当前页**」；点它才会提交给后端判定 |

- 次级按钮是为了后端将来放宽/新增支持时脚本不被硬锁死；目前后端对不支持的来源可能 202 建 run 但 DAG 失败——**202 不代表最终成功**，请凭 runId 在 Dagu 看真实结果。
- **只在这三个来源站点注入**；不会在 Noco、Dagu 管理后台、支付/邮箱等运行。不匹配 `www.e-hentai.org`（当前后端只接受 `e-hentai.org`），也**不匹配** `exhentai.org`。

### 6.2 读什么 / 不读什么

- **面板**：除自己的 UI 节点外，只读 `location.href` 与**自己的** localStorage 账本 key（`whc.submissions.v1`，§3.6）；不读页面正文、`document.title`、cookie、站点其它 storage 数据、window 全局数据。
- **缩略图 overlay**（v1.1.0 新增）：会读取 `document.querySelectorAll("a[href]")` 的 **href**、候选元素的 `getBoundingClientRect()`、`getComputedStyle()`（只为 `display/visibility/opacity/backgroundImage` 与 `::before/::after`），以及 `data-bg` / `data-background-image` 属性。**不读**元素文字 `textContent`/`innerText`、`document.title`、页面 cookie、storage、页面脚本变量；不向页面请求图片，不预加载，不请求来源页。
- **不修改**页面链接、DOM 内容或主题样式；不触发自动点击。只在自己按钮 click 内 `preventDefault`/`stopPropagation`。
- **UI 隔离**：面板与 overlay 都在 **closed Shadow DOM**（`attachShadow({mode:"closed"})`），使用 `adoptedStyleSheets`（不可用则 shadow 内 style 回退）；不改页面全局 CSS，不写 localstorage/cookie。事件只绑在自己的按钮。
- **入口和令牌只通过 Tampermonkey 的 GM 存储**保存（`whc.endpointUrl`）；**不写 localStorage 的入口/令牌**，不写页面 DOM、不写日志、不暴露到 `window`。localStorage 只写 §3.6 的最小提交账本（aid/gid、状态、时间、runId），绝不包含入口 URL/token、e-h 路径 token 或完整 URL。请求只可能发往通过严格正则的 `https://da.c.gatepro.cn/whc/<单段>`；不读取本地文件、不访问其他域名。
- **残余风险（如实说明）**：首次配置用 `window.prompt` 弹输入框。它在**来源网页的窗口上下文**中呈现，Tampermonkey 沙箱随版本/浏览器而异；恶意页面理论上可尝试 hook `prompt`。脚本本身不把令牌放进 DOM 或全局变量，但挡不住页面 hook 浏览器 API。建议先在可信图库页面或先用 Tampermonkey 菜单设好；入口 URL 的路径令牌也会出现在网络层（POST URL）及可能的浏览器历史；服务端日志脱敏由后端/网关负责。不要分享带 token 的 URL 或本机调试日志。

### 6.3 修改配置与排查

- 面板显示「尚未设置入口地址」→ 点按钮按提示粘贴，或菜单「设置 WHC 投递地址」。
- 「已保存的入口地址格式无效」→ 用菜单重新设置**完整**入口 URL；常见原因是只粘了 token、少了 `https://da.c.gatepro.cn/whc/`，或带了引号/换行/query。
- 401 → 令牌可能轮换，重新设置；403/404/405/415 → 确认入口 URL 是管理员提供的完整入口 URL（不要改用旧 `/whc` 或加 query）。
- 429 → 该目标已记 failed 并锁定，不能重发（要重试先重置记录，§3.6）；502/503/504 → 同样 failed 锁定。超时/断网 → 「结果未知」unknown 锁定；**不要重复提交**。若状态是「等待确认（已锁定）」：这是刷新/关闭前的 pending，查看 Dagu runId，不要重复点。
- **面板有、缩略图按钮没有** → 确认是列表页且卡片结构符合 §3.2（图/背景图在链接内且 ≥48px），或 e-h 标准 `table.itg.gltc` 行符合 §3.3（`.glthumb#it<gid>` + 同一行 `td.gl3c.glname` 唯一 gallery `a` 且 gid 一致）；纯文字标题没有按钮是预期。若图库卡片被站点改成新结构，请用右下角面板投递详情页并反馈。
- **面板没出现** → 确认是三条 `@match` 之一且 HTTPS、Tampermonkey 中脚本启用、已刷新；不是 `www.e-hentai.org` / `exhentai.org`。
- 看 Dagu 运行：拿面板上的 `runId` 到 Dagu 界面查该次执行；本脚本不提供 Dagu 登录态，也不会抓管理页。
- 清空配置：菜单「清除 WHC 投递地址」。


## 7. 本地测试

完整源码测试位于本仓库 `test/`，无第三方依赖，需要 Node.js 24（原验证环境 Node 24.21.0）。

```sh
npm run check                 # node --check whc.user.js
npm test                      # 6 个 node:test 文件 → 79 tests / 79 pass
npm run test:wnacg-pages      # 仅 WNACG 分页 URL 的 5 个单测
npm run test:persistence      # 本地提交账本 / 防重复提交 17 个单测
npm run test:browser          # 可选：headless Chrome 本地 fixture 冒烟（macOS）
```

单元测试直接加载真实 [whc.user.js](../whc.user.js)，使用假 DOM、假 `localStorage` 与 mock `GM_*`，不请求网络、不读取真实令牌。浏览器冒烟用一次性 headless Chrome profile 和本地拦截 fixture；测试运行产生的 `evidence/` 输出被 `.gitignore` 忽略，不随仓库提交。原开发环境的验收记录与截图未纳入公开仓库。

当前仓库未配置 CI；测试结果以你在本地运行 `npm test` 为准。`localStorage` 防重账本的边界（同浏览器同 origin；无原子 CAS）见 §3.6。

## 8. 文件清单

| 文件 | 说明 |
| --- | --- |
| [whc.user.js](../whc.user.js) | **要安装的最终单文件用户脚本**（v1.3.0，自包含；本地提交账本 / 防重复） |
| [README.md](../README.md) | 仓库首页：安装、更新、仓库用途 |
| [CHANGELOG.md](../CHANGELOG.md) | 版本变更记录 |
| [docs/whc.md](./whc.md) | 本说明：WHC 脚本的行为、权限、测试 |
| [package.json](../package.json) | 本地测试脚本（无依赖，type=module） |
| [test/whc.test.mjs](../test/whc.test.mjs) | 29 个原有面板测试 |
| [test/thumb.test.mjs](../test/thumb.test.mjs) | 14 个 WNACG 缩略图 overlay 测试 |
| [test/ehentai.test.mjs](../test/ehentai.test.mjs) | 7 个 e-h 标准列表行绑定测试 |
| [test/ehentai-thumbview.test.mjs](../test/ehentai-thumbview.test.mjs) | 7 个 e-h Thumbnail dm_t 缩略图视图测试 |
| [test/wnacg-pages.test.mjs](../test/wnacg-pages.test.mjs) | 5 个 WNACG 分页 URL 测试（v1.1.2） |
| [test/persistence.test.mjs](../test/persistence.test.mjs) | 17 个 localStorage 提交账本 / 防重复 / 跨刷新 / 跨 tab / 容错测试（v1.3.0） |
| [test/fixtures/ehentai-gltc.html](../test/fixtures/ehentai-gltc.html) | 脱敏的 25 行 e-h 标准列表合成 fixture |
| [test/fixtures/ehentai-thumbview.html](../test/fixtures/ehentai-thumbview.html) | 脱敏的 25 卡 e-h dm_t 合成 fixture |
| [test/harness.mjs](../test/harness.mjs) | 最小假 DOM + GM_* mock，执行真实 userscript |
| test/browser-*.mjs | 4 个可选 headless Chrome 本地 fixture 冒烟 |
| [test/live-wnacg-readonly.mjs](../test/live-wnacg-readonly.mjs) | 可选匿名只读真实 WNACG 页面复核（GM mock，不提交） |

## 9. v1.3.0 更新摘要（本地提交账本 / 防重复）

- 新增 `window.localStorage` 账本 key `whc.submissions.v1`，按目标身份记录 `pending` / `accepted` / `failed` / `unknown`：WNACG 用 `wnacg:<aid>`，e-hentai 用 `ehentai:<gid>`；不存入口 URL、入口令牌、e-h 路径 token 或完整 URL。
- 在调用 `GM_xmlhttpRequest` 之前同步写入 `pending` claim；**任何发送后的结果（含 400/401/429/5xx 失败、超时、网络错误、未知结果）都会锁定该目标，不再自动或手动重发**。
- 刷新页面或重新打开同 origin 页面仍保持锁定；同源其它标签页通过 `storage` 事件同步；既有的 WNACG 缩略图、e-h 行/缩略图按钮与主面板共享账本。
- 仅在**同一浏览器、同一 origin、未清站点数据**时有效：`www.wnacg.com` / `wnacg.com` 与 `e-hentai.org` 各自一份；其它浏览器/设备/无痕模式或清除站点数据后不再识别。多标签页同时点击存在理论竞态（localStorage 无原子 CAS），后端幂等是最后防线。
- `localStorage` 不可用时使用内存锁并在界面提示，刷新后可能丢失；未配置、取消 prompt、入口非法或未真正发送的请求不写账本。
- 新增 `test/persistence.test.mjs` 17 个单测；测试总数 79，79 pass。
