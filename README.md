# QuizLens

开源、离线运行的文字题库刷题工具。将 Word（`.doc` / `.docx`）、PDF（`.pdf`）、纯文本（`.txt` / `.md`）或直接粘贴的题目转为可点击的选择题与判断题，做完后集中查看自己的作答并与参考答案逐题对照。

## 功能概览

- **多格式本地导入**：原生在浏览器端解析旧版 Word（`.doc`，含 OLE2 二进制 Word 97–2003、RTF 与 HTML/XML 变体）、新版 Word（`.docx`）、PDF（`.pdf`，内置离线 Mozilla `pdf.js` 及中文 CMap）、`.txt`、`.md` 与导出的 `.json` 题库，或直接复制题目粘贴导入。数据不上传任何服务器。
- **选择题与判断题识别**：
  - 自动区分单选题、多选题与判断题。
  - 支持题干括号内答案（如 `（ C ）`、`(√)`）、独立「答案 / 解析」行、文末统一「参考答案」块（如 `1.A 2.C 3.对 4.错`）以及无答案纯题目。
  - 导入前提供识别预览，可逐题调整题型或移除误识别项。
- **两种作答布局**：
  - **整卷模式**：按试卷顺序垂直滚动浏览并点选。
  - **逐题模式**：单题专注作答，支持键盘快捷键（`A–H` / `1–8` 选选项，`T / F` 或 `1 / 2` 做判断，`← / →` 切题，`F` 标记不确定题目）。
  - 内置悬浮答题卡，可按题号快速定位与查看未答/已标记状态。
- **结果汇总与答案对照**：
  - 提供紧凑的「我的答题汇总」矩阵，便于直接对照纸质或 PDF 答案。
  - 题库含答案时自动判分；题库不含答案时支持逐题手动标记对/错，或随时粘贴标准答案一键批量核对。
  - 支持一键复制答题记录、导出 Markdown 对照文档、仅重练错题与标记题。
- **水墨护眼界面与液态玻璃控件**：
  - 浅色模式采用熟宣纸底色与松烟浓墨高对比排版，深色模式采用端砚夜墨底色与月白文字，长时间刷题不易眼疲劳；单一松烟青强调色配合竹青/朱砂/赭石语义核对色。
  - 遵循 Apple Liquid Glass 的内容层 / 功能层分离原则：正文题面保持平实清晰的 1px 细线排版，顶部导航栏、底部悬浮控制条与答题卡采用水墨琉璃液态玻璃材质，在 Chromium 内核浏览器下通过 SVG `<feDisplacementMap>` 实现真实的边缘光学折射与随指针微动的镜面高光，同时提供 `prefers-reduced-transparency`、`prefers-reduced-motion` 与 `@supports` 降级回退。

## 本地运行

项目为纯标准 ES Modules，无构建步骤、无第三方运行时依赖。由于浏览器安全策略限制直接双击 `file://` 加载 ES 模块，请用任意静态文件服务器启动：

```bash
# Python 3
python -m http.server 8080

# 或 Node.js
npx serve .
```

打开浏览器访问 `http://localhost:8080` 即可使用。

## 手机端与离线应用（PWA）

- 支持在 iOS Safari 与 Android Chrome / Edge 中直接访问 GitHub Pages 在线地址使用，无需安装。
- 已内置 `manifest.webmanifest`、桌面图标与离线缓存 Service Worker：在手机浏览器菜单中选择「添加到主屏幕」，即可全屏运行并支持断网继续刷题。
- 手机竖屏已适配安全区避让、防输入框自动缩放、触控 48px 选项与逐题模式左右滑动切题。

## 支持的题目文本格式示例

```text
一、单项选择题

1. HTTP 协议中，表示“资源未找到”的状态码是（  ）。
A. 200
B. 301
C. 404
D. 500
答案：C
解析：404 Not Found 表示服务器无法找到请求的资源。

二、多项选择题

2. 下列属于常见开源协议的有（  ）。
A. MIT
B. Apache-2.0
C. GPL-3.0
D. PNG
答案：ABC

三、判断题

3. Word 的 .docx 格式本质上是一个包含 XML 文件的 ZIP 压缩包。（  ）
答案：正确
```

也支持以下常见写法：
- 无答案纯题目（做完后在结果页对照自己的答案，或临时粘贴参考答案批改）。
- 答案直接写在题干括号内，如 `1. 栈遵循先进先出原则。（ × ）`，解析后会自动隐藏题干中的答案，仅在核对阶段显示。
- 答案统一附在文档末尾：
  ```text
  参考答案
  1.C 2.ABC 3.正确
  ```

## 目录结构

```text
quizlens/
├── index.html                  # 入口页面
├── styles/
│   ├── tokens.css              # 中性色与 Liquid Glass 材质变量及无障碍回退
│   └── app.css                 # 细线排版与三视图样式
├── src/
│   ├── main.js                 # 主控制器、路由与快捷键
│   ├── parser/
│   │   ├── docReader.js        # 纯 JS 旧版 Word (.doc) OLE2 / RTF / HTML 解析器
│   │   ├── docxReader.js       # 纯 JS ZIP + OOXML (.docx) 解析器与导入路由
│   │   ├── pdfReader.js        # 基于离线 pdf.js 的按行坐标 PDF 文本提取器
│   │   └── questionParser.js   # 选择题/判断题、行内答案与文末答案表解析
│   ├── state/
│   │   ├── store.js            # 本地 localStorage 状态管理与核对统计
│   │   └── sampleBank.js       # 内置示例题库
│   └── ui/
│       ├── refraction.js       # Liquid Glass SVG 边缘折射与镜面高光
│       ├── icons.js            # 极简 1.5px 线性 SVG 图标
│       ├── importView.js       # 导入、预览与本地题库管理视图
│       ├── quizView.js         # 整卷/逐题作答视图与悬浮答题卡
│       └── reviewView.js       # 答题汇总、逐题对照与错题导出视图
├── vendor/pdfjs/               # 离线 Mozilla pdf.js (Apache-2.0) 及中文 CMap
└── .github/workflows/pages.yml # GitHub Pages 自动部署工作流
```

## 致谢与许可

- Liquid Glass 边缘折射算法与材质分层规范参考并改编自 [xenitV1/liquid-glass-skill](https://github.com/xenitV1/liquid-glass-skill)（MIT License）。
- 离线 PDF 解析引擎采用 [Mozilla pdf.js](https://github.com/mozilla/pdf.js)（Apache-2.0 License）。
- 本项目基于 [MIT License](./LICENSE) 开源。
