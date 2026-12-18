# tmscript

**Tampermonkey 用户脚本专用仓库。** 每个用户脚本是一个自包含的 `.user.js` 文件，放在仓库根目录，可直接从 GitHub raw 链接安装或更新。

当前收录：

| 脚本 | 版本 | 适用站点 | 用途 |
| --- | --- | --- | --- |
| [whc.user.js](./whc.user.js) | 1.3.0 | `www.wnacg.com` / `wnacg.com` / `e-hentai.org` | 手动把当前图库页面或列表中的图库链接投递到 WHC 入口（Dagu 排队下载入库），本地持久记录并防止重复提交 |

> WHC 是一个需要管理员提供入口地址的外部服务，不是本仓库的一部分。本仓库不包含真实入口令牌。

## 安装 WHC 页面投递脚本

**直接安装地址（raw，始终指向 main 分支最新提交）：**

<https://raw.githubusercontent.com/yorkane/tmscript/main/whc.user.js>

1. 在浏览器安装 Tampermonkey 扩展。
2. 打开上面的 raw 链接。Tampermonkey 通常会拦截用户脚本并显示安装页；若浏览器只显示源码，打开 Tampermonkey 管理面板 → **添加新脚本**，用源码全文替换编辑器内容并保存。也可在管理面板的 **实用工具 → 导入文件** 中选择下载的 `whc.user.js`。
3. 确认脚本名为 **WHC 页面投递**、`@version 1.3.0`，然后保存/安装。
4. 打开已安装脚本的站点页面并刷新。右下角会出现「WHC · 图库投递」面板；列表页符合条件的位置会出现「下载」小按钮。

### 首次配置入口地址

入口地址 **包含令牌，等同密码**，由管理员单独提供，**不在本仓库、脚本源码或 git 历史中**。首次使用前：

- 点击 Tampermonkey 图标 → **WHC 页面投递 → 设置 WHC 投递地址**，粘贴**完整入口 URL** 并保存（不会发请求）；或
- 首次点击面板「投递到 WHC」，在输入框首次提示时粘贴完整入口 URL。

脚本只接受固定 WHC 主机上 `/whc/<单段令牌>` 的 HTTPS 地址（可带一个尾斜杠），保存时去掉首尾空白与单个尾斜杠。入口地址仅保存在 Tampermonkey 的脚本存储（`GM_setValue('whc.endpointUrl', …)`）中，**不写入 localStorage**（v1.3.0 的本地提交账本只保存作品标识、状态与时间戳，不含入口 URL、令牌、完整 URL 或请求内容）；脚本不写页面 DOM、不写日志。请勿将带令牌的地址、截图或日志贴到 Issue、聊天或 git 中。菜单 **清除 WHC 投递地址** 可删除配置（不清提交账本）。

> **公共文档说明**：脚本保留原测试版本未改，首次配置的内置提示文案中仍有一处原始部署环境的 macOS 本机文件路径。它只是文字提示，脚本不会读取任何本地文件；其他用户请直接粘贴管理员提供的完整入口 URL。

### 怎么用

