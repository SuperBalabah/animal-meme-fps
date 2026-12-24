# 實作計畫：《動物×迷因大亂鬥》

依據 [Animal_Meme_Fps_Agent_Spec.md](docs/Animal_Meme_Fps_Agent_Spec.md) 規劃，採「**先求 100% 可跑可玩、再支援外部 GLB 美術無縫替換**」策略，零付費後端、零 WASM 物理依賴，目標靜態部署於 GitHub Pages。

## Milestone 0：專案初始化（已完成）
- 建立專案目錄 `animal-meme-fps/` 與預留資源目錄（`public/assets/models/`、`public/assets/sfx/`）
- 歸檔規格書至 `docs/Animal_Meme_Fps_Agent_Spec.md`
- 初始化 Git 版本控制（預設分支 `main`）與 `.gitignore`

## Milestone 1：基礎專案、雙端控制與屋頂白盒（已完成）
- [x] 初始化 Vite + TypeScript + Three.js，設定 `vite.config.ts` 的 `base: './'`
- [x] 建立 `.github/workflows/deploy.yml`（push 至 `main` 自動建置並部署 GitHub Pages）
- [x] 實作 `SceneManager`（RWD、桌面 DPR≤2／手機 DPR≤1.5、精簡雙光源）、`Physics`（純 TS 60Hz Capsule vs AABB＋斜坡／跳躍／擊退）、`ArenaBuilder`（48×48m 雙層屋頂、`InstancedMesh` 掩體、6 個安全重生點）
- [x] 實作 `PlayerController` 與 `TouchControlsUI`（桌面 Pointer Lock＋WASD、手機多指 `pointerId` 分流虛擬搖桿與視角滑動、防誤觸 CSS、橫屏友善提示）
- [x] **驗收**：`npm run build` 通過；Node 物理模擬通過爬坡、下坡（0 彈跳）、跳躍、牆壁碰撞與邊界重置斷言。

## Milestone 2：五位角色、五把黑色幽默武器與 AI 機器人（已完成）
- [x] 實作 `src/data/characters.ts`（`sheep` 咩咩羊、`capybara` 泡澡卡皮巴拉、`panda` 厭世熊貓、`rb_bangs` 喔啊啊欸欸、`leather_ceo` 日久見仁勳）與 `src/data/weapons.ts`（資料驅動武器參數）
- [x] 實作 `CharacterFactory`（高辨識度程式化 Q 版公仔＋第一人稱專屬雙手／袖口視角）
- [x] 實作 `WeaponFactory`（3 種彈道模板 `hitscan`/`projectile`/`aoe`、5 把武器模型／特效／換彈／擊退）
- [x] 實作 `AudioSynth`（Web Audio API 搞笑音效合成，預留外部音檔覆寫接口）
- [x] 實作 3 種異常狀態：`slow_staple`、`plunger_blind`（臉部馬桶吸盤 HUD 2 秒）、`coffee_jitter`（螢幕微抖＋加速）
- [x] 實作 `BotManager`（巡邏／瞄準／射擊 AI），支援單人實戰與房間補齊人數
- [x] **驗收**：`npm run build` 通過；5 位角色與 5 把武器擊殺播報資料模組驗證通過。

## Milestone 3：Trystero 多人即時連線與對戰循環
- 實作 `NetworkManager`（`trystero` WebRTC P2P、`?room=XXXXXX` 邀請連結、一鍵複製、公開 Relay 超時提示／備援策略）
- 頻道分工：`state`（20Hz＋80–100ms Entity Interpolation）、`shoot`、`hit`（Shooter-Side Hit Detection）、`match`（Host 維護計時、計分板與 AI 同步）
- 實作 Host 離線自動接管（剩餘 Peer ID 字典序最小者接手）
- 實作 `MatchManager`（3 分鐘倒數、陣亡 3 秒安全點重生、結算排行榜、「再來一局」）與 `LobbyUI` / `HudUI`
- **驗收**：雙開瀏覽器分頁（含無痕）透過 `?room=` 進房互射、扣血、吸盤遮罩、計分與結算皆正常。

## Milestone 4：GLB 熱插拔介面與效能壓測
- 實作 `AssetManager`（內建 `DRACOLoader` 與 `MeshoptDecoder`）：優先讀取 `public/assets/models/<id>.glb`，失敗靜默退回程式化模型
- 檢查 Draw Calls（目標 `< 80`）、三角形數（`< 50,000`）、DPR 上限與資源釋放（geometry/material dispose）

## Milestone 5：文件與部署收尾
- 完善 `README.md`：GitHub Pages 啟用步驟、本地開發指令、Blender / Hy3D / Mixamo `.glb` 熱插拔替換與壓縮規範
- 依使用者確認是否建立並推送 GitHub 遠端 repo，驗證部署結果
