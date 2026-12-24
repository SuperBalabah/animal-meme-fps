# 5 位角色 `.glb` 外部 3D 模型生成與熱插拔指南

專案已內建 `AssetManager`（支援 **本地 Draco 解碼器 `public/draco/`**、`MeshoptDecoder`、身高正規化 `1.7m`、右手骨點武器掛接、`rotationOffsetY` 朝向修正、以及 Mixamo `Idle / Run / Jump` 自動動畫切換）。

只要照下面 3 步把檔案放進專案，網站就會自動從程式化備援公仔無縫切換成正式 3D 公仔。

---

## 步驟 1：用 Hy3D / Tripo / Meshy 生成 5 隻 T-Pose 靜態公仔

> 統一風格關鍵字建議全部沿用：`chibi vinyl designer toy, stylized anime cel-shaded proportions, 2.5 heads tall, chunky sneakers, T-pose arms slightly open, clean topology, soft matte PBR texture, no weapon, no base stand, white background`

| 檔案名稱（必一致） | 角色顯示名稱 | 建議生成 Prompt |
| --- | --- | --- |
| `sheep.glb` | 咩咩羊 | `cute grumpy sheep chibi vinyl designer toy character, fluffy cream wool fleece collar and puff hair, small curved beige spiral horns, olive green tactical bandana scarf around neck, dark cargo shorts, chunky sneakers, T-pose, stylized Brawl Stars / Fall Guys proportions, clean matte texture, no weapon, no stand` |
| `capybara.glb` | 泡澡卡皮巴拉 | `deadpan sleepy brown capybara chibi vinyl designer toy character, heavy half-lidded unbothered eyes, rounded loaf head, folded white onsen bath towel with blue stripe and tiny yellow yuzu citrus on top of head, cream robe sleeve cuffs, chunky sneakers, T-pose, stylized cartoon game character, clean matte texture, no weapon, no stand` |
| `panda.glb` | 厭世熊貓 | `tired overtime panda chibi vinyl designer toy character, fluffy black and white body, dark oval eye patches with sleepy eyes, mint teal crossbody tactical waist pouch and strap, dark sneakers, T-pose, cute grumpy anime mascot proportions, clean matte texture, no weapon, no stand` |
| `rb_bangs.glb` | 喔啊啊欸欸 | `retro R&B male singer chibi vinyl designer toy character, exaggerated glossy black diagonal sweeping bangs covering left eye, burgundy stage button-up shirt with crisp white collar and gold buttons, dark blue pants, chunky sneakers, expressive singing mouth, T-pose, stylized cartoon game character, no microphone, no stand` |
| `leather_ceo.glb` | 日久見仁勳 | `confident silver-haired tech executive chibi vinyl designer toy character, glossy black biker leather jacket with silver front and slanted pocket zippers, tiny glowing green chip lapel pin, sleek rectangular glasses, dark trousers, chunky sneakers, warm smirk, T-pose, stylized designer toy proportions, clean PBR leather sheen, no weapon, no stand` |

---

## 步驟 2：Blender 清理＋Mixamo 綁骨匯出規範

1. **Blender 檢查**：
   - 法線朝外（`Edit Mode → Shift+N`）
   - 身高約 `1.7m`，**軸心位於雙腳底正中央 `(0, 0, 0)`**
   - 正面朝 **`+Z`**（若匯出方向不同，可在 `src/data/characters.ts` 調整該角色的 `rotationOffsetY`，例如 `Math.PI`）
2. **Mixamo 自動綁骨與動作**：
   - 上傳 FBX / OBJ，下載 3 段 **In Place** 動作：
     - 待機：命名含 `Idle`（如 `Idle.fbx`）
     - 跑步：命名含 `Run`（如 `Run.fbx`）
     - 跳躍：命名含 `Jump`（如 `Jump.fbx`）
   - 在 Blender NLA Editor 合併到同一骨架，確保 Action 名稱分別包含 `Idle`、`Run`、`Jump`。
   - **武器掛點**：`AssetManager` 會自動尋找名稱含 `mixamorig:RightHand` / `RightHand` / `hand_r` / `r_hand` / `wrist_r` 的骨骼並把第三人稱武器掛上去；找不到則自動掛在右側備援錨點。
3. **glTF 壓縮匯出（建議單隻 `< 2 MB`、`tris < 20,000`）**：
   - 格式：`glTF Binary (.glb)`
   - 勾選 `Compression (Draco)`（本地解碼器已備妥於 `public/draco/`）或使用 `Meshopt`
   - 貼圖建議壓縮至 `1024×1024` JPEG/WebP

---

## 步驟 3：放入專案並啟用熱插拔

1. 把匯出檔案放進：`public/assets/models/`
   - 例：`public/assets/models/sheep.glb`、`public/assets/models/capybara.glb`
2. 編輯 `public/assets/models/manifest.json`，把已放好的 ID 加入 `"available"` 陣列：
   ```json
   {
     "available": ["sheep", "capybara", "panda", "rb_bangs", "leather_ceo"]
   }
   ```
3. Push 進 `main`，GitHub Pages 自動部署後即刻切換成你的正式 3D 公仔！