- **当前页面面板**：在受支持的 WNACG / E-Hentai 图库详情页，点「投递到 WHC」。面板显示 `已受理` 与 `runId` 只表示后端排队成功，**不代表下载已完成**；脚本不轮询。点击前不会自动发送请求。
- **本地持久防重复（v1.3.0）**：每次发送前先在当前页面 origin 的 `localStorage`（key `whc.submissions.v1`）同步记下 `pending` claim；**任何已尝试发送后的状态都会永久锁定该目标，不再自动或手动重发**——`202` → `已受理（已锁定）`；HTTP 错误或 `ok:false` → `提交失败（已锁定）`；超时/网络错误/未知响应 → `结果未知（已锁定）`；刷新后遗留的 `pending` → `等待确认（已锁定）`。刷新、同源其它标签页（`storage` 事件）与所有缩略图/面板入口共享同一账本：WNACG 按 `wnacg:<aid>`、e-hentai 按 `ehentai:<gid>`。只对**同一浏览器、同一 origin、未清站点数据**有效；清站点数据或 `localStorage` 不可用时（后者退化为内存锁并在界面提示）不保证持久。未配置、取消 prompt、入口非法或未发出的请求不写账本。
- **WNACG 分页浏览 URL（v1.1.2）**：`https://www.wnacg.com/photos-index-page-5-aid-414198.html` 以及 `photos-slide-page-…` 现在被主面板直接接受，提交当前页原 href，不剥离 page 参数；同一 `aid` 的多种 page/slide 缩略图变体只保留一枚按钮。后端按 `aid` 规范化与去重。详见 [docs/whc.md §3.5](./docs/whc.md#35-wnacg-分页图库-urlv112-新增)。
- **列表缩略图按钮**：点「下载」会提交该缩略图链接的 `href`（不打开链接、不提交列表页地址）。每个目标状态独立：`下载 → 提交中… → 已受理 / 提交失败 / 待确认 / 等待确认`，任一已发送状态均锁定，再点不会再发请求。
- **支持的列表布局**：WNACG 缩略图卡片；e-hentai Compact 标准列表 `table.itg.gltc` 的标题旁按钮；e-hentai **Thumbnail 缩略图视图** `dm_t` 的图片右下角按钮。
- 更详细的行为、请求格式、结果文案和已知限制见 [docs/whc.md](./docs/whc.md)。

### 更新

当前脚本**没有** `@updateURL` / `@downloadURL`，不会自动检查更新。更新时重新打开 raw 链接安装新版，或用新版源码全文替换旧脚本并保存；已保存的入口地址保留。建议从本仓库 main 分支获取最新版。

## 仓库结构

```
.
├── .gitignore
├── README.md
├── CHANGELOG.md              # 版本变更记录
├── docs/
│   └── whc.md                # WHC 脚本详细说明
├── whc.user.js               # v1.3.0 最终用户脚本（直接安装）
├── package.json              # 本地测试脚本（无第三方依赖）
└── test/
    ├── harness.mjs            # 最小假 DOM + mock GM_* 测试框架
    ├── whc.test.mjs           # 面板 29 项
    ├── thumb.test.mjs         # WNACG 缩略图 14 项
    ├── ehentai.test.mjs       # e-h 标准列表行按钮 7 项
    ├── ehentai-thumbview.test.mjs  # e-h Thumbnail 视图 7 项
    ├── wnacg-pages.test.mjs   # WNACG 分页 URL 5 项（v1.1.2）
    ├── persistence.test.mjs   # localStorage 提交账本 / 防重复 17 项（v1.3.0）
    ├── browser-*.mjs          # 可选 headless Chrome 本地 fixture 冒烟
    ├── live-wnacg-readonly.mjs # 可选匿名只读真实 WNACG 页面复核
    └── fixtures/              # 已脱敏、合成的 e-h HTML fixture
```

## 本地测试

需要 Node.js 24（原验证环境 Node 24.21.0），无第三方依赖。

```sh
npm test            # node:test 单元测试：79 tests / 79 pass（含持久防重 17 项）
npm run check       # node --check whc.user.js
npm run test:wnacg-pages  # 仅 WNACG 分页 URL 单测
npm run test:persistence  # 仅本地提交账本 / 防重复单测
```

单元测试直接加载真实 `whc.user.js`，使用假 DOM 与 mock `GM_*`；**不请求网络、不读取真实令牌**。入口地址和 e-h 链接均使用明显标注为合成的假值。

可选的浏览器冒烟测试在 macOS 上使用 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`（无头、一次性 profile、本地拦截 fixture、拦截其它请求）记录截图和 JSON 到 `evidence/`（`.gitignore` 忽略，不随仓库提交）：

```sh
npm run test:browser
npm run test:browser:thumbs
npm run test:browser:eh
npm run test:browser:eh-thumbview
```

`test/live-wnacg-readonly.mjs` 是可选的匿名只读真实 WNACG 页面复核，会访问公开站点；不登录、不使用真实入口令牌。仓库当前未配置 CI。

## 贡献与安全

- Issue / PR 请勿包含带令牌的入口 URL、cookie、Authorization 或私人截图；使用合成假令牌即可。
- 每个脚本保持自包含、单文件 `.user.js`；新增脚本请放仓库根目录并在 README 的「当前收录」表中登记。
- 本仓库目前暂未附带开源许可证文件。
