# 《動物×迷因大亂鬥》（Animal Meme FPS）

網頁即時多人 3D 第一人稱射擊派對遊戲。採「先求可跑可玩、再支援 GLB 美術無縫替換」策略，零付費後端、零 WASM 物理依賴，自動透過 GitHub Actions 部署至 GitHub Pages。

## 本地開發指令

```bash
npm install
npm run dev       # 啟動開發伺服器（支援區網手機測試）
npm run build     # TypeScript 檢查與正式打包（dist/）
npm run preview   # 本地預覽正式建置
```

## Milestone 1 已完成內容
- Vite + TypeScript + Three.js（`vite.config.ts` 設為 `base: './'` 相容 GitHub Pages 子路徑）
- `.github/workflows/deploy.yml` 自動建置並部署 GitHub Pages
- `SceneManager`：晴空屋頂雙光源（`HemisphereLight`＋`DirectionalLight` 陰影）、桌面 DPR≤2／手機 DPR≤1.5、RWD resize 與資源釋放
- `Physics`：純 TS 60Hz 固定步長膠囊體 vs AABB＋雙向平滑斜坡、郊狼時間／跳躍緩衝、擊退與掉落重置
- `ArenaBuilder`：48×48m 陽光雙層屋頂競技場、`InstancedMesh` 合併掩體與遠景天際線、6 個安全重生點
- `PlayerController` ＋ `TouchControlsUI`：桌面 Pointer Lock（`WASD`/`Shift`/`Space`/`Esc`）與手機多指獨立 `pointerId` 觸控搖桿、支援按住開火同時微調準星（Aim-while-Firing）、防誤觸 CSS 與橫屏友善提示

## 專案文件
- 規格書與企劃書：[docs/Animal_Meme_Fps_Agent_Spec.md](docs/Animal_Meme_Fps_Agent_Spec.md)
- 實作計畫：[implementation_plan.md](implementation_plan.md)
- 任務清單：[task.md](task.md)
