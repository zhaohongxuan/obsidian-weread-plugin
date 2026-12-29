<h1 align="center">Obsidian 微信读书插件</h1>

<p align="center">
  <b>把微信读书的划线、想法和书评，带回你的 Obsidian。</b><br>
  用书架、日历、阅读统计与收藏画布，重新发现自己的阅读记录。
</p>

<p align="center">
  <a href="https://github.com/zhaohongxuan/obsidian-weread-plugin/releases/latest"><img src="https://img.shields.io/github/v/release/zhaohongxuan/obsidian-weread-plugin?style=flat-square&labelColor=27272A&color=7C3AED" alt="最新版本"></a>
  <a href="https://github.com/zhaohongxuan/obsidian-weread-plugin/actions/workflows/CI.yml"><img src="https://img.shields.io/github/actions/workflow/status/zhaohongxuan/obsidian-weread-plugin/CI.yml?style=flat-square&labelColor=27272A&color=7C3AED" alt="CI"></a>
  <a href="https://github.com/zhaohongxuan/obsidian-weread-plugin/releases"><img src="https://img.shields.io/github/downloads/zhaohongxuan/obsidian-weread-plugin/total?style=flat-square&labelColor=27272A&color=7C3AED" alt="下载量"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/zhaohongxuan/obsidian-weread-plugin?style=flat-square&labelColor=27272A&color=7C3AED" alt="MIT License"></a>
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> &nbsp;·&nbsp;
  <a href="#界面预览">界面预览</a> &nbsp;·&nbsp;
  <a href="#同步与数据">同步与数据</a> &nbsp;·&nbsp;
  <a href="#使用文档">使用文档</a> &nbsp;·&nbsp;
  <a href="https://github.com/zhaohongxuan/obsidian-weread-plugin/releases">更新记录</a>
</p>

<p align="center">
  <img src="./docs/screenshots/3.8.0/shelf.webp" alt="微信读书插件书架：书籍摆放在拟物书架上，顶部可切换今日、书架、回顾、收藏、统计与书墙" width="100%">
</p>

## 书架与阅读工作台

在同一个微信读书页面中切换 **今日 / 书架 / 回顾 / 收藏 / 统计 / 书墙**，图标配合文字显示，激活页面以主题色和下划线标识。页面按需加载，切换时保留筛选、浏览与滚动状态；书籍详情在页面内打开，通过面包屑返回；顶部 Tab 栏最右侧的设置图标可打开微信读书插件设置。

今日和回顾采用单行头部：日期在左，缓存数量和更新时间靠右，最右侧的刷新图标可立即校验笔记。笔记时间显示到时分，列表标题旁的排序图标可切换最新或最早优先；原文、复制和收藏工具成组靠右。书籍详情将阅读进度放在阅读状态、时长的右侧，窄屏下自动换行。

书架顶部为单行工具栏：左侧显示书籍数、笔记数和上次同步时间，右侧依次是搜索（按 `/` 也可打开）、筛选、排序、视图切换、同步历史和同步图标。筛选面板按阅读状态、同步状态、类型和官方一级分类分组，可组合使用；分类暂缺的书可通过「暂未获取分类」查看。

书架提供 **卡片**、**封面** 与 **拟物书架** 三种视图，可点击工具栏的视图图标或在插件设置中切换。卡片视图在封面旁展示书名、作者、标签、笔记数和最近阅读；拟物书架把书摆在悬浮隔板上，书单显示为收纳盒。窄屏下视图图标只保留当前视图，点击即可轮换到下一种。

![拟物书架：书立在悬浮隔板上，书单显示为收纳盒](./docs/screenshots/3.8.0/shelf.webp)

<details>
<summary>封面视图</summary>

![书架封面视图：书单拼贴与书籍封面](./docs/screenshots/3.8.0/cover.webp)

</details>

