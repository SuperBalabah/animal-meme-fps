# 網頁即時多人 3D FPS《動物×迷因大亂鬥》企劃書與 Agent 開發規格書

> **給執行本專案的 Coding Agent**：這是一份可直接照表施工的完整規格書。目標是打造一款**完全免費託管於 GitHub Pages、免下載、支援電腦與手機跨平台、點開邀請連結就能即時多人對戰**的 3D 第一人稱射擊（FPS）遊戲。請嚴格遵守「**先求 100% 可跑可玩、再支援外部 GLB 美術無縫替換**」的工程策略，避免任何會導致建置失敗、載入過慢或連線卡死的過度設計。

---

## 1. 產品定位與核心體驗

| 項目 | 規格定義 |
| :--- | :--- |
| **遊戲類型** | 網頁即時多人 3D 第一人稱射擊（FPS）派對大亂鬥 |
| **視覺風格** | 軟萌公仔／黏土啞光 PBR 材質 ＋ 微賽璐璐輪廓描邊，明亮高對比陽光屋頂場景 |
| **人數與節奏** | 2～6 人小房間亂鬥（支援補齊 AI 機器人與單人靶場）；單局 3 分鐘，陣亡 3 秒後於安全點重生 |
| **部署與成本** | 100% 靜態前端部署於 **GitHub Pages**（0 元）；無需自建後端伺服器 |
| **連線方式** | **Trystero（WebRTC P2P）**，開房自動產生 `?room=XXXX` 邀請連結，朋友點開即進房 |
| **裝置支援** | 電腦（鍵盤＋滑鼠 Pointer Lock）與手機（觸控雙手操作＋輔助瞄準）自動偵測切換 |

---

## 2. 為什麼這樣設計最容易成功？（關鍵架構決策）

許多網頁 3D 多人遊戲專案卡關在三個地方：**外部 3D 模型還沒做好導致程式跑不起來**、**重型物理引擎（WASM）在 GitHub Pages 打包報錯**、**手機畫面卡頓且無法瞄準**。請 Agent 務必採用以下四項防呆架構：

1. **程式化公仔模型優先 ＋ GLB 熱插拔升級（Zero-Deadlock Asset Pipeline）**
   - **Phase 1 不依賴任何外部 `.glb` 檔案**：先用 Three.js 基礎幾何體＋啞光材質＋微描邊，以程式組合出 5 位高辨識度的 Q 版角色、5 把黑色幽默武器與第一人稱手部視角模型（Viewmodel）。這保證專案從第一天就能秒開、可測、有畫面。
   - **預留 `AssetManager` 熱插拔接口**：載入角色或武器時，優先嘗試從 `public/assets/models/<id>.glb` 讀取（內建 `DRACOLoader` 與 `MeshoptDecoder`）；若檔案不存在或載入失敗，自動無縫退回程式化模型，絕不報錯或白屏。
2. **純 TypeScript 輕量膠囊體／AABB 物理（零 WASM 依賴）**
   - 屋頂競技場由規則量體（地板、跳台、木箱、冷氣室外機、水泥護欄）構成，使用自寫的 **Player Capsule vs. Static AABB 碰撞與斜坡／跳躍處理**（約 150～200 行純 TS），以 60Hz 固定時間步長運行。
   - 避開 Ammo.js / Rapier WASM 在 Vite 打包與行動端記憶體上的坑，確保首屏載入壓在 **2 秒內**。
3. **Web Audio API 程式合成搞笑音效（零外部音檔依賴）**
   - 先用 Web Audio API 合成各種荒謬音效（小黃鴨尖叫、釘書機清脆喀噠聲、大聲公破音、吸盤「啵」聲、咖啡潑濺、咩咩叫），避免音檔 404 與載入延遲；同樣保留可替換 `.ogg/.mp3` 的接口。
