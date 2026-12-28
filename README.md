# 墨荷·惊鸿 —— 指尖手势水墨小游戏（Bolt / Netlify 部署版）

> 指尖拂过处，一池墨荷次第开。

用食指指尖驱动水墨蜻蜓，在宣纸荷塘里**悬停催花、捏合点水、避蜂护露**的体感小游戏。原创玩法，不复刻“手势贪吃鱼 / 贪吃蛇”。

- 作者：何瑞（奶蛙队 · 成都理工大学人工智能实训）
- 在线体验（Bolt 发布）：<https://r-lap-mohe-jinghong-56zk.bolt.host>
- 技术：原生 HTML / CSS / JavaScript（ES Modules）+ MediaPipe Hand Landmarker + Canvas 2D + Web Audio
- 纯静态站点：没有后端、没有数据库、没有构建依赖、运行时不访问外网
- 模型、WASM 与字体都在 `vendor/` 目录中，随仓库一起部署

## 一、为什么是这套结构

这个仓库是专门为 **Bolt.new 导入 → Netlify 部署** 准备的自包含版本：

- **当前状态**：本仓库已导入 Bolt 并发布到 <https://r-lap-mohe-jinghong-56zk.bolt.host>（Bolt 自带托管；Deploy 按钮若提供 Netlify 选项，本仓库同样支持）。
- **零依赖**：`package.json` 没有第三方包，不需要 `npm install`，不会出现 Bolt 里装包失败的问题。
- `npm run dev`：运行自带的 `server.mjs`（Node 原生 HTTP 服务，默认 `http://localhost:5173/`），Bolt 打开仓库后可以直接预览。
- `npm run build`：运行 `scripts/build.mjs`，把 `index.html`、`css/`、`js/`、`vendor/`、`request.txt` 原样复制到 `dist/`。
- `npm run preview`：本地预览 `dist/` 构建产物（默认 `http://localhost:4173/`）。
- `netlify.toml`：声明 `command = "npm run build"`、`publish = "dist"`，以及摄像头权限、缓存等响应头，Bolt 的 Deploy（Netlify）可直接识别。
- `npm test`：运行 19 项 Node 原生单元测试（规则核心与手势工具）。

> **注意**：Bolt 编辑器里的预览运行在受限 iframe / WebContainer 中，浏览器可能拒绝摄像头权限或不允许 `getUserMedia`。**验收和提交请使用 Deploy 之后生成的 HTTPS 公网地址**，不要在编辑器预览里判断摄像头是否正常。

## 二、在 Bolt 中导入并部署

### 第 1 步：把本目录推到一个新的 GitHub 仓库

在 GitHub 新建一个空仓库（建议 Public，名字例如 `mohe-jinghong`，不要勾选自动生成 README），然后在本目录执行：

```powershell
git remote add origin https://github.com/<你的 GitHub 用户名>/mohe-jinghong.git
git push -u origin main
```

> 本目录已经初始化好 Git 并完成首次提交；推送时 Windows 凭据管理器会弹出 GitHub 登录窗口，按提示登录即可。  
> 如果本目录没有 `.git`（例如解压重新开始），先执行：
>
> ```powershell
> git init -b main
> git add .
> git commit -m "feat: 墨荷·惊鸿 Bolt 部署版"
> git remote add origin https://github.com/<你的 GitHub 用户名>/mohe-jinghong.git
> git push -u origin main
> ```

### 第 2 步：在 Bolt 中导入

1. 打开 <https://bolt.new> 并登录（GitHub 账号登录最方便）。
2. 选择 **Import from GitHub**（或把 GitHub 仓库地址粘贴到 Bolt 对话框）。
3. 选择刚才的 `mohe-jinghong` 仓库。Bolt 会载入文件并自动执行 `npm run dev`，稍等片刻出现预览画面。
4. 如果 Bolt 询问运行命令，使用 `npm run dev`；如果提示端口，使用它自动识别的 `5173` 即可。

### 第 3 步：Deploy 得到公网 HTTPS 地址

1. 在 Bolt 右上角点击 **Deploy**，选择 **Netlify**。
2. 按提示授权 Netlify（没有账号可现场注册一个免费账号）。
3. 等待部署完成，Bolt / Netlify 会给出形如 `https://xxxx.netlify.app` 的公网地址。
4. 用**无痕窗口或手机流量**打开这个地址，确认：
   - 开始页“研墨”进度到 100%，【开始游戏】可用；
   - 点击后能弹出摄像头授权，允许后左侧出现自己的手部骨骼与食指准星；
   - 手掌入画约 0.35 秒后进入倒计时，能完成悬停催花、捏合点水、暂停、结算、再开一局。
5. 把 `https://xxxx.netlify.app` 填入提交页的“作品链接”。不要提交 `localhost`，也不要把 Bolt 编辑器里的临时预览地址当作最终链接。

### 如果 Bolt 的 Deploy 按钮不可用

本项目已带 `netlify.toml`，也可以直接把 GitHub 仓库连接到 Netlify：

- New site from Git → 选择仓库 → Build command: `npm run build` → Publish directory: `dist` → Deploy。
- 或者登录 Netlify Drop（<https://app.netlify.com/drop>），把**解压后的包含 `index.html` 的站点根目录**（或 `dist` 文件夹）拖进去，也能得到 `https://xxx.netlify.app`。

