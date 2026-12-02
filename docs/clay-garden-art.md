# 動態花園 · 日間黏土場景

2026-12-01 將拔蘿蔔、莓果大豐收及摘蘋果換成同一套 2.5D 黏土繪本美術。以阿兔回家的 `forest.webp` 和 `cover.webp` 為參考，沿用柔和的遠景層次、圓葉、木紋和霧面質感。三個日間場景分別以青綠菜園、蜂蜜色林間空地和暖杏色果園呈現。圖片沒有文字或介面元素。

## 來源和重建

- 使用 Codex 內建的 OpenAI ImageGen。此介面無可選模型欄位，回傳也沒有可核對的模型或快照版本。官方 Images API 列出 `gpt-image-2.6-sunburst` 和 `gpt-image-2.6-flare`，本次環境沒有可使用的 Images API 憑證。
- [原始 PNG 與生圖記錄](../model/assets/illustrated/clay_garden/source/) 包含八張採用的原圖。[`generation.json`](../model/assets/illustrated/clay_garden/source/generation.json) 逐張記錄原提示詞、參考圖、透明背景請求和產出識別碼。內建介面沒有暴露 seed 或品質數值。
- `python3 model/scripts/prepare_clay_garden.py` 使用 Pillow 9.4 或以上，重建按原遊戲座標裁切的 WebP 及 SHA-256 清單。背景和大尺寸樹圖以品質 90 編碼，細小透明物件和前景使用無損 WebP。透明圖保留 alpha，裁切時收掉半透明雜點。常規建置和同步直接使用已提交的 WebP。
- `npm run sync:assets` 驗證清單及內容雜湊後，將 `model/assets/illustrated/clay_garden/runtime/` 同步到 `public/assets/clay_garden/`。傳統 Carrot 和 Berry PNG 仍在各自的來源與同步目錄。舊 Blender 建置輸出仍只更新原資產群組。

## 素材清單

| 遊戲 | WebP | 像素與用途 |
| --- | --- | --- |
| 拔蘿蔔 | `carrot/background_far`、`background_mid` | 各 1920×1080。遠丘、天空與帶 alpha 的中景圍欄、菜圃和草地。 |
| 拔蘿蔔 | `carrot/platform`、`foreground` | 各 1920×1080。鍵盤木台與獨立前景花草。3D 攝像頭玩法沿用地面種植。 |
| 拔蘿蔔 | `carrot/soil_patch`、`basket`、`basket-front` | 各 512×512。前籃唇取自同一幅柳編籃圖，遮住已收穫的蘿蔔根部。蘿蔔 PNG 和 GLB 沿用原資產。 |
| 莓果大豐收 | `berry/berry_background`、`berry_foreground` | 各 1600×900。前景透明，空地留出站位、樹幹與果實落地空間。 |
| 莓果大豐收 | `berry/berry_tree_left`、`berry_tree_right` | 各 800×1120。兩張獨立透明樹圖，不含莓果，輪廓取自各圖 alpha。 |
| 莓果大豐收 | `berry/berry`、`berry_basket` | 256×256 和 800×640。紅莓逐個繪製，可隨樹搖動、掉落和補回。 |
| 摘蘋果 | `apple/background`、`foreground` | 各 1600×900。由 Phaser 放在 Three.js 畫布兩側。 |
| 摘蘋果 | `apple/tree` | 1040×1150。透明果樹使用同一圖的左右構圖，樹冠外輪廓隨既有目標亮度。獨立蘋果和支撐枝條沿用 Three.js。 |
| 摘蘋果 | `apple/basket`、`basket-front` | 各 384×320。前籃唇與籃身用兩個深度平面，讓落入的 3D 蘋果受前唇遮擋。 |
| 四款遊戲選單 | `menu/background` | 1920×1080。日出、遠丘、木欄和花徑襯托標題及卡片。 |
| 四款遊戲選單 | `menu/carrot`、`berry`、`apple`、`home-game` | 各 680×594。四張獨立遊戲封面，分別描繪拔蘿蔔、伸腳碰樹、抬手摘蘋果及沿燈籠小徑回家。 |
| 首頁 | `cover/background`、`cover/still` | 各 1600×900。花園、圍欄、蘿蔔菜圃、柳編籃、通往小屋的步道及靜態合成圖。 |
| 首頁 | `cover/rabbit-*`、`branch-*`、`apple`、`raspberry`、`foreground-*`、`flower-*`、`cloud`、`leaf-*`、`wing-*`、`butterfly-body` | 19 張獨立透明圖。阿兔分為身體、雙耳、揮手前臂及投影。果實、枝葉、花、雲、飄葉和蝴蝶可分層活動。 |