| 页面 | 可以做什么                                                                                 |
| ---- | ------------------------------------------------------------------------------------------ |
| 今日 | 查看今天的阅读时长、划线与想法，继续阅读最近翻开的书，从「旧句重逢」找回往日划线。         |
| 书架 | 卡片、封面或拟物书架视图；搜索书籍、进入书单，按分类、类型、阅读和同步状态筛选，打开详情、同步笔记或查看同步历史。 |
| 回顾 | 按笔记创建日期浏览日历，「那年今日」按年份分组，搜索全部缓存笔记并跳转原文或复制正文。     |
| 收藏 | 星标个人划线，按列表、卡片或原生 Canvas 整理，搜索、排序、取消和撤销收藏。                 |
| 统计 | 查看周、月、年和累计阅读时长，以及热力图、阅读节奏、书籍排行和分类偏好。                   |
| 书墙 | 按读完时间展示每年或全部年份读完的书，可选「书架墙」「年度十本」模板，并导出 PNG 图片；导出时可设置阅读时长、署名、标识和背景。 |

## 安装

需要 **Obsidian 1.7.2 或更新版本**。支持桌面端与移动端；收藏画布需要启用 Obsidian 内置的 **Canvas** 插件。

### 从社区插件安装

打开「设置 → 第三方插件 → 浏览」，搜索 `Weread`，安装并启用插件。

### 手动安装

