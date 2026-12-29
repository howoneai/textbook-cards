# 视觉骨相与排版 Token（`design-tokens`）

本文件锁死 Greg Isenberg / Edward Tufte 风格印刷微教材的视觉参数，确保跨主题、跨语言稳定输出一致的出版级质感。

## 1. 固定画布规格（严禁浮动野尺寸）

| 产出类型 | 逻辑画布（CSS px） | `deviceScaleFactor` | 最终 PNG 分辨率 | 比例 | 适用场景 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 单卡（封面 / 章节页，≤18 页） | `1200 × 1600` | `1.5` | `1800 × 2400`（432 万像素） | `3:4` | X Carousel、小红书、微信小绿书、LinkedIn（同步默认出多页 PDF） |
| 深炭总览主图（默认必出） | `1200 × 1600` | `1.5` | `1800 × 2400` | `3:4` | 与单卡混排发帖做第 1 张首图（零裁切） |
| 深炭总览方图（按需附带） | `1200 × 1200` | `1.5` | `1800 × 1800` | `1:1` | X / LinkedIn / 朋友圈单图发帖 |

## 2. 色彩系统（90% 黑白灰秩序 + 10% 唯一高光刀口）

- **单卡纸面**：纯白 `#FFFFFF`（不加泛黄做旧滤镜或假纸斑）。
- **主标题 / 粗线 / 章节大号**：墨黑 `#141414`。
- **正文 / 表格 / 边注**：深炭黑 `#1E1E1E` / `#262626`。
- **页眉 / 表头 / 图注次级字**：中性灰 `#4A4A4A` / `#5E5E5E`；页脚来源灰 `#6B6B6B`。
- **表格细横线 / SVG 网格**：极浅灰 `#DCDCDC` / `#EAEAEA`。
- **唯一语义高光色**：荧光黄 `#FFE45C`（直角矩形色块，`-webkit-box-decoration-break: clone`）。高光样式由 `render_cards.js` 内置居中参数保障：正文 `mark / .hl`、封面 `.hl-title`、小标题 `h3.sub-h .hl`、整行表格高亮 `tr.hl-row td` 均保持文字在黄块内垂直居中，不贴底、不切降部。
- **总览图台面**：均匀深炭 `#161616`（不加径向光斑、纹理噪点、边框高光）；书页用短接触阴影 `0 1px 2px rgba(0,0,0,0.58), 0 4px 10px rgba(0,0,0,0.28)`，呈现「纸贴台面」而非「悬浮贴图」。

## 3. 中英分轨真字库与字阶

- **内置修正版 Bitstream Charter（防标黄贴底根因）**：部分公开渠道下载的 `Charter *.otf` 存在 OpenType 符号位缺陷（`hhea.descent = +236`、`OS/2.sTypoDescender = +240` 被错误写成正数），会导致浏览器行盒基线上浮、所有荧光黄 `<mark>` 与 `.hl-title` 严重贴底。本 Skill 已在 `templates/fonts/` 内置修正为负降部（`-236 / -240`）的 4 个标准字重（`Charter-Regular/Bold/Italic/BoldItalic.otf`）及 `DMSans[opsz,wght].ttf`，由 `render_cards.js` 与 `render_overview.js` 自动注入 `@font-face`，跨 macOS / Linux / Windows 稳定生效。
- **中文字体依赖**：渲染中文卡时，目标环境须安装至少一套中文真衬线宋体（macOS 自带 `Songti SC`，Linux 可装 `Noto Serif CJK SC`）与中文无衬线（`PingFang SC` / `Noto Sans CJK SC`）。`default` 正文与边注全程坚持真衬线；`stickman-margin` 右栏眉批与图注使用原生多字重人文无衬线（内置 `DM Sans` + `PingFang SC` / `Noto Sans CJK SC`），杜绝单字重手写体伪粗发糊。

### 中文版字族与字阶
- **大标题与小节标题**：`"Charter", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif`
- **正文、表格、边注、页脚**：`"Charter", "Georgia", "Songti SC", "STSong", "Noto Serif CJK SC", serif`
- **中文次级位（页眉书名、表头、图注、副题）**：`"Charter", "Songti SC", "Noto Serif CJK SC", serif`（正体清朗衬线，不强制假斜体锯齿）
- **字号**：封面主标 `62–96px`（按行宽防折行）｜章节大号 `72px`｜章节标题 `46px`｜小节 `25px`｜正文 `22px`（行高 `1.62`）｜底部收束 `19.5px`｜表格 `19px`｜边注 `18.2px`（行高 `1.56`）｜页眉与表头 `18px`｜图注 `17.8px`｜页脚 `16.5px`。