4. **休閒向 P2P 連線判定（手感優先）**
   - 採 **Shooter-Side Hit Detection（射擊方命中判定）＋ 房主狀態協調**：射擊方在本地判定命中後廣播 `hit` 事件，避免高延遲下「明明打中卻沒傷害」的挫敗感；房主（Host）負責維護倒數計時、計分板、重生點分配與 AI 機器人同步。

---

## 3. 首發角色規格（共 5 位）

> **公開 Repo 法務提醒**：本專案已依使用者確認採公開 GitHub repo 部署 GitHub Pages，兩位致敬角色顯示名稱採「**喔啊啊欸欸**」、「**日久見仁勳**」，程式碼內部 ID 亦使用中性代稱（`rb_bangs`、`leather_ceo`），降低肖像與姓名權爭議。

所有角色統一採雙足擬人比例（身高約 `1.7` 單位，碰撞膠囊半徑 `0.4`），並具備專屬的**第一人稱雙手／袖口模型**（玩家開槍時低頭或持槍看得到自己角色的手）：

| 角色 ID | 顯示名稱 | 外觀辨識特徵（程式化與未來 Blender 模型通用） | 第一人稱手部特徵 | Phase 2 預留專屬技能（先留欄位與冷卻 UI） |
| :--- | :--- | :--- | :--- | :--- |
| `sheep` | **咩咩羊** | 圓滾滾白色蓬鬆捲毛、橄欖綠戰術領巾、微怒眉眼、小羊角 | 毛茸茸白捲毛羊爪 | **羊毛緩衝盾**：短暫反彈一發子彈＋爆出超響咩叫 |
| `capybara` | **泡澡卡皮巴拉** | 圓潤咖啡色身體、極致厭世死魚眼、**頭頂折疊好的白色泡澡頭巾** | 咖啡色圓胖小短手 | **溫泉領域**：腳下冒蒸氣，3 秒內免疫擊退與減速 |
| `panda` | **厭世熊貓** | 黑白圓潤體型、招牌黑眼圈與圓耳、配小戰術腰包 | 黑白毛茸茸熊掌 | **竹筍重擊**：近距離拍飛對手並造成短暫僵直 |
| `rb_bangs` | **喔啊啊欸欸**（陶喆致敬） | **極具存在感的誇張大斜劉海（蓋住單眼）**、微憂鬱眉眼、復古舞台襯衫 | 復古襯衫袖口＋手拿麥克風感握姿 | **轉音震波**：高音轉音干擾周圍敵人準星晃動＋微擊退 |
| `leather_ceo` | **日久見仁勳**（黃仁勳致敬） | **招牌黑色拉鍊皮衣**、銀灰短髮、細框眼鏡、自信微笑 | 黑色皮衣拉鍊袖口 | **發表會光束**：開啟短暫高射速與微幅增傷 Buff |

---

## 4. 黑色幽默武器系統（資料驅動設計）

所有武器統一由 `src/data/weapons.ts` 的設定陣列驅動，底層只實作 3 種彈道模板：`hitscan`（即時射線）、`projectile`（拋物線／飛行投射物）、`aoe`（落地範圍效果），方便未來隨時加新梗武器。

### 武器資料結構（TypeScript Interface）

```ts
export type FireMode = 'hitscan' | 'projectile' | 'aoe';
export type StatusEffectType = 'none' | 'slow_staple' | 'plunger_blind' | 'coffee_jitter';

export interface WeaponConfig {
  id: string;
  name: string;
  fireMode: FireMode;
  damage: number;
  fireRateMs: number;      // 射擊間隔（毫秒）
  magSize: number;         // 彈匣容量
  reloadMs: number;        // 換彈時間（毫秒）
  projectileSpeed?: number;
  pellets?: number;        // 散彈顆數
  spreadRad: number;       // 散佈弧度
  knockback: number;       // 命中擊退力道
  selfRecoilKick: number;  // 自身鏡頭後座力（或自身反推力）
  aoeRadius?: number;
  statusEffect: StatusEffectType;
  statusDurationMs?: number;
  sfxType: string;
  killFeedVerb: string;    // 擊殺播報搞笑動詞
}
```

