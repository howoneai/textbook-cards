# textbook-cards

把长访谈、深度复盘、研究报告、方法论或高密度文章，做成 **3:4 印刷级微教材图卡套件**（`1800×2400` 无损 PNG + 无白边多页 PDF + 固定尺寸深炭总览图）的 Agent Skill。

An Agent Skill with a deterministic `HTML + CSS + SVG + Playwright` rendering engine that turns dense long-form material (interviews, research reports, post-mortems, frameworks) into publication-grade **3:4 micro-textbook card decks** and borderless multi-page PDFs — ready for X Carousels, LinkedIn Documents, Xiaohongshu, and WeChat.

## 效果预览

![双风格深炭总览示例（上排 default 纯印刷体，下排 stickman-margin 个人火柴人眉批）](docs/overview-preview.jpg)

| `default` · Greg / Tufte 印刷微教材风 | `stickman-margin` · 个人火柴人眉批教材风 |
| :---: | :---: |
| ![default 风格示例页](docs/style-default.jpg) | ![stickman-margin 风格示例页](docs/style-stickman.jpg) |

*说明：示例页中的火柴人为通用演示角色，仓库与 Skill 本身不含任何个人肖像或内置卡通资产。*

## 内置两套 3:4 风格

1. **`default`（默认）· Greg / Tufte 印刷微教材风**
   - 纯白纸面 `#FFFFFF` + 墨黑 `#141414` + 唯一语义强调色荧光黄 `#FFE45C`（直角块，零胶囊、零花哨装饰）。
   - `70 / 25 / 5` Tufte 双栏（左主栏 `728px` 承重连贯论证、原创机制 SVG 与三线学术表；右窄栏 `262px` 放五类增量硬边注，水平对位且与左栏零复读）。
   - 支持中文与地道美式英文双语，内置基线修正版 Bitstream Charter（4 字重，彻底解决开源版正降部缺陷导致的标黄贴底）与 DM Sans。

2. **`stickman-margin` · 个人火柴人黄色眉批教材风**
   - **先建立你的专属火柴人**：首次使用时，Agent 会请你上传 **1 张自己的照片或卡通头像 / IP 形象**（没图时也可口头描述 1–2 个特征生成通用定制形象，或切回 `default`）。
   - **先定妆、再补动作**：保留 2–3 个一眼认出的个人特征（发型、眼镜、配饰等），先生成 1 张举荧光笔的主形象让你确认，再以主形象为锚点按页生成透明底动作，存入本地 `stickmanDir` 永久复用。
   - **零依赖自动手绘化 SVG**：写 JSON 时照常画精准干净的几何 SVG，`sketch_svg.js` 在导出 PNG 和多页 PDF 前自动将其转为建筑钢笔双遍微弯笔触 + 手涂荧光黄叠色高光，单图可加 `data-sketch="off"` 关闭。
   - **跨生图工具去白底**：如果所用生图模型不支持原生透明 PNG，内置 `scripts/clean_transparent.js` 复用 Playwright Canvas 做外框连通去白底，完好保住火柴人脸部和衣服内部的白色。

## 确定性质量门禁

- **页数上限**：按内容密度自然拆页，硬门禁 `≤ 18` 页，不注水凑页。
- **6 重自动像素验收**（`render_cards.js`）：整页零溢出（`scrollH === 1600`）、正文距底部模块 `18–42px`、左右双栏底边齐平（`colDiff ≤ 14px`）、三线表零孤字/孤词、SVG 文本零越界裁切、所有图片与字库加载完整。
- **固定尺寸输出**：单卡与 `3:4` 深炭总览主图锁死 `1800×2400`（可选 `1:1` 方图 `1800×1800` 与 `390px` 手机实宽检查图），同步自动导出无白边多页 PDF。

## 安装方式

### 方式一：Manus
在 [Releases](../../releases) 下载最新 `textbook-cards.skill`（或将仓库中的 `textbook-cards/` 目录打包导入），在 Manus 的 **Skills** 中添加即可使用。

### 方式二：Claude Code / Codex / Cursor / OpenClaw（Agent Skills 标准）
```bash
# 通过 skills CLI 安装
npx skills add howoneai/textbook-cards

# 或手动克隆并复制 skill 目录到对应工具的 skills 路径
git clone https://github.com/howoneai/textbook-cards.git
cp -r textbook-cards/textbook-cards ~/.agents/skills/textbook-cards
```

## 运行环境依赖

渲染脚本依赖 **Node.js (≥ 18)** 与 **Playwright**（用于无头 Chromium 精准截图与 PDF 导出；`clean_transparent.js` 也直接复用同一套 Playwright，无需额外装 Python 图像库）：

```bash
npm install playwright
npx playwright install chromium
```

- **英文字体**：已内置基线修正版 `Charter`（4 字重）与 `DM Sans`，开箱即用。
- **中文字体**：macOS 自带 `Songti SC` 与 `PingFang SC` 可直接渲染；Linux 环境建议安装 Noto CJK 字体：
  ```bash
  sudo apt-get install -y fonts-noto-cjk
  ```

## 怎么用

安装后直接把长文、访谈逐字稿、报告或链接发给 Agent，例如：

- **默认印刷微教材风**：
  > 把这篇访谈做成一套 3:4 教材风卡片，输出 PNG、PDF 和深炭总览图。
- **个人火柴人眉批风**：
  > 用火柴人眉批教材风把这篇复盘做成图卡。
  
  Agent 会先检查你本地有没有现成火柴人目录；没有就提示你上传 1 张照片或卡通头像，定妆确认后自动出图。

手动运行脚本示例：
```bash
# 渲染单卡与多页 PDF（火柴人风格通过 --stickman-dir 或 JSON 内 stickmanDir 指定本地角色目录）
node textbook-cards/scripts/render_cards.js \
  --spec /tmp/cards_spec.json \
  --out /tmp/out_cards \
  --stickman-dir /path/to/my-stickman

# 渲染固定尺寸 3:4 & 1:1 深炭总览图
node textbook-cards/scripts/render_overview.js \
  --spec /tmp/overview_spec.json \
  --out /tmp/out_cards

# 如生图模型只出白底图，一键边缘去白底（保住人物内部白色）
node textbook-cards/scripts/clean_transparent.js /tmp/raw.png /path/to/my-stickman/stickman_yellow_slash.png
```

## 目录结构

```text
textbook-cards/
├── SKILL.md                         # Skill 入口、双风格路由、用户形象引导与工作流
├── references/
│   ├── design-tokens.md             # 固定画布、色板、字阶、Tufte 双栏与总览图参数
│   ├── content-craft.md             # 拆章工艺、荧光黄主线、SVG 选型与五类边注纪律
│   └── variant-stickman-margin.md   # 用户照片/头像转火柴人流程、手绘化与动态站位规范
├── scripts/
│   ├── render_cards.js              # 3:4 单卡渲染、6 重像素门禁与无白边多页 PDF 导出
│   ├── render_overview.js           # 3:4 / 1:1 深炭总览图渲染与防死黑洞门禁
│   ├── sketch_svg.js                # 零依赖确定性钢笔 + 荧光笔手绘化引擎
│   └── clean_transparent.js         # 零额外依赖边缘连通去白底与透明验收脚本
└── templates/
    └── fonts/                       # 基线修正版 Bitstream Charter (4 字重) + DM Sans
```

## 许可协议

代码与文档采用 [MIT License](LICENSE)。内置字体分别遵循其各自开源许可（Bitstream Charter License 与 SIL Open Font License 1.1），详见 `LICENSE`。