### 英文版字族与字阶
- **全套统一**：`"Charter", "Georgia", serif`（Regular 400 / Bold 700 / True Italic 400，`font-kerning: normal; hyphens: none;`）。
- **字号**：封面主标 `88–92px`（行高 `1.04–1.16`，字距 `-0.03em`）｜章节大号 `72px`｜章节标题 `42px`｜小节 `23.5px`｜正文 `20.5px`（行高 `1.56`）｜底部收束 `18.5px`｜表格 `17.8px`｜页眉与表注 `17.5px`｜边注与图注 `17px`（行高 `1.48`）｜页脚 `15.5px`。

## 4. 版心网格与 Tufte 双栏

- **单卡边距**：内页 `padding: 50px 76px 40px 76px`（封面顶边距 `64px`），版心净宽 **`1048px`**。
- **内页 Tufte 双栏**：`grid-template-columns: 728px 262px; column-gap: 58px;`（左主栏 70%、右无框边注 25%、中间呼吸沟 5%）。
- **封面下半区双栏**：`grid-template-columns: 484px 496px; column-gap: 68px;`（左首字下沉导语、右三线目录表）。
- **底部收束区（`.ex-block`）**：`margin-top: auto; padding-top: 14px; border-top: 2px solid #141414;`，左标签宽 `116px`（`default` 中文 `核心判断`）/ `96px`（`stickman-margin` 中文 `划重点`）/ `142px`（英文 `Key Takeaway`）+ 右侧 1–2 行凝练判断，下方紧接单行 `.page-foot`。

## 5. 三线学术表与定制 SVG 图解规范

- **三线表**：仅留 `border-top: 2px solid #141414`、表头下 `1px solid #141414`、表底 `2px solid #141414`、行间 `1px solid #DCDCDC`，绝不画竖线、绝不加斑马纹或圆角边框。第一列加粗（`font-weight: 700`）；需要突出目标/胜出方案时直接给整行加 `class="hl-row"` 整行标黄。
- **定制 SVG**：
  - 坐标轴与主线条 `stroke="#141414" stroke-width="1.3–1.8"`；辅助线 `#DCDCDC` / 虚线 `stroke-dasharray="5,4"`。
  - 图内矩形统一直角（`rx="0"`），**严格禁止细条胶囊或圆角标签**。
  - 图内文字一律使用与页面同源的衬线字族（`stickman-margin` 模式下由 `sketch_svg.js` 自动切为清晰多字重人文无衬线与等宽代码体），字号不小于 `13px`（逻辑 px），左右两端至少留 `6px` 内距防越界。

## 6. 深炭总览图固定排版参数与防死黑洞门禁

- **`3:4` 主总览图（`1200×1600 @1.5x = 1800×2400`）**：四边外距 `padding: 72px 54px 54px 54px`；上方雕塑级大标题（可用 `"titleHighlightPosition": "first"` 与封面保持一致只标黄第一行，或沿用首行白字 + 后行黄块）+ 2 行精炼副题 + 极细 `#303030` 分割线与左右元数据（**元数据与来源栏只写真实出处、作者或日期，严禁写自报页数或风格名的无意义小字**）。
  - **8 页（`4×2`）等扁矩阵防空洞**：因 `4×2` 书页矩阵仅高约 `704px`，`render_overview.js` 支持在 `3:4` 中部插入可选 `indexStrip`（3–4 枚硬数据锚点横条），把标题区与书页矩阵之间的间距稳控在合理呼吸范围，杜绝顶部死黑洞。
- **`1:1` 单发方图（`1200×1200 @1.5x = 1800×1800`）**：
  - `3×2`（6 页）矩阵占高约 `968px`，顶部采用紧凑两行标题（`36–39px`）+ 单行来源说明；
  - `4×2`（7–8 页）矩阵仅占高约 `710px`，`render_overview.js` 自动把顶部标题升格至舒展的 `56–62px` 三行版式 + 副题 + 来源栏，彻底消灭小标题配巨大死黑洞的比例失调。
- **防空洞硬门禁**：`render_overview.js` 校验 `12px ≤ gapBetween ≤ 150px`；若超出上限即报警提示补充 `indexStrip` 或调整标题字阶。
- **多页适配**：4 页用 `2×2`、6 页用 `3×2`、8 页用 `4×2`、9 页用 `3×3`、10–12 页用 `4×3`、13–15 页用 `5×3`、16–18 页用 `6×3`，所有书页保持严格 `3:4` 比例与等距行列间隙。