### 首發 5 把武器清單

| 武器 ID | 名稱 | 彈道模板 | 核心特色與黑色幽默效果 | 擊殺播報示例 |
| :--- | :--- | :--- | :--- | :--- |
| `duck_bazooka` | **小黃鴨火箭筒** | `aoe` | 發射會尖叫的黃色橡膠鴨，落地爆炸噴出羽毛與小鴨，超高擊退把人炸飛 | `A 用尖叫小黃鴨把 B 炸上天了` |
| `stapler_smg` | **釘書機衝鋒槍** | `hitscan` | 射速極快、單發傷害低但音效極脆；連續命中觸發 `slow_staple`（移動減速 35%，持續 0.6 秒） | `A 把 B 釘成了一疊待審文件` |
| `megaphone_shotgun` | **大聲公散彈槍** | `hitscan`（8 pellets） | 近距離發出震耳音浪波紋，擊退力道極強，專把人轟下屋頂高台 | `A 用大聲公把 B 吼到懷疑人生` |
| `plunger_sniper` | **馬桶吸盤狙擊槍** | `projectile`（高速） | 單發高傷；命中時發出「啵」聲並觸發 `plunger_blind`，在對方第一人稱螢幕正中央貼上**半透明紅色馬桶吸盤 HUD 遮擋視線 2 秒** | `A 精準疏通了 B 的天靈蓋` |
| `coffee_launcher` | **過勞咖啡杯榴彈砲** | `aoe` | 拋物線丟出滾燙黑咖啡杯，落地形成冒煙咖啡漬（存在 5 秒）；踩到或被濺到觸發 `coffee_jitter`（螢幕微抖＋移速 +25%，持續 3 秒） | `A 強迫 B 加班喝完最後一杯美式` |

---

## 5. 地圖設計：陽光雙層屋頂競技場（Rooftop Arena）

為了同時兼顧**效能、FPS 走位樂趣與大聲公擊退的地形爽感**，Phase 1 先做一張緊湊的封閉／半開放雙層屋頂地圖（約 `48m x 48m`）：

- **佈局結構**：中央為交火廣場（放有木箱、水泥護欄、交通錐作為半身掩體），四周有 2 座可走木板斜坡上去的**二樓屋頂高台**、1 條側翼繞後小巷，以及固定 6 個互不重疊的重生點（重生時自動挑選離敵人最遠的點）。
- **效能優化強制規範**：
  - 所有重複物件（木箱、交通錐、冷氣室外機、護欄）一律使用 `THREE.InstancedMesh` 合併 Draw Call。
  - 光源精簡為：`HemisphereLight`（柔和天光地面光）＋ 1 盞 `DirectionalLight`（開啟低解析度陰影 `1024x1024`，手機端可降為 `512x512`）。
  - 總面數嚴格控制在 **50,000 面以內**（未來導入 GLB 場景亦須壓在 5～10 萬面內）。
  - 畫素比上限：桌面端 `Math.min(window.devicePixelRatio, 2)`，手機端強制 `Math.min(window.devicePixelRatio, 1.5)`，防止高解析度手機發燙掉幀。

---

## 6. 電腦與手機雙端 FPS 操作適配規格

這是跨裝置能否真正「好玩」的核心，請 Agent 嚴格實作：

### 電腦端（Desktop）
- 點擊畫面進入 `Pointer Lock`；`Esc` 解除鎖定並打開暫停／設定選單（可調滑鼠靈敏度、音量、切換角色）。
- `W A S D` 移動、`Space` 跳躍、`Shift` 短衝刺、`滑鼠左鍵` 開火、`R` 換彈、`1~5` 或滑鼠滾輪切槍、`Tab` 查看即時戰績板。