从 [最新 Release](https://github.com/zhaohongxuan/obsidian-weread-plugin/releases/latest) 下载安装包，将其中的 `obsidian-weread-plugin` 文件夹放入笔记库的 `.obsidian/plugins/` 目录，随后在 Obsidian 中重新加载并启用插件。

也可以分别下载三个发布文件，目录结构应为：

```text
<笔记库>/.obsidian/plugins/obsidian-weread-plugin/
├── main.js
├── manifest.json
└── style.css
```

保留发布包中的文件名 `style.css`，不要改成 `styles.css`。更新已有安装时，请保留原目录中的配置和缓存文件。

## 快速开始

> **首次同步前请留意：同步会重新生成书籍笔记正文。** 个人批注和永久笔记建议保存在独立笔记中，通过 Obsidian 链接或块引用关联原文。插件保持从微信读书到 Obsidian 的单向同步，不会把本地修改写回微信读书。

1. **配置登录**：打开「设置 → Weread」。桌面端可使用「扫码获取」；也可手动填写 API Key。移动端可前往 [微信读书 Skills 页面](https://weread.qq.com/r/weread-skills) 获取 Key，再粘贴到设置中。
2. **选择保存位置与模板**：设置书籍笔记的保存位置，在「主题管理」选择同步模板。
3. **打开书架**：点击左侧微信读书图标，或在命令面板执行「打开微信读书书架」。
4. **同步笔记**：点击书架工具栏的同步按钮，或在命令面板执行「同步微信读书笔记」。左侧图标的右键菜单也提供同步入口。

### 登录方式与功能范围

建议优先配置 API Key；需要同步公众号文章笔记时，还需要有效 Cookie。

| 功能                             | 认证要求                                  |
| -------------------------------- | ----------------------------------------- |
| 普通书籍笔记同步、书架浏览       | API Key 或 Cookie                         |
| 阅读统计、社区热门划线、公开书评 | API Key                                   |
| 公众号文章的划线、想法与章节数据 | Cookie；仅填写 API Key 不足以使用这些接口 |

桌面扫码登录会获取 Cookie，并在验证成功后尝试获取 API Key。若某项功能不可用，请先检查对应凭据。API Key 不等同于微信读书网页的登录会话。

## 界面预览

<details>
<summary>今日：阅读概览、最近翻开的书与旧句重逢</summary>

![今日阅读概览与旧句重逢](./docs/screenshots/today.webp)

今日与回顾共用本地笔记缓存。首次加载后默认每天校验一次，也可在设置中改为每天两次；「刷新笔记」可以立即校验。数量未变化时复用已缓存详情。

今日、回顾、那年今日、旧句重逢、收藏和书籍详情中的句子卡片均可通过分享图标生成 PNG。默认使用「纸间」，也可选择「书封」「夜读」或带细腻纸纹的「素纸」。「素纸」默认只显示正文。在任意模板中，都可以使用预设字体、从本机选择字体文件，或在设备支持时浏览系统字体。下次分享会沿用上次的字体，也可以从「最近使用」切换。还可以按需勾选页眉、封面、署名、书名、作者、章节和日期。长内容会自动延长卡片。预览中可切换模板、设为默认、调节正文字号，并复制或保存图片。支持文件分享的设备还可打开系统分享。全局署名可在「设置 → Weread → 书架设置 → 分享署名」中配置，弹窗中修改也会自动保存，关闭或重载后保留。更多说明见[分享卡片](./docs/quote-share-cards.md)。

</details>

<details>
<summary>回顾：日历、历史笔记与那年今日</summary>

![回顾日历与历史笔记](./docs/screenshots/review.webp)

按创建日期查看个人划线和想法，日期背景随笔记数量增加而加深，悬停可查看具体数量；选定日期的笔记在独立区域内滚动。刷新和继续加载时保留位置，切换日期或筛选后回到顶部。

桌面端的书架、详情、今日、回顾与收藏阅读入口遵循「阅读入口」设置：网页版会进入网页阅读器并尽量定位到原划线，App 使用 deeplink；网页阅读器可另选新标签页或新窗口。**移动端（iOS、iPadOS、Android）始终通过 deeplink 打开微信读书 App**，不受桌面端的网页偏好影响；移动端设置页会显示固定的 App 入口并禁用网页版选项。移动端缺少有效定位信息时打开 App 中的对应书籍。

网页阅读器先打开对应章节，再定位划线；横向翻页与纵向阅读均以实际显示的正文为依据，笔记侧栏和隐藏预排版文字不算定位成功。确认成功后自动收起笔记侧栏，让目标正文直接可见。同章节切换另一条划线时会重新定位，后一次点击会取消前一次尚未完成的查找。无法确认精确位置时会明确提示，不会把打开笔记列表当作成功。

日历反映的是已缓存笔记的创建历史，不能恢复没有记录的完整阅读轨迹。

</details>

<details>
<summary>书籍详情：章节划线、个人想法、热门划线和书评</summary>

![书籍详情与个人划线收藏](./docs/screenshots/book-detail.webp)

在书架点击封面或标题即可进入详情，也可执行「打开当前书籍详情」。划线与笔记数量显示在封面下方，阅读状态、时长与进度放在书籍信息一侧；「去阅读」「本地笔记」「刷新」「同步笔记」采用图标加文字。个人划线支持原文跳转、复制和星标收藏；从详情返回时保留来源页面的状态。

「刷新」重新读取详情，「同步笔记」才会更新本地书籍 Markdown。历史本地划线缺少来源 ID 或创建时间时，需要联网补齐后再收藏，以避免重复记录。

</details>

<details open>
<summary>书墙：书架墙、年度十本与分享图导出</summary>

![书墙 · 书架墙：按月份摆上书架](./docs/screenshots/3.8.0/wall-calendar.webp)

![书墙 · 导出的年度十本分享图](./docs/screenshots/3.8.0/export-top10.webp)

书墙只收录有读完时间的书，可按年份或「全部年份」查看；书架墙支持正序 / 倒序，年度十本按阅读时长排序。「导出图片」按面板当前布局生成 PNG，可设置阅读时长、署名、标识和背景（云白、墨绿、酒红或自定义），并保存、复制或存入笔记库。书墙数据缓存 24 小时，点击刷新可立即更新；同步黑名单中的书不会出现在书墙上。

</details>

<details>
<summary>阅读统计：时长、节奏、排行与分类偏好</summary>

![阅读统计与阅读节奏](./docs/screenshots/reading-stats.webp)

支持周、月、年和累计概览；周、月的连续阅读天数、峰值日期和活跃天数按每日阅读时长计算。热力图采用紧凑小格，宽屏下阅读时长图表与时长榜并排，窄屏上下排列；热力图在窄屏中可以横向浏览。

</details>

## 收藏与 Canvas

![收藏卡片视图：搜索、收藏与书籍计数及柔和渐变瀑布流](./docs/screenshots/favorites.webp)

在今日、回顾、那年今日、旧句重逢或书籍详情中，点击个人划线旁的星标即可收藏。收藏页左侧是可自适应加宽的搜索框，下方通过图标展示收藏条数与去重书籍数，搜索时随当前结果更新；右侧可按收藏时间切换最新或最早优先，并通过图标切换卡片/列表视图。卡片采用按实际内容高度衔接的瀑布流，减少长短摘录之间的空白；窗口大小、字体或内容变化时自动重排，窄屏显示为单列。卡片使用更淡的柔和多色渐变与阴影，同一条收藏的配色保持稳定，搜索或排序时不会跳色；取消后支持限时撤销。个人想法和社区热门划线暂不支持收藏。

点击工具栏最右侧的画布图标（「在Canvas中打开收藏」），或执行「打开微信读书收藏画布」，即可整理同一份收藏：

- **书籍封面卡片**：同一本书复用一个节点，展示封面、书名和作者。匹配到唯一的本地书籍笔记时显示「打开本地笔记」链接；没有本地笔记时不显示链接。
- **紧凑句子卡片**：展示正文与出处，不重复放置封面；默认宽 360px，高度按内容调整，手动修改过的尺寸和位置保留。
- **简洁连线**：只自动连接「书籍 → 句子」，不把所有书籍连接到「我的收藏」说明节点。
- **删除行为**：删除句子卡片会取消对应收藏；删除书籍卡片不会取消句子收藏，下次打开或保存时可补回书籍关联。

收藏默认保存在笔记库根目录的 `favorites.canvas`，可在「设置 → Weread → 书架设置 → 收藏画布保存目录」中更改。填写相对目录后点击「应用」，空目录表示根目录；切换前请先保存并关闭已打开的收藏画布。原目录文件会保留，目标已有收藏文件时停止迁移，不覆盖已有数据。

收藏不依赖登录状态。清理笔记缓存、退出登录或远端划线变化，不会自动清除收藏快照；在 Canvas 中主动编辑正文会更新本地收藏，不回写微信读书或书籍 Markdown。

备份笔记库时请包含所选目录中的画布、备份和迁移原件。旧版 `WereadData/favorites` 的收藏会校验后迁往设置的位置，原目录保留。首次层级迁移也会保留原始画布归档；已升级的画布需使用支持新格式的插件版本。多设备同时离线编辑不保证自动合并。更多迁移、原生编辑和恢复规则见 [收藏设计说明](./docs/favorites-design.md)。

## 常用设置

| 设置               | 默认或用途                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 书架展示模式       | 默认「书架模式」，包含文件夹与书籍；「笔记本模式」聚焦有笔记的书和本地同步状态。                                    |
| 书架视图           | 默认封面视图，可切换卡片（封面＋详情）与拟物书架；按最近阅读排序。                                                  |
| 阅读入口           | 桌面端默认网页版，可选 App，并可设置网页新标签页或新窗口；iOS、iPadOS、Android 固定通过 deeplink 打开微信读书 App。 |
| 收藏画布保存目录   | 默认笔记库根目录，应用相对目录后安全迁移并保留原文件。                                                              |
| 收藏默认视图       | 默认卡片，可切换列表。                                                                                              |
| 旧句重逢排除书籍   | 点击旧句卡片的黑名单图标可排除整本书或公众号，在设置中点击「选择书籍」可恢复；不隐藏书架、日历或收藏中的内容。      |
| 旧句重逢包含公众号 | 默认开启；在设置中切换，今日与回顾共用并记住选择，不影响公众号笔记同步与完整回顾列表。                  |
| 笔记缓存校验       | 默认每天一次，可改为每天两次；手动刷新可立即校验。                                                                  |
| 定时同步           | 默认关闭，可按需开启并配置间隔。                                                                                    |

「书架模式 / 笔记本模式」决定展示哪些书；「卡片 / 封面 / 拟物书架」决定书籍如何呈现，两者可以分别选择。

## 同步与数据

### 普通同步与强制同步

普通同步会比较划线和想法数量，数量未变化时跳过更新。因此，远端正文编辑、划线位置调整或模板变更，可能不会仅凭数量检测触发重新生成。

需要重新生成时，可执行「强制同步微信读书笔记」。强制同步跳过数量检查，仍遵循已配置的同步过滤条件。同步过程遇到网络错误时，可检查登录与网络后重试。

同步支持书籍元数据、个人划线、想法、章节点评和书评；可配置文件命名、分类子目录及自定义 Frontmatter。社区热门划线需 API Key，并在设置中单独开启。

### Daily Notes

可把当天读书笔记的块引用插入 **已经存在** 的 Daily Note。请先配置 Daily Notes 的目录、日期格式及插入区间；使用 Periodic Notes 时，应填写与其一致的格式，例如 `YYYY/[W]ww/YYYY-MM-DD`。

插件会替换指定起止标记之间的内容，不会自动创建缺失的 Daily Note。个人文字请写在该同步区间之外。

可在「设置 → Weread」中配置 Daily Notes 块 ID 模板。默认格式为 `^{{ highlight.bookmarkId }}`；若书籍笔记使用自定义块 ID，请与此处保持一致，例如 `^literature-{{ highlight.bookmarkId }}`。

### 同步模板

在「主题管理」中选择内置主题，或「复制并自定义」后编辑。这里的主题是同步笔记的内容模板。

| 内置主题         | 适合的组织方式                                 |
| ---------------- | ---------------------------------------------- |
| 合并式模板       | 将划线与想法穿插展示，适合顺着原文回顾。       |
| 分离式模板       | 将划线与笔记分区展示，适合集中整理。           |
| 微信官方笔记主题 | 展示书籍元数据和笔记，适合保留完整的书籍记录。 |

自定义主题支持编辑、复制及 JSON 导入导出，也可从 URL 导入。具体操作见 [模板编辑器使用说明](./docs/template-editor-window.md)。

## 常见问题

**点击左侧图标为什么没有开始同步？** 该图标用于打开书架。同步请使用书架工具栏、图标右键菜单，或命令「同步微信读书笔记」。

**修改模板后为什么笔记没更新？** 普通同步会跳过划线和想法数量未变化的书籍，可使用强制同步重新生成。请先备份个人修改。

**为什么有些功能提示需要 API Key 或 Cookie？** 不同接口的认证要求不同，参见上方的[功能范围](#登录方式与功能范围)。Cookie 或 Key 失效时需要重新配置；已配置 API Key 后，书架接口失败不会静默切换到另一个 Cookie 账号。

**为什么书籍卡片没有本地笔记链接？** 需要先同步出对应书籍笔记，并能通过 bookId 找到唯一匹配文件。只浏览远端书架不会自动创建本地笔记。

## 使用文档

- [版本更新与安装包](https://github.com/zhaohongxuan/obsidian-weread-plugin/releases)
- [V2 使用指南：认证与同步](./docs/weread-v2-guide.md)
- [模板编辑器使用说明](./docs/template-editor-window.md)
- [收藏画布与数据恢复规则](./docs/favorites-design.md)
- [使用 Dataview 管理书籍](https://github.com/zhaohongxuan/obsidian-weread-plugin/wiki/%E4%BD%BF%E7%94%A8Dataview%E8%BF%9B%E8%A1%8C%E4%B9%A6%E7%B1%8D%E7%AE%A1%E7%90%86)
- 开发参考：[Agent API](./docs/weread-agent-api.md) · [Cookie API](./docs/weread-api.md)
- [反馈问题或建议](https://github.com/zhaohongxuan/obsidian-weread-plugin/issues)

## 赞赏

如果这个插件对你有帮助，欢迎支持后续维护。

<img src="https://github.com/zhaohongxuan/obsidian-weread-plugin/assets/8613196/661a1d1b-6f45-493b-adb5-6f53fbf2d499" width="240" alt="赞赏二维码" />

## 项目说明与致谢

本项目为非官方插件，用于整理本人账号可访问的阅读记录，不提供书籍正文下载。项目采用 [MIT 许可证](./LICENSE)。

感谢 [wereader](https://github.com/arry-lee/wereader)、[Kindle Plugin](https://github.com/hadynz/obsidian-kindle-plugin)、[Hypothesis Plugin](https://github.com/weichenw/obsidian-hypothesis-plugin)、[Obsidian Plugin Developer Docs](https://marcus.se.net/obsidian-plugin-docs/)、[http-proxy-middleware](https://github.com/chimurai/http-proxy-middleware) 和 [Nunjucks](https://github.com/mozilla/nunjucks)。

[![Star History](https://api.star-history.com/svg?repos=zhaohongxuan/obsidian-weread-plugin&type=Timeline)](https://star-history.com/#zhaohongxuan/obsidian-weread-plugin&type=Timeline)