## 動態首頁

2026-12-02 以遊戲及選單黏土圖、星光小屋和阿兔 Sprite 為參考，先生成 [16:9 概念圖](../model/assets/illustrated/clay_garden/source/cover-concept.png)，再生成五張原圖。[`cover-generation.json`](../model/assets/illustrated/clay_garden/source/cover-generation.json) 保存原始提示詞、參考圖和輸出識別碼。使用 Codex 內建 OpenAI ImageGen。介面未提供模型選擇或可核對的具體型號。

`prepare_clay_garden.py` 裁切透明物件、沿關節分出耳朵和前臂，並輸出 WebP、定位 JSON 和無字靜態合成。背景獨立保留天空、遠山、木欄與小徑。果實套在枝條的局部座標，蝴蝶以兩翼和中間身體組合。靜態合成與分層畫面使用同一套定位。21 張 WebP 經清單雜湊核對後，正常同步至 `public/assets/clay_garden/cover/`。

`index.html` 優先顯示靜態圖。動態模式會在各層解碼完成後顯示分層畫面，使用 CSS 的 `transform` 和 `opacity` 表現微風、阿兔呼吸與揮手等效果。頁面隱藏時暫停動畫，回到前景後在原時間繼續。首頁期間 Phaser 暫停畫布繪製，進入選單後恢復。離開首頁時移除動畫節點及頁面監聽。低效能模式和減少動態效果保留同一張 194 KB 靜態圖。標題、對話及按鈕由 HTML／CSS 呈現，原首頁 PNG 和 MP4 留在來源目錄。

桌面 1600×900 的畫面比對概念圖確認了左側文字及操作區、右側阿兔、兩側果枝、兔屋步道和前景遮擋。把對話泡移到耳朵左邊後保留完整耳形。透過 640×360 的瀏覽器驗證確認了標題與操作大小。產出包括改版前後、揮手關節及靜態模式截圖。

### 首頁效能及驗收

Apple M2 Pro／Chrome 158，以 `853c137` 舊版和新版 production build 交替執行五組冷啟動。每次在 1600×900、DPR 1 的新瀏覽器實例載入，無輸入及限速，2.5 秒後取樣 6 秒。以下為中位數。

| 指標 | 舊視頻封面 | 新分層封面 |
| --- | ---: | ---: |
| 首頁美術傳輸量 | 3.607 MB | 0.876 MB |
| 整頁傳輸量 | 12.065 MB | 9.336 MB |
| 開始按鈕就緒 | 516 ms | 506 ms |
| 動效首次可見 | 661 ms | 567 ms |
| LCP | 540 ms | 596 ms |
| rAF 回調頻率／P95 間隔 | 60.07 Hz／16.8 ms | 60.05 Hz／16.7 ms |
| 主執行緒工作時間 | 25.5 ms/s | 52.7 ms/s |
| 渲染進程 CPU（單核心比例） | 7.19% | 11.03% |
| GPU 進程 CPU（單核心比例） | 6.91% | 6.35% |

舊版 LCP 候選是按鈕，新版是阿兔身體圖層。rAF 量度回調節奏，舊視頻在 6 秒內約有 143 個原生影格回調且掉幀為 0。新版以動畫時鐘和實際畫面核對獨立圖層運動。GPU 數字是 GPU 進程的 CPU 時間，硬件 GPU 利用率未量度。

```sh
QA_BASELINE_URL=http://127.0.0.1:5200/ QA_URL=http://127.0.0.1:5205/ npm run qa:home-cover-performance
```

通過資產同步、類型檢查、構建與 490 項單元測試。Chrome／Playwright 通過首頁 6 項，包括 Phaser 暫停及恢復繪製、焦點及靜態模式。桌面套件通過 4 種選單尺寸和 12 個入場場景。低效能套件通過，BGM 12 項與聲音回歸 14 項均通過。截圖和效能 JSON 保存在 Codex 任務輸出。

## 遊戲選單

使用 [`menu-generation.json`](../model/assets/illustrated/clay_garden/source/menu-generation.json) 記錄的 Codex ImageGen 概念圖和五張獨立素材。卡面以現有阿兔 Sprite 和各遊戲畫面美術為參考。概念圖只用作視覺規格。運行時的背景和卡圖沒有文字，標題、操作說明、卡片按鈕和返回操作由 HTML／CSS 呈現。五張圖在玩家開啟遊戲選單時載入，仍由原本的同步指令驗證和部署。