### 手機端（Mobile / Touch）
- **自動偵測**：透過 `window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window` 自動切換觸控 HUD，同時允許在設定中手動覆寫。
- **防誤觸 CSS 鎖定**：`html, body, canvas` 必須設定 `touch-action: none; user-select: none; -webkit-user-select: none; overscroll-behavior: none;`，`<meta name="viewport">` 鎖定 `maximum-scale=1.0, user-scalable=no, viewport-fit=cover`。
- **橫屏友善提示**：直拿時在上方顯示可關閉的輕量提示「建議橫拿以獲得最佳射擊體驗」＋一鍵全螢幕按鈕（支援 Fullscreen API 的裝置），但不鎖死遊戲。
- **多指獨立追蹤（依 `pointerId` 分流）**：
  - **左半螢幕（0%～45%）**：浮動虛擬搖桿（手指落點即圓心），控制前後左右移動；推到底自動觸發微幅衝刺感。
  - **右半螢幕（45%～100%）**：單指滑動旋轉視角（Yaw / Pitch）。
  - **右下角開火鈕（關鍵手感）**：支援**按住開火同時滑動手指微調準星**（Aim-while-Firing），避免手指按著開火時鎖死視角。
  - **輔助按鈕**：開火鈕周圍配置跳躍、換彈、切槍輪換鈕（大拇指熱區尺寸至少 `56px x 56px`）。
- **手機公平性補償（Mobile Aim Assist）**：
  - 觸控模式下，當準星進入敵人身體周圍小範圍時，提供輕微的準星吸附減速，並將射線判定的卡通命中箱寬度放寬約 **1.25 倍**，讓手機玩家能跟電腦滑鼠一戰。

---

## 7. 多人連線架構（Trystero WebRTC P2P）

### 技術選型
- 使用 **`trystero`**（`npm install trystero`），預設採用免設定的公開 Relay／Signaling（如 `trystero/mqtt` 或預設策略；建議封裝一層 `NetworkTransport`，若某組公開 Relay 連線超時 5 秒，可自動提示或切換備用房間策略）。
- 房號與邀請連結：開房產生 6 碼大寫英數房號，網址自動更新為 `?room=ABCDEF`；提供一鍵「**複製邀請連結**」按鈕。朋友點開連結即自動帶入房號並進入選角畫面。

### 同步協定與頻寬控制
為避免手機網路卡頓，將訊息拆為「高頻狀態」與「可靠事件」：

| 通道（`makeAction`） | 傳送頻率 | 內容（精簡鍵名減少封包大小） | 處理方式 |
| :--- | :--- | :--- | :--- |
| `state` | 20Hz（每 50ms） | `{ p: [x,y,z], r: [yaw,pitch], w: weaponIdx, a: animCode, hp }` | 接收端使用 **Entity Interpolation（約 80～100ms 緩衝插值）**平滑移動與旋轉，絕不直接瞬移座標 |
| `shoot` | 按事件即時發送 | `{ w: weaponIdx, o: [x,y,z], d: [dx,dy,dz] }` | 供遠端播放槍口火光、彈道線、投射物視覺與 3D 空間音效 |
| `hit` | 命中時發送 | `{ targetId, dmg, kb: [vx,vy,vz], fx: statusEffect, w: weaponIdx }` | 目標收到後扣血、套用擊退與負面狀態；若血量歸零則廣播 `kill` 並進入 3 秒重生倒數 |
| `match` | 狀態變更／每秒 1 次（僅 Host） | `{ phase, timeLeft, scores, bots }` | 由房主廣播剩餘時間、計分板與 AI 機器人位置；若房主離線，由剩餘 Peer ID 字典序最小者自動接管 Host |

---

## 8. 建議專案目錄結構

