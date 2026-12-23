# Open Game — 多游戏合集仓库

面向多款独立 H5 / 3D 网页游戏的可扩展仓库结构，支持持续添加 10、20 乃至 100+ 款游戏，彼此目录完全隔离，同时自带响应式游戏大厅首页。

## 仓库目录规范

```text
open-game/
├── index.html              # 根目录游戏大厅首页（自动读取 games.json，支持搜索与卡片展示）
├── games.json              # 全部游戏清单（每新增一款游戏在此追加一条配置）
├── serve.mjs               # 一键本地 / 局域网静态服务（方便平板/手机同 Wi-Fi 试玩）
└── games/
    └── catch-goose-3d/     # 《抓大鹅 3D：农家大盆挑战》（手机 + 平板横竖屏自适应）
```

## 当前已收录游戏

| 游戏 | 目录 | 说明 |
| --- | --- | --- |
| 抓大鹅 3D：农家大盆挑战 | `games/catch-goose-3d/` | 3D 立体大盆三消、15 种萌物、4 大道具、8 关、适配手机与平板横竖屏 |

## 如何新增下一款游戏

1. 在 `games/` 下新建独立子目录，例如 `games/<game-slug>/`（确保游戏内部全部使用相对路径 `./` 引用资源）。
2. 在根目录 `games.json` 数组中追加一条记录（`id`、`title`、`path`、`cover`、`tags` 等）。
3. 提交并 `git push origin main`，大厅首页与 GitHub Pages 会自动展示新游戏。

## 本地与公网运行

- **本地 / 局域网平板试玩**：
  ```bash
  node serve.mjs
  ```
- **GitHub Pages 公网访问**：
  在仓库 **Settings → Pages** 中将 Source 设为 `Deploy from a branch` → `main` / `/(root)`：
  - 游戏大厅首页：`https://zhangzsiga.github.io/open-game/`
  - 《抓大鹅 3D》直达：`https://zhangzsiga.github.io/open-game/games/catch-goose-3d/`
