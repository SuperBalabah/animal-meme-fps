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

## Milestone 2 已完成內容
- `src/data/characters.ts`：5 位角色（咩咩羊、泡澡卡皮巴拉、厭世熊貓、喔啊啊欸欸、日久見仁勳）＋ Phase 2 技能欄位預留
- `src/data/weapons.ts`：5 把資料驅動黑色幽默武器（小黃鴨火箭筒、釘書機衝鋒槍、大聲公散彈槍、馬桶吸盤狙擊槍、過勞咖啡杯榴彈砲）
- `CharacterFactory`：遠距高辨識 Q 版公仔、頭頂血條與角色專屬第一人稱雙手／袖口
- `WeaponFactory`：3 種彈道模板、小黃鴨羽毛爆炸、大聲公音浪、紅色吸盤彈、5 秒冒煙咖啡漬與手機 1.25× 命中輔助
- `AudioSynth`：純 Web Audio API 搞笑音效合成（零外部音檔依賴，預留外部覆寫接口）
- `BotManager` ＋ `HudUI`：可調 0/3/4/5 隻 AI 機器人、擊殺播報、命中準星閃爍、馬桶吸盤臉部遮罩 2 秒、咖啡手抖加速、釘書機減速與 3 秒安全點重生

## 線上試玩
- https://superbalabah.github.io/animal-meme-fps/

## 外部 GLB 美術熱插拔（Hy3D / Tripo / Meshy＋Blender＋Mixamo）
專案已內建 `AssetManager`（支援 `DRACOLoader`、`MeshoptDecoder` 與 `Idle / Run / Jump` 動畫自動切換）：
1. 用 **Hy3D 3.6／Tripo／Meshy** 生成角色靜態模型並匯出 `.glb`。
2. 在 **Blender** 確認法線朝外、正規化身高至 `1.7m`、軸心置於腳底正中央；需要動作可套 **Mixamo**（命名含 `Idle`、`Run`、`Jump`），開啟 **Draco 或 Meshopt 壓縮** 匯出。
3. 將檔案放進 `public/assets/models/`（命名對應角色 ID：`sheep.glb`、`capybara.glb`、`panda.glb`、`rb_bangs.glb`、`leather_ceo.glb`）。
4. 編輯 `public/assets/models/manifest.json`，把已放入的 ID 加進 `"available"` 陣列（避免缺檔時瀏覽器出現 404 錯誤），push 後網站即自動熱插拔升級！
   ```json
   { "available": ["sheep", "capybara"] }
   ```

## 專案文件
- 規格書與企劃書：[docs/Animal_Meme_Fps_Agent_Spec.md](docs/Animal_Meme_Fps_Agent_Spec.md)
- 實作計畫：[implementation_plan.md](implementation_plan.md)
- 任務清單：[task.md](task.md)