```text
animal-meme-fps/
├── .github/workflows/deploy.yml   # 自動建置並部署至 GitHub Pages
├── public/
│   └── assets/
│       ├── models/                # 未來放 Blender 壓縮後的 .glb（目前可為空）
│       └── sfx/                   # 未來放客製 .ogg/.mp3（目前可為空）
├── src/
│   ├── main.ts                    # 入口與遊戲狀態機（Lobby / Playing / Result）
│   ├── data/
│   │   ├── characters.ts          # 5 位角色設定（外觀參數、手部顏色、技能預留）
│   │   └── weapons.ts             # 5 把黑色幽默武器 JSON 設定
│   ├── engine/
│   │   ├── SceneManager.ts        # Three.js 場景、燈光、RWD resize、效能控管
│   │   ├── AssetManager.ts        # GLB 熱插拔載入器（Draco/Meshopt）＋程式化備援
│   │   ├── Physics.ts             # 輕量 Capsule vs AABB 碰撞、重力、跳躍、擊退
│   │   └── AudioSynth.ts          # Web Audio API 搞笑音效合成器
│   ├── game/
│   │   ├── ArenaBuilder.ts        # 屋頂競技場建置（含 InstancedMesh 與重生點）
│   │   ├── CharacterFactory.ts    # 5 位公仔角色＋第一人稱手部程式化模型工廠
│   │   ├── WeaponFactory.ts       # 5 把黑色幽默武器模型＋射擊／特效處理
│   │   ├── PlayerController.ts    # 電腦＋手機統一輸入層（含 Aim Assist）
│   │   ├── BotManager.ts          # 簡易巡邏／瞄準／射擊 AI（供單人測試與湊人數）
│   │   └── MatchManager.ts        # 3 分鐘對戰循環、計分板、擊殺播報、重生管理
│   ├── net/
│   │   └── NetworkManager.ts      # Trystero P2P 封裝、20Hz 同步、插值、Host 接管
│   └── ui/
│       ├── LobbyUI.ts             # 角色選擇、房號建立/加入、複製連結、機器人數量
│       ├── HudUI.ts               # 準星、血條、彈藥、擊殺播報、馬桶吸盤遮罩、咖啡抖動
│       └── TouchControlsUI.ts     # 手機虛擬搖桿＋可拖曳瞄準開火鈕
├── index.html
├── vite.config.ts                 # 必須設定 base: './' 以相容 GitHub Pages 子路徑
├── package.json
└── README.md                      # 含本地啟動、GitHub Pages 部署、GLB 美術替換教學
```

---

## 9. Agent 分階段施工指南與驗收標準（Milestones）

請 Agent **依序完成以下 5 個 Milestone**，每個階段確認可編譯、無 console 報錯後再往下一階段推進：

### Milestone 1：基礎專案、雙端控制與屋頂白盒
- 初始化 Vite + TypeScript + Three.js 專案，設定 `vite.config.ts` 的 `base: './'`，並建立 `.github/workflows/deploy.yml`（push 到 `main` 自動部署到 GitHub Pages）。
- 實作 `ArenaBuilder`（含 InstancedMesh 掩體與 6 個重生點）與 `Physics`（膠囊碰撞、跳躍、斜坡移動不卡牆）。
- 實作 `PlayerController` 與 `TouchControlsUI`：電腦滑鼠＋鍵盤與手機雙指觸控皆可流暢移動、轉視角、跳躍。
- **驗收**：`npm run build` 成功；在桌面與瀏覽器行動裝置模擬器中皆可順暢走動且不穿牆。

### Milestone 2：五位角色、五把黑色幽默武器與 AI 機器人
- 完成 `CharacterFactory` 與 `WeaponFactory`：5 位角色在遠處即可一眼認出特徵（羊角捲毛、水豚頭頂白毛巾、熊貓黑眼圈、大斜劉海、黑皮衣銀髮眼鏡），並依所選角色切換第一人稱手部與持槍模型。
- 實作 5 把武器完整射擊、換彈、彈道視覺、Web Audio 搞笑音效，以及 3 個專屬異常狀態（釘書機減速、馬桶吸盤臉部 HUD 遮罩 2 秒、咖啡手抖＋加速）。
- 加入 `BotManager`，讓單人模式即可與 3～5 隻 AI 機器人實戰對射。
- **驗收**：單人開局可切換 5 把槍擊殺 AI，擊殺播報、音效與所有狀態特效皆正常運作。

