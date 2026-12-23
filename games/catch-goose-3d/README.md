# 抓大鹅 3D（Catch the Goose 3D）

纯原生 HTML5 / ES Module + Three.js 打造的 3D 堆叠三消游戏，**无需构建、零外部 CDN 依赖**，开箱支持**手机竖屏 / 平板竖屏满屏 / 平板横屏双栏**自适应布局。

## 目录结构

```text
catch-goose-3d/
├── index.html                 # 页面骨架、HUD、暂存区、7 格消除槽与 4 大道具
├── style.css                  # 手机竖屏 / 平板竖屏 / 平板横屏双栏响应式样式
├── tuning.json                # 可调手感参数与难度预设
├── serve.mjs                  # 零依赖本地/局域网静态服务器（支持平板同 Wi-Fi 直连）
├── assets/
│   └── cover.png              # 720×1280 封面图
├── vendor/
│   ├── three.module.min.js    # 离线 Three.js ESM
│   └── LICENSE-three.txt
└── src/
    ├── config.js              # 15 种物品配置、8 大渐进关卡与可调参数
    ├── models.js              # 15 种 3D 立体萌物 + 红围巾大白鹅 + 庭院背景贴图
    ├── game.js                # 核心规则引擎（同款自动归拢、移出/凑齐/撤回/颠锅、救场、自测）
    ├── renderer.js            # Three.js 场景渲染、平板横竖屏正交相机与槽位投影
    ├── audio.js               # 双层 WebAudio（五声马林巴循环 BGM + 魔性鹅叫与音效）
    ├── sdk.js                 # 持久化存储与小游戏/平台生命周期适配
    └── main.js                # 输入控制（触屏/鼠标/键盘快捷键）与主循环
```

## 快速运行（本机 & 平板局域网试玩）

由于浏览器安全限制，ES Module 需要通过 HTTP 服务访问（不要直接双击 `index.html`）：

```bash
cd catch-goose-3d
node serve.mjs
```

启动后终端会打印本机地址与局域网 IP（如 `http://192.168.x.x:8080`），在同一 Wi-Fi 下的 iPad / Android 平板或手机浏览器里打开即可直接试玩。

## 一键部署到公网

整个 `catch-goose-3d` 目录是纯静态站点，可直接上传或关联仓库部署到：
- **GitHub Pages**（推送后在 Settings → Pages 选择根目录即可）
- **Cloudflare Pages / Vercel / Netlify**（Build command 留空，输出目录填 `.`）
- **OpenGame Studio 在线发布**：在 Game Studio 右侧发布面板（需确保 OpenDesign 账号登录正常且网络可直连/已配置代理）点击发布。
