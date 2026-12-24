# 《動物×迷因大亂鬥》（Animal Meme FPS）

免下載、跨電腦與手機、**點開邀請連結就能即時多人對戰**的 3D 第一人稱射擊派對遊戲。採「零後端 GitHub Pages ＋ Trystero WebRTC P2P ＋ 賽璐璐公仔／GLB 熱插拔」架構。

## 線上試玩
- **正式網址**：https://superbalabah.github.io/animal-meme-fps/
- **開房連線**：進入後點「**開新房**」→「**複製邀請連結**」（自動含 `?room=XXXXXX`），傳給朋友點開即加入同一房間！
  > 同一台電腦測試雙開時，請用「**無痕視窗**」開啟邀請連結，避免 `userId` 衝突。

---

## 核心特色（Milestone 1～5 全部完成）
- **夕陽祭典屋頂競技場（`ArenaBuilder` / `SceneManager`）**
  - 深藍到晚霞地平線 SkyDome、祭典飛船、柔光夕陽 bokeh 光塵、暖陽＋亮青輪廓背光、4 段賽璐璐著色（`MeshToonMaterial`）
  - 奶白＋薄荷／珊瑚二樓高台立面、街頭海報、條紋遮陽棚＋串燈、條紋遮陽傘圓桌、多層橘子樹、中央大鴨掌球場塗裝、屋頂水塔與 `ROOFTOP ARENA` 招牌
  - 雙通道渲染（獨立 `vmScene`＋`clearDepth()`），貼牆／貼木箱武器絕不穿模；成對程序化 PBR `roughnessMap`＋`bumpMap`
- **5 位特色角色（`CharacterFactory` / `characters.ts`）**
  - **咩咩羊**（蓬鬆捲毛＋螺旋羊角＋戰術領巾）、**泡澡卡皮巴拉**（死魚眼＋白藍溫泉腰巾＋頭頂毛巾與小柚子）、**厭世熊貓**（粉內耳＋黑肩背＋弧面薄荷腰包）、**喔啊啊欸欸**（酒紅舞台襯衫＋分層大斜劉海）、**日久見仁勳**（細框透明眼鏡＋拉鍊皮衣＋發光綠晶片領針）
  - 均具備腳底接地陰影圓盤、專屬第一人稱雙手／袖口，以及 Phase 2 專屬技能欄位預留
- **5 把黑色幽默武器＋搞笑音效（`WeaponFactory` / `AudioSynth`）**
  - **小黃鴨火箭筒**（`aoe`：砲口探頭黃鴨＋雙面飄搖羽毛片爆炸＋超高擊退）
  - **釘書機衝鋒槍**（`hitscan`：清脆喀噠聲＋減速 35%）
  - **大聲公散彈槍**（`hitscan` 8 pellets：雙層延遲音浪波紋＋微震屏＋超強擊退）
  - **馬桶吸盤狙擊槍**（`projectile`：啵聲＋對方臉上貼紅色吸盤遮罩 2 秒）
  - **過勞咖啡杯榴彈砲**（`aoe`：法線貼合牆面／斜坡／地板的 5 秒冒煙咖啡漬＋咖啡抖動加速 25%）
- **雙端操作（`PlayerController` / `TouchControlsUI`）**
  - 電腦：`Pointer Lock`、`WASD`／`Shift`／`Space`／左鍵／`R` 換彈／`1-5` 或滾輪切槍／`Tab` 戰績板／`Esc` 暫停
  - 手機：自動偵測觸控（可手動切換）、多指 `pointerId` 分流浮動搖桿＋按住開火同時微調準星（Aim-while-Firing）＋`1.25×` 寬鬆命中輔助與橫屏友善提示
- **Trystero WebRTC P2P 多人對戰（`NetworkManager` / `MatchManager` / `RemotePlayerManager`）**
  - `trystero@0.27.0` 免費公開 Relay、20Hz 狀態同步與 `85–100ms` 實體插值、Shooter-Side 命中判定、房主自動選舉與離線接管
  - 3 分鐘對戰倒數、即時 `Tab` 戰績板、陣亡 3 秒安全點重生、冠軍結算排行榜與「再來一局」
  - 可自由搭配 `0 / 3 / 4 / 5` 隻 AI 機器人（靶場或混戰湊人數）

---

## 本地開發與建置

```bash
npm install
npm run dev        # 啟動開發伺服器（host: true，支援區網手機實機測試）
npm run typecheck  # 僅執行 TypeScript 型別檢查
npm run build      # 型別檢查與正式打包至 dist/
npm run preview    # 本地預覽正式建置
```

## GitHub Pages 自動部署教學
1. 將程式碼推送至 `main` 分支。
2. 到 GitHub Repo 的 **Settings → Pages → Build and deployment → Source** 選擇 **GitHub Actions**。
3. `.github/workflows/deploy.yml` 會在每次 push `main` 後自動建置並部署（`vite.config.ts` 已設定 `base: './'` 相容子路徑）。

## 外部 `.glb` 美術熱插拔（Hy3D / Tripo / Meshy＋Blender＋Mixamo）
專案已內建 `AssetManager`（**本地 Draco 解碼器 `public/draco/`**、`MeshoptDecoder`、身高自動正規化 `1.7m`、右手骨點武器掛接、`rotationOffsetY` 朝向修正、以及 Mixamo `Idle / Run / Jump` 自動動畫切換）：
1. 參考 **[docs/GLB_Generation_Guide.md](docs/GLB_Generation_Guide.md)** 取得 5 位角色的現成 Prompt 與匯出規範。
2. 將檔案放入 `public/assets/models/`（`sheep.glb`、`capybara.glb`、`panda.glb`、`rb_bangs.glb`、`leather_ceo.glb`）。
3. 編輯 `public/assets/models/manifest.json`，把已放入的 ID 加入 `"available"` 陣列後 push 即可自動無縫升級：
   ```json
   { "available": ["sheep", "capybara"] }
   ```

## 專案目錄結構

```text
animal-meme-fps/
├── .github/workflows/deploy.yml   # GitHub Pages 自動部署
├── docs/
│   ├── Animal_Meme_Fps_Agent_Spec.md
│   └── GLB_Generation_Guide.md    # 5 角色生圖 / Blender / Mixamo 教學
├── public/
│   ├── assets/models/             # 放外部 .glb 與 manifest.json
│   ├── assets/sfx/                # 預留外部 .ogg 音效覆寫
│   └── draco/                     # 本地 Draco 解碼器（離線可用）
└── src/
    ├── data/                      # characters.ts / weapons.ts
    ├── engine/                    # SceneManager / StylizedMaterials / AssetManager / Physics / AudioSynth
    ├── game/                      # ArenaBuilder / CharacterFactory / WeaponFactory / PlayerController / BotManager / RemotePlayerManager / MatchManager
    ├── net/                       # NetworkManager (Trystero P2P)
    └── ui/                        # HudUI / TouchControlsUI
```

## 專案文件
- 規格書與企劃書：[docs/Animal_Meme_Fps_Agent_Spec.md](docs/Animal_Meme_Fps_Agent_Spec.md)
- 5 角色 GLB 生成指南：[docs/GLB_Generation_Guide.md](docs/GLB_Generation_Guide.md)
- 實作計畫：[implementation_plan.md](implementation_plan.md)
- 任務清單：[task.md](task.md)