### Milestone 3：Trystero 多人即時連線與對戰循環
- 完成 `NetworkManager`：開房產生 `?room=` 連結、一鍵複製、進房自動同步角色外觀與名稱。
- 實作 20Hz 位置／視角廣播與遠端角色插值平滑移動、射擊視覺同步、命中扣血與擊退同步。
- 完成 3 分鐘對戰倒數、陣亡 3 秒重生、結算排行榜與「再來一局」按鈕，並實作 Host 離線自動接管。
- **驗收**：同一台電腦開兩個瀏覽器分頁（其中一個用無痕視窗避免 `userId` 衝突），透過 `?room=` 連結進入同一房間，雙方能順暢互射、扣血、觸發吸盤遮罩與計分結算。

### Milestone 4：GLB 熱插拔介面與效能壓測
- 完成 `AssetManager`（支援 `DRACOLoader` 與 `MeshoptDecoder`），當 `public/assets/models/<id>.glb` 存在時自動載入並綁定位置／朝向，不存在時靜默使用程式化模型。
- 檢查 Draw Calls（目標 `< 80`）、行動端 `devicePixelRatio` 上限、以及離開房間或切換場景時的幾何體／材質釋放（避免記憶體洩漏）。

### Milestone 5：文件與一鍵部署收尾
- 撰寫清楚的 `README.md`，包含：
  1. 如何開啟 GitHub Pages（Settings → Pages → Source 選 GitHub Actions）。
  2. 本地開發指令（`npm install` / `npm run dev`）。
  3. 未來如何把 Blender／AI 3D（Hy3D、Tripo、Meshy）＋ Mixamo 匯出的 `.glb` 模型直接丟進 `public/assets/models/` 完成美術升級（含建議面數、Draco 壓縮與軸心點歸零規範）。

---

## 10. 給 Agent 的明確避坑紅線（DO NOTs）

1. **不要**引入任何需要付費 API key、帳號註冊或獨立後端伺服器的服務。
2. **不要**把外部圖片／模型／音效寫成硬性依賴（缺檔絕不可讓遊戲當機）。
3. **不要**在 Phase 1 引入重型 WASM 物理庫導致 Vite 打包路徑失效或手機載入過久。
4. **不要**使用絕對路徑 `/assets/...` 載入資源（GitHub Pages 子路徑會 404，請一律使用相對路徑或 `import.meta.env.BASE_URL`）。
5. **不要**忽略手機瀏覽器的雙指縮放、下拉重整與長按選字，務必在 CSS 與 Pointer Events 層完整攔截。

---

## 11. 後續美術升級清單（供使用者之後手動精修用）

等 Agent 把上述可玩版本部署上 GitHub Pages、你跟朋友試打確認好玩後，只需照以下流程把程式化公仔換成電影感 3D 模型：

1. 用免費額度的 **混元生3D（Hy3D 3.6）／Tripo／Meshy** 生成 5 位角色與 5 把武器的靜態模型（設定為「啞光黏土公仔＋微風格化」）。
2. 進 **Blender** 清理破面、確認法線朝外、將角色身高正規化至 `1.7m`、軸心點置於腳底正中央，並烘焙基礎光影。
3. 將角色上傳免費的 **Adobe Mixamo** 自動綁骨，下載 `Idle`、`Run`、`Jump`、`Rifle Aim` 動畫並於 Blender 合併進同一個 `.glb`。
4. 匯出時開啟 **Draco / Meshopt 壓縮**、貼圖轉 **WebP**，依命名規則（如 `sheep.glb`、`capybara.glb`）放進 `public/assets/models/` 並 push，網站就會自動升級成正式 3D 美術版。