選單的四張奶油色卡片維持原有順序及粵語動作說明。比對概念圖確認了四欄結構、插畫裁切、標題層級、底部箭嘴和全景背景的配置。左上品牌加了淺色底以保持樹蔭上的對比度，莓果封面採用實際的伸腳動作。窄視口在原有 16:9 畫框內使用兩欄，最窄尺寸保留卡片標題和供輔助技術讀取的動作說明。進入時焦點在「拔蘿蔔」，可依次 Tab 及 Enter 選擇，返回封面後焦點回到「開始遊戲」。

Chrome 158／Playwright 在 production build 通過選單四種視口，以及四款遊戲共 12 個入場場景檢查。卡片各範圍均可點按，鍵盤焦點和返回轉場正確。最窄的 390×844 視口中，四個卡片目標都至少 48px 高。1600×900 的改版前後、390px 緊湊版及鍵盤焦點均有截圖。首頁前後截圖逐字節相同，另通過阿兔回家九項完整流程回歸。

## 對位與回退

- 拔蘿蔔整幅圖層以中心原點縮放到 1600×900。土面種植基準在源圖 `(256,247)` 一帶，原有前土唇切線在源圖 `y=220`。籃身底部錨點為場景 `(1245,715)`。Sprite 和 3D 以同一組五個落點堆放蘿蔔，前籃唇遮住根部，開口和葉子仍可見。
- 莓果樹維持底部中心 `(440,735)` 和 `(1160,735)`，各顯示為 380×470。樹幹判定寬 49.4、高 258.5 場景像素。莓果錨點、樹搖、足部投影和判定使用原程式。
- 蘋果樹左圖的場景矩形為 `(38,178,520,575)`，右圖繞場景中心鏡射。籃身和前唇共用 `(704,647,192,160)`，蘋果世界座標、手掌投影、入籃點、樹區和籃區沿用原值。
- 傳統拔蘿蔔和莓果素材保留在 `assets/carrot_pull/` 和 `assets/berry_kick/`。蘋果場景保留程序繪製版本，載入不到對應的新背景、樹或成對籃圖時會採用原場景元素。

## 瀏覽器驗收

2026-12-01 使用 Playwright 驅動本機 Chrome 158。兩個 production build 均用 1600×900、相同鍵盤開局和左側目標截取前後畫面，檢查了透明前景、樹幹與樹冠高亮、兔腳與土面、持果及籃口遮擋。兩張主頁截圖逐字節相同。前後截圖及各套件 JSON 由 Codex 任務保留。莓果畫面的像素斷言以實際樹根 alpha 排除正常金邊，仍會偵測額外的地面光環。

| 指令 | 結果 |
| --- | --- |
| `npm run sync:assets` | 通過。遊戲場景的 17 張 WebP、選單的 5 張 WebP 和清單均與來源逐檔相同。 |
| `npm run typecheck`、`npm test`、`npm run build` | 通過。481 個單元測試。 |
| `npm run qa:carrot-game` | 通過。開發 30 項，production 8 項。覆蓋鍵盤、合成攝像頭、五次拉取、抓取及入籃、暫停及 Sprite 回退。 |
| `npm run qa:berry` | 通過。15 項，含 60 秒正常時鐘、目標切換、左右正確及錯誤命中、搖樹掉果、計分和結算。 |
| `npm run qa:berry-camera` | 通過。18 項，含 Full／Partial Tracking、變形後兔腳實際投影、碰樹、追蹤中斷、恢復及攝像頭資源釋放。 |
| `npm run qa:apple` | 通過。23 項，含 90 秒正常時鐘、左右目標和錯樹、採摘、手持、入籃、暫停、結算及合成攝像頭。 |
| `npm run qa:desktop-layout`、`npm run qa:rabbit-home` | 各通過 9 項，含窄桌面、阿兔回家 120 步全程、過橋、結算及攝像頭拒絕回退。 |

常規遊玩沒有頁面錯誤。拔蘿蔔的故障注入觸發預期的 WebGL／GLB 回退警告，莓果合成攝像頭套件有一則 Chrome Canvas2D 讀取效能提示。測試使用虛擬攝像頭和合成姿勢，真人攝像頭、實體低性能裝置、Safari 和 Firefox 尚未驗證。