## 三、本地运行（可选）

```powershell
# 在仓库根目录：
npm run dev        # http://localhost:5173/
npm run build      # 生成 dist/
npm run preview    # http://localhost:4173/
npm test           # 19 项单元测试
```

不需要 `npm install`，因为没有任何依赖。要求 Node.js 18+；浏览器推荐最新版 Edge / Chrome。

> 必须通过 `http://localhost` 或 `https` 访问，不能直接双击 `index.html`（`file://` 下 ES Module 与模型 `fetch` 会被拦截）。

## 四、玩法与规则速览

- **引**：食指入画，水墨蜻蜓平滑跟随指尖；手往右，蜻蜓往右。
- **催**：蜻蜓在花苞附近悬停约 0.9 秒，花苞蓄势绽放；移开后蓄势回落，不扣分。
- **点**：拇指与食指轻捏约 70 毫秒触发“点水”，立即催开半径内全部花苞，冷却 6 秒。
- **避**：第 8 秒起出现墨蜂（生成前 1.1 秒墨晕预警）。被碰到扣 1 滴清露、连击清零、无敌 1.6 秒；3 滴清露归零提前结算。
- **计分**：每朵 `10 + 2 × min(连击数 − 1, 9)`，即 10～28 分；6 秒内续花保持连击。
- **时长**：60 秒；清露耗尽或暂停后主动“收卷结算”也会结束。
- **评级**：0～149「初染」、150～349「生花」、350～599「妙笔」、600+「惊鸿」。
- **最高分**：保存在浏览器 `localStorage`（键 `mhjh_best_v1`）。
- 鼠标 / 触屏只用来点按钮，不用于操控蜻蜓或点水；键盘 `空格` 可暂停 / 继续。

更完整的技术方案、调试接口与测试说明见随仓库附带的原版文档；规则与需求见 [`request.txt`](request.txt)。

## 五、常见问题

**1. 在 Bolt 预览里点开始没反应 / 提示摄像头失败？**  
Bolt 的预览在 iframe / WebContainer 中，摄像头授权常被浏览器策略拦截。请先 Deploy，到 `https://xxxx.netlify.app` 的独立页面里测试。部署页为 HTTPS，摄像头权限可正常弹出。

**2. 部署后打开是 404 或空白？**  
确认 Netlify 的 Publish directory 是 `dist`，Build command 是 `npm run build`；`netlify.toml` 已写好这两项，若被手动改过请还原。构建后 `dist/` 中应包含 `index.html`、`js/`、`css/`、`vendor/`。

**3. 部署后模型加载很慢或失败？**  
模型约 7.8 MB、WASM 约 14 MB、字体约 5.9 MB，首次打开需要下载约 27 MB；加载页会有百分比进度。若失败会出现“研墨未成”和【重新加载】。请确认 `vendor/` 完整提交到了仓库，不要被 `.gitignore` 忽略。

**4. 需要改代码吗？**  
可以直接在 Bolt 对话框里让它修改文案、配色、数值；改完记得重新 Deploy，并确认 `npm test` 仍然通过。核心规则在 `js/game-core.js`，页面流程在 `js/main.js`，渲染在 `js/renderer.js`。

**5. 手机能用吗？**  
可以，页面已做手机竖屏与横屏适配（已检查 390×844、844×390）。手机浏览器运行 MediaPipe 计算量较大，建议用较新的中高端机型；桌面端演示最稳。

## 六、目录结构

```text
.
├─ index.html            # 单页三段式：开始页 / 游戏页 / 结算页
├─ css/style.css         # 水墨风界面与响应式
├─ js/
│  ├─ main.js            # 页面状态机、摄像头、HUD、结算、调试接口
│  ├─ game-core.js       # 纯规则核心（可测试，无 DOM）
│  ├─ hand-utils.js      # 关键点、镜像映射、捏合判定 GestureGate
│  ├─ hand-tracker.js    # MediaPipe HandLandmarker 封装
│  ├─ renderer.js        # Canvas 宣纸荷塘与动态元素
│  └─ audio.js           # Web Audio 实时合成音效
├─ vendor/
│  ├─ fonts/             # 马善政毛笔楷书 + OFL 许可
│  ├─ models/hand_landmarker.task
│  └─ mediapipe/         # @mediapipe/tasks-vision 1.5.0 的 ESM 与 WASM
├─ tests/                # Node 原生测试（19 项）
├─ scripts/build.mjs     # 零依赖构建：复制到 dist/
├─ server.mjs            # 零依赖静态服务器（dev / preview）
├─ netlify.toml          # Netlify 构建、发布目录与响应头
├─ request.txt           # 需求文档
├─ package.json
└─ README.md
```

## 七、许可与说明

- 字体 Ma Shan Zheng：SIL Open Font License 1.1（见 `vendor/fonts/OFL-MaShanZheng.txt`）。
- MediaPipe Tasks Vision 与手部模型：Apache-2.0（见 `vendor/mediapipe/LICENSE`）。
- 其余画面、图标、音效均由 `js/renderer.js`、`js/audio.js` 与 CSS 程序化生成，为原创策划与实现。
- 摄像头画面只在本机浏览器内推理，不上传任何服务器。
