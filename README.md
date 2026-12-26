# 動態花園：阿兔 AI 小教練

Motion Garden Rabbit Exercise Game — BME3S02 Service-Learning 專案。提供 Mac Universal 與 Android 安裝包，開啟應用圖標即可進入四個遊戲；亦可直接[開啟網頁版](https://motion-garden.motion-garden-rabbit.workers.dev/)。遊戲支援鏡頭動作辨識、個人動作設定、連續 3D 兔子同步及鍵盤測試。

拔蘿蔔的鏡頭模式按當次個人範圍辨識站立、淺屈膝及 tracking 狀態。「AI 小教練」是專案名稱，這些角度只用作遊戲控制訊號。

## 下載與安裝

同一安裝包可供所有符合下列要求的裝置使用，沒有綁定個別電腦、品牌或帳號。下載安裝包即可遊玩，不需要下載整個 GitHub 專案或安裝 Node.js。

| 平台 | 下載最新版 | 要求與安裝方法 |
| --- | --- | --- |
| **Mac（Apple Silicon／Intel）** | **[下載 Mac 安裝包（DMG）](https://github.com/Foster1202/motion_garden/releases/latest/download/Motion-Garden-mac-universal.dmg)** | macOS 13 或更新；開啟 DMG，把「動態花園」拖入 Applications。 |
| **Android（含小米平板及其他品牌）** | **[下載 Android 安裝包（APK）](https://github.com/Foster1202/motion_garden/releases/latest/download/Motion-Garden-Android.apk)** | Android 7／API 24 或更新、Android System WebView 108+；下載後開啟 APK 安裝。 |

兩邊都需要支援 WebGL 2 的圖形硬件，建議橫向畫面至少 640×360。遊戲、模型、配音及示範影片全部隨包附上，安裝後可離線遊玩。鏡頭玩法需有系統可辨識的攝像頭，Android 另有觸屏按鈕，可選「觸屏／鍵盤試玩」遊玩；USB 攝像頭仍受裝置驅動與系統支援限制。

**目前 Mac 下載版為未經 Apple 公證的試用包**，首次開啟可能需要按 Apple 官方指引在「隱私權與安全性」確認允許。[Mac 安裝、更新與安全提示](docs/mac-app.md)。Android 安裝時須允許目前的瀏覽器／檔案管理器安裝 APK，安裝後可關閉該權限；相機只在遊戲要求時申請。[Android／小米安裝與更新說明](docs/android-app.md)。

[最新版本說明](https://github.com/Foster1202/motion_garden/releases/latest) · [下載 SHA256SUMS](https://github.com/Foster1202/motion_garden/releases/latest/download/SHA256SUMS)。日後可直接安裝新版覆蓋更新；Android 請保留原應用，不必先解除安裝。

Mac 要切換全螢幕，可用「顯示」選單。若曾拒絕相機權限，可從「動態花園 → 相機權限設定…」更改，然後重啟。各平台的設定獨立保存。

## 協作與授權

所有 agent／task 先閱讀並持續更新 [AGENTS.md](AGENTS.md)；完成改動後依工作協議提交；若任務明確要求僅本地交付，保留本地 commit，暫不 push 到 GitHub。軟體採 PolyForm Noncommercial 1.0.0；原創美術及文檔採 CC BY-NC 4.0，見 [授權條款](LICENSE)與[第三方聲明](THIRD_PARTY_NOTICES.md)。

提交訊息使用簡短英文：修復用 `Fix: ...`，功能改進用 `Improve: ...`；發布依當次任務授權處理。

## 一套核心、三種執行入口

遊戲規則、UI、MediaPipe 姿態辨識及角色動作只在 `src/` 維護。模型、圖片、配音、音樂和示範影片共用 `public/`。修改遊戲後重新構建各平台即可，請勿手動修改 `dist/`、`.desktop-stage/` 或 Android 同步產物。

| 平台 | 平台入口 | 讀取的遊戲內容 |
| --- | --- | --- |
| [網頁版](https://motion-garden.motion-garden-rabbit.workers.dev/) | Vite + Cloudflare Workers | `dist/web/`，附 Worker 配置 |
| [Mac](docs/mac-app.md) | `desktop/` 的 Electron 外殼 | `dist/app/`，以 `garden://game/` 離線載入 |
| [Android](docs/android-app.md) | `android/` 的 Capacitor 外殼 | 同一份 `dist/app/`，以 `https://localhost/` 離線載入 |

`src/platform/` 統一處理相機請求、全螢幕、資源路徑、觸屏輸入及生命週期。原生外殼處理系統權限及視窗。日後 iOS 可沿用 Capacitor，Windows 可沿用 Electron，兩者目前均未提供安裝包。詳見[架構和擴展方式](docs/cross-platform.md)。

### 開發與驗證

使用 Node.js 22.19+ 和 npm，在倉庫根目錄執行以下命令。首次安裝依賴需要網絡。

```sh
npm ci
npm run dev
```

開啟 `http://127.0.0.1:5173/`。已提交的遊戲資源可直接使用。更新模型、[美術](docs/clay-garden-art.md)或 MediaPipe 資源後才需執行 `npm run sync:assets`。只更新 WASM 時可用 `npm run sync:mediapipe`。

```sh
npm run typecheck
npm test
npm run build
npm run build:app
npm run qa:build-targets
```

最後一項逐一比對網頁與離線版本的檔案和內容，只有網頁版帶有 Cloudflare 專用檔案。使用 `npm run preview` 在本機預覽 Worker，或用 `npm run deploy -- --dry-run` 檢查部署配置。

### 打包與檢查

| 目標 | 構建指令 | 產物及驗證 |
| --- | --- | --- |
| Mac 開發版 | `npm run desktop:start` 或 `npm run desktop:mac` | 前者即時啟動，後者產生 `release/mac-arm64/動態花園.app`，可用 `npm run qa:desktop-app` 檢查 |
| Mac Universal | `npm run desktop:installer` | `release/installers/Motion-Garden-mac-universal.dmg`，在 Mac 執行 `QA_NATIVE=1 npm run qa:mac-installer` 驗證掛載及離線啟動 |
| Android 測試版 | `npm run android:prepare` 後執行 `node scripts/build-android.mjs --debug` | `android/app/build/outputs/apk/debug/app-debug.apk`，毋須發行密鑰 |
| Android 發行版 | `npm run android:apk` | `release/installers/Motion-Garden-Android.apk`，用 `npm run qa:android-package` 驗證 |

Mac 打包需要 macOS。Android 需要 JDK 21、SDK Platform 36 和 Build Tools 35.0.0、36.0.0，設定 `JAVA_HOME` 及 `ANDROID_HOME`。本機發行包需要[Android 簽名設定](docs/android-app.md#構建)。一般開發用測試包即可。

## 發布新版

- **網頁**　推送至 `main` 會觸發 [Cloudflare 部署](.github/workflows/deploy-cloudflare.yml)。這個流程只發布網頁。
- **安裝包**　[安裝包工作流程](.github/workflows/release-installers.yml)由穩定版本標籤 `vX.Y.Z` 觸發。Android 沿用同一把發行密鑰。Mac 未配置 Apple 憑證時提供 ad-hoc 簽名的未公證試用包。簽名資料只透過 [GitHub Secrets](docs/cross-platform.md#簽名與-secrets) 注入 CI，請勿提交私鑰或密碼。

先用 `npm version patch --no-git-tag-version` 更新 `package.json` 和 lockfile。完成上方驗證、提交變更並推送到 `main` 後，在同一個提交執行以下命令。

```sh
tag=$(node -p "'v' + require('./package.json').version")
node scripts/validate-release.mjs "$tag"
git tag "$tag"
git push origin "$tag"
```

Actions 先執行測試和雙構建比對，再分別構建、驗證 APK 和 Universal DMG。兩者都通過後才上傳至同一個草稿，重新下載核對 SHA-256，最後公開為最新版。上方下載連結會自動更新。若只因執行器不足而失敗，可在 Actions 重跑失敗的工作。修改程式後請使用新版本，保留既有標籤。

驗收時把兩個安裝包和 `SHA256SUMS` 下載到同一目錄。從倉庫執行 `node scripts/release-checksums.mjs --check <下載目錄>`，或在下載目錄執行 `shasum -a 256 -c SHA256SUMS`。

## 選擇玩法

首頁「設置」或選遊戲畫面「遊戲設置」都可調整玩法。儲存後，四張卡片會顯示所選模式或目標，下局生效。

| 遊戲 | 預設 | 可以怎樣調整 |
| --- | --- | --- |
| 拔蘿蔔 | 5 棵 | 3、5 或 8 棵，最後一棵是金蘿蔔 |
| [莓果大豐收](docs/berry-kick-game.md) | 120 秒 | 60、90、120 秒或不限時，按「完成」確認結算 |
| 摘蘋果 | 120 秒，手動入籃 | 90、120 或 180 秒，簡易模式可自動入籃 |
| 阿兔回家 | 120 步 | 60、120 或 180 步，全程不計時 |

莓果首次開局先試玩一次。跟箭嘴行到發光的樹旁，輕輕伸腳碰腳印，再收腳。教學不計時、不加分，可隨時跳過。此瀏覽器會記住已完成或跳過教學。

## 低效能模式

在首頁「設置」勾選「低效能模式」並儲存，下次開局套用。此選項預設關閉。開啟後，相機優先請求 320×240，姿勢推論約 10 FPS，背景處理暫停，3D 畫布降低解像度及更新頻率。可獨立勾選「顯示效能數據」比較兩種模式。Raspberry Pi 4GB／8GB 和 AMD GX-215JJ Windows 的部署、比較方法及驗證範圍見 [低效能模式部署與測試](docs/low-performance-mode.md)。

## 輸入模式

四款遊戲使用鏡頭時，完成各自的自動站立參考或動作設定後先倒數 3、2、1。倒數期間追蹤中斷，重新企穩便會再倒數。鍵盤模式直接開始。

莓果及蘋果在正式開局後，短暫遮擋仍會計時。連續 1.5 秒未能追蹤所需部位，遊戲及計時會停下，鏡頭繼續偵測。企穩後倒數 3 秒自動繼續。中斷達 10 秒會顯示「重新開啟鏡頭」及「返回主頁」。重開鏡頭會重建站立參考，保留本局時間、目標及分數。

首頁「開始遊戲」→「拔蘿蔔」→ 選擇模式。鍵盤直接開始。鏡頭先等候人物入鏡，再自動進行自然站立及舒服淺屈膝設定。

- **體感模式**：按「開啟鏡頭」才申請 camera permission。讓鏡頭看到雙肩、腰部同雙膝，按照指示完成動作設定後自然企直。有合用的腳踝資料時先使用膝角；正面淺屈膝若膝角變化不足、雙側大腿投影卻有穩定變化，會自動改用當次校準的大腿動作估計。腳踝出框也可使用該估計。阿兔會自動建立穩定參考並進入即時 3D 遊戲。舒服地淺屈膝並保持後，阿兔會俯身捉住地上的蘿蔔，慢慢企直便會把蘿蔔從泥土拔出並放入籃。右下角顯示去抖人體狀態。
- **鍵盤測試**：按「使用鍵盤測試」。不申請鏡頭，不初始化 MediaPipe。`↓`／`S` 屈膝，放開後按 `↑`／`W` 站立。
- 「切換輸入模式」重新顯示選擇 panel；離開鏡頭模式立即停止其 stream 和推理，再按「開啟鏡頭」才會重新申請。
- `Esc`／「暫停」開啟休息畫面；「繼續」、重新開始或返回主頁均保留。

原有 bend hold **650ms**、stand hold **500ms** 不變，姿勢分類另有 200ms 穩定確認。按一下或一幀姿勢不會得分。3D 蘿蔔完成入籃轉場或 Sprite Pull → Celebrate 完整播完後加一分，達到所選棵數後完成。保持動作時可看蘿蔔旁的進度圈。拔出一刻會揚起泥土，葉子搖動，阿兔稍微後仰。每輪沿用相同個人校準及鏡頭，玩家可按自己舒服嘅節奏活動。

拔蘿蔔 Camera mode 以當次個人站立／舒服屈膝基準計算動作範圍。請按自己舒服幅度活動，未能完成設定可重試或使用鍵盤。莓果大豐收在自然站立時自動建立伸腳參考。腳踝出框後可使用可見大腿控制同側兔腿。

## 摘蘋果

首頁「開始遊戲」→「摘蘋果」。矮樹冠和可採摘蘋果位於阿兔抬手可及的葉片區，沒有額外向下伸展的裸枝。跟住方向提示移到有金邊呼吸效果的樹下。樹下的細黃圈標示可採摘的左右範圍。輕輕抬手到胸口附近，再放低。採摘後細黃圈會轉到籃子，樹冠變暗，阿兔手上的蘋果和籃子會更突出。跟隨畫面提示，入圈後再做一次手勢。簡易模式只需回到籃子旁並保持至少一隻手腕可見。兩種模式都在蘋果落入籃子時才計分。入籃後會揀下一棵樹，同一方向最多連續三次。到時結算以入籃數量為準。

- **攝像頭**：先面向鏡頭企喺中間，讓鏡頭看到雙肩、雙髖和至少一隻自然放低的手腕。準備好後開始計時。向左右舒適地移動，任一隻手可採摘及放置。追蹤中斷會取消未完成的手勢。按「暫停」可休息或改用鍵盤。
- **鍵盤**：按住 `A`／`D` 或方向鍵左右移動。按住 `Q`／`E` 抬左／右手，放開代表放低。在發光樹旁採摘，一般模式在籃子旁重做手勢放置。`Esc` 暫停或繼續。
- **挑戰時間**：由首頁「設置」選擇摘蘋果挑戰時間。設定在下次開局生效。最後10秒會顯示大字倒數。

```sh
QA_URL=http://127.0.0.1:5173/ npm run qa:apple
```

Playwright 的鏡頭流程使用虛擬相機及合成關鍵點。真人體感驗證需另行進行。

## 阿兔回家

首頁「開始遊戲」→「阿兔回家」。先睇循環動作示範，再揀鏡頭或鍵盤。全程穿過森林小徑、小溪與木橋、星光歸途，預設 120 步。沿途點亮四盞燈籠，每走 30 步會有鼓勵。阿兔背向玩家沿小路回家；停下 3 秒會轉身面向玩家坐下休息，繼續踏步便起身轉回路的方向。跟箭嘴換路，見到綠色確認便可踏步過橋。抵達時家人會開門迎接。

- **攝像頭**：面向鏡頭輕鬆企定，讓鏡頭看見雙肩、雙髖同雙膝，最好也看到雙腳。左右腳輪流輕輕抬起再放低。見到換路提示，向指定方向輕輕移一下再企穩。由左路直接向右移一次就可換到右路，反方向亦然。
- **鍵盤**：輪流按一下 `Q` 和 `E` 踏左、右腳，按 `←` 或 `→` 直接換到左路或右路。按住按鍵只會觸發一次。按 `Esc` 或「暫停」休息，亦可繼續、重新開始或返回主頁。
- 鏡頭看不到腳踝時可用膝頭估算踏步。暫時看不到動作時保留進度，雙腳放低企定就能恢復。鏡頭失敗或想改用鍵盤時，可保留當前路程切換。

```sh
QA_URL=http://127.0.0.1:5173/ npm run qa:rabbit-home
```

[阿兔回家開發與驗證紀錄](docs/rabbit-home.md)

## 音效、配音與 BGM

首頁「設置」可獨立儲存音效、語音與 BGM 的開關和音量。三項預設開啟，音效 60%、語音 80%、BGM 25%。「BGM 音樂試聽」提供主頁及四個遊戲的原創曲目。按鈕、抓握／拔出蘿蔔、莓果收穫及蘋果採摘／入籃有柔和音效。遊戲完成時共用 2.8 秒的 CC0 真人歡呼伴掌聲。暫停、追蹤中斷、重玩及退出會清理相應播放。收錄 45 段粵語配音，涵蓋安全、動作設定、追蹤提醒、暫停、重試、下一棵蘿蔔、活動引導、成功鼓勵及完成提示。莓果開局提示伸腳及收腳，蘋果與阿兔回家各有專屬引導及結算配音，收集鼓勵語會讓正在播放的配音先播完。語音期間降低音效及 BGM 音量。阿兔回家的鋼琴底軌會隨連續踏步、休息及路程階段加入同步分軌，並為燈籠、過橋與到家播放短樂句。[整合方式與驗證](docs/audio-system.md) [音效來源與授權](THIRD_PARTY_NOTICES.md#audio-asset-provenance)

### 本機素材收件區

專案根目錄的 `assets/` 只供本機交收原始檔，Git 忽略整個目錄。錄音放在 `assets/audio-sources/`，圖片和影片也可放在收件區。請自行備份原檔，其他協作者首次更新前也請先備份舊版已追蹤的檔案。遊戲讀取 `public/assets/audio/voice/` 的 WAV 及 `public/assets/demos/` 的四段靜音示範影片。阿兔回家在開啟「減少動態效果」或影片未能播放時會顯示踏步和換路插圖。安裝、測試與構建均可直接使用已提交的成品。[配音流程](docs/audio-system.md#加入配音)

`model/assets/` 與 `model/dist/` 包含美術製作、模型匯出與 `npm run sync:assets` 的必要輸入，仍由 Git 管理。

## 桌面畫面、瀏覽器與權限

目標畫面為桌面、橫向顯示器或電視的 16:9。1600×900 邏輯畫面隨窗口等比縮放。標準模式的莓果角色、蘋果果園及回家場景以對應的完整邏輯尺寸繪製，避免先縮小再放大造成清晰度落差；低效能模式保留原有降採樣。遊戲說明與示範影片在較小的桌面窗口也保持並排，示範影片保留原有 9:16 比例。


網頁版鏡頭需要 **HTTPS 或 localhost** secure context，以及 `navigator.mediaDevices.getUserMedia`；Mac 應用使用自己的本地安全來源 `garden://game/`。目前 QA 使用 macOS Chrome；Safari、Firefox、實體 Raspberry Pi 及真人 webcam 流程仍需各自驗證。非 localhost 的純 HTTP LAN 網址不能假定可用鏡頭。

只有 video 權限，`audio:false`，不申請麥克風。前置鏡頭理想輸入為標準模式 **640×360**、低效能模式 **320×240**，兩者的實際尺寸由瀏覽器和相機協商。權限拒絕、沒有相機、相機忙碌、不安全環境、瀏覽器不支援及模型失敗均顯示香港繁體中文提示並保留鍵盤選項。可在瀏覽器網站權限設定重新允許鏡頭後重試。

開始時的安全提示為「請保持地面清爽，旁邊最好有穩固椅子。」

## 隱私

鏡頭影像只會喺裝置上即時處理，不會上傳或儲存。沒有錄影、影像截圖功能、landmarks history、長期個人檔案、帳戶、後端或資料庫。個人膝角或大腿動作基準與 MotionReference 只保留於當次鏡頭 session，切換輸入或離開時清除。手動設置會儲存在本機瀏覽器。只保留當前／平滑處理所需的短期 runtime 資料及 FPS、延遲等數值，debug 不會把 landmark array 寫入 console。

離開場景、切換到鍵盤或啟動失敗時停止所有 MediaStream tracks、取消推理 RAF、關閉模型及移除 preview。即使模型 teardown 發生異常也會釋放鏡頭。Pause 保留已授權 stream 供 preview 使用，但停止推理與遊戲輸入；resume 清除舊姿勢，重新確認後才繼續。四款遊戲在結算時立即停止推理、關閉模型並釋放鏡頭。重玩會重新選擇輸入。

## MediaPipe 與模型

使用官方 **`@mediapipe/tasks-vision@1.0.1`**，固定版本與 package-lock。`FilesetResolver`／`PoseLandmarker` 在選擇鏡頭時才 lazy import。

- `runningMode: VIDEO`，`numPoses: 1`，CPU delegate。
- Detection／presence／tracking confidence 均為 **0.55**。同一次推理會輸出人物 segmentation mask。Camera 小畫面及 Berry Camera 預覽共用此遮罩。首頁「設置」可獨立開啟身體關鍵點及背景處理，背景效果可選模糊或灰色，兩項預設關閉。遮罩只供顯示，動作判定仍只使用人體 landmarks。
- 官方 **Pose Landmarker Lite float16 v1**：`public/mediapipe/models/pose_landmarker_lite.task`。
- Package WASM 位於 `public/mediapipe/wasm/`，依 BASE_URL 載入；runtime 不使用 CDN 或外部模型網址。
- 模型來源：[Google 官方模型](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task)。SHA256：`59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`。
- API 實作依據：[Google 官方 Web guide](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker/web_js)。

推理在獨立 requestAnimationFrame loop 中，最高 **25 FPS**，只處理新 video frame。主執行緒的同步模型呼叫會佔用時間；慢裝置自然會降低實際 inference FPS，不降低 Phaser 的 1600×900 logical resolution。Preview 與 debug 顯示實際 Pose FPS、單幀／平均 inference ms；實際真人性能須另測。

## 姿勢訊號

`PoseCamera → PoseEstimator → PoseClassifier（信心過濾／PoseSmoother／角度／debounce）→ MediapipeMotionInput → MotionInput → CarrotRound`。

- 拔蘿蔔完整模式使用可靠的 hip、knee、ankle。部分模式使用雙肩、雙髖與雙膝的相對投影，並採用獨立校準的無單位訊號。頭部只用於可選的視覺旋轉。
- Visibility 至少 **0.5**；若 landmark 帶 presence，也要求至少 0.5。官方 JS 類型的 presence 為非必需資料，缺少它不會一律拒絕 pose。
- 先過濾信心和畫面範圍，再對可靠 hip／knee／ankle 座標做 EMA，**alpha = 0.35**，最後算角度。丟失的一側或 stale frame 不沿用舊平滑值。
- `calculateAngle(a,b,c)` 使用 hip–knee–ankle 向量內積及 acos，換算度數。先按影像 width／height 修正 normalized x／y 的比例；退化向量不產生角度。
- 正式拔蘿蔔 Camera UI 接入個人校準範圍。精確膝角保留原有可靠腿側，部分模式使用各自的站立及屈膝基準。原有手動膝角設定仍可使用。
- 連續滿足 **200ms** 才確認站立／屈膝。追蹤可靠性不足時停止動作輸入，連續可靠幀確認後才恢復，膝角介於兩個閾值之間亦可恢復連續骨骼同步。
- 至少有可靠 shoulder／hip 配對，肩在臀上方，軀幹大致直立（臨時容許偏離垂直 35°）。只排除明顯錯誤輸入，不評估 sway、balance 或動作質素。
- 250ms 以上沒有新有效結果，或必要點信心不足，輸入即為 TRACKING_LOST。立即輸出 false／false，Scene 凍結動作 hold，保留已有進度。恢復後需重新通過 debounce。
- 普通 Tracking Lost 會持續等待，毋須確認。正式 3D 遊戲保持最後畫面、抓取、拔出及收穫進度，可靠追蹤恢復後平滑繼續。骨骼開發預覽在 **600ms** 後平滑回到自然站姿。Sprite 動作保持時間、動畫與回調一併凍結，恢復後繼續原進度。主動暫停、離開視窗及頁面隱藏仍保留暫停。

拔蘿蔔、莓果大豐收和摘蘋果按可用關鍵點顯示 Full Tracking、Partial Tracking 或 Tracking Lost。阿兔回家顯示香港繁體中文的追蹤狀態。必要點與恢復條件見 [部分人體追蹤文檔](docs/partial-body-tracking.md)。

獨立 pose states：UNKNOWN、STANDING、TRANSITION、BENDING、TRACKING_LOST。遊戲狀態機保持：

```text
READY → BENDING → GRABBED → RETURNING → SUCCESS → NEXT_ROUND → READY
                                                   └─ 最後一棵 → COMPLETE
```

Preview 用 CSS 鏡像；骨架 canvas 亦作相同 visual mirror。模型讀取原始 video，**沒有對 landmark x 做鏡像轉換**，所有角度使用原座標。

## 自動動作設定與手動設置

拔蘿蔔開啟鏡頭後先安靜等候。可靠人物入鏡後顯示自然站立指示，穩定取樣後自動進入舒服淺屈膝步驟，完成即套用個人範圍。自然企直、可見手臂放鬆並穩定約 600ms 後建立 MotionReference，3D 阿兔自動同步。發現未能穩定辨識可重試或使用鍵盤。手動「重新設定動作」及開發「重設參考姿勢」均保留。短暫丟失跟蹤保留當次設定，人物／鏡頭位置明顯改變時，3D 參考會提示重設。

首頁「設置」保留預設／手動站立與屈膝閾值、保持時間、姿勢 EMA、確認時間、可信度、3D 增益、平滑及兔子大小，並提供莓果挑戰60／90／120秒選項。拔蘿蔔個人校準完成後以當次個人角度控制。手動數值、鏡頭預覽選項及玩法會保存到原有 localStorage，舊版設定會保留原值並補上預設關閉的預覽選項及120秒時長。

開發預覽、骨骼角度與此次修復詳見 [Task 4B 文檔](docs/task-4b-motion-retargeting.md)。

四個遊戲的 3D 阿兔共用柔光黏土材質、腳下陰影和眨眼、呼吸、耳朵跟隨等細節。果園橫移會交替抬腳、擺臂，回家時角色光色隨環境轉變。詳見[即時材質與動作](docs/rounded-rabbit.md#即時材質與動作)。

四個遊戲的正式 3D 阿兔已改用[圓潤版本](docs/rounded-rabbit.md)：肩部提高並接回身體，頭、耳朵、手端和腳掌更飽滿。拔蘿蔔、摘蘋果與回家載入 `rabbit_rounded.glb`，莓果載入 `rabbit_berry_rounded.glb`。原模型保留。拔蘿蔔的基礎模型為 `rabbit_carrot.glb`。手臂直接取自莓果大豐收的 V2 網格、原肩部靜姿和材質，與 V3 身體及腿部合用。整段手臂由肩骨帶動，手骨保留原握點。相機預覽由 CSS 鏡像，姿勢使用人體解剖左右，直接對應兔子的同名肩骨。側抬與前抬使用肩到肘的方向，手腕遮擋不影響這條手臂的有效肩部訊號。

以 `python3 model/scripts/build_carrot_rabbit_glb.py` 從現有兩個 GLB 重建基礎模型，再執行 `npm run build:rabbit-rounded` 及 `npm run sync:assets`。可用 `?rabbit3dDebug=1&mocapDebug=1&rabbitRig=v3` 查看 [Task 4C-1 的分節骨骼](docs/task-4c1-rabbit-rig-improvement.md)，或以 `rabbitRig=v2` 查看莓果大豐收的兔子模型。`npm run qa:carrot-game` 驗證預設角色與五輪拔取，`npm run qa:rig-v3` 驗證歷史分節骨骼。

Task 4C-2 在 V3 開發預覽加入可切換 IK／腳底接地。使用 `?rabbit3dDebug=1&mocapDebug=1` 顯示「啟用 IK」「停用 IK」及腳／手目標、殘差、限制和時間；`rabbitIK=0` 直接以 FK 開始。原地淺屈膝、側傾和小幅橫移使用固定腳底目標；超出雙腿可達範圍會限制 Root，手臂則在 V3 已驗證的肩肘組合範圍內靠近目標。`npm run qa:ik` 產生實際 Three.js FK／IK 對比、連續幀及性能結果。架構、限制與驗收見 [Task 4C-2 文檔](docs/task-4c2-realtime-ik-motion-coordination.md)。

Task 4D-1 加入獨立 3D 蘿蔔、實際手骨握點、距離確認、200ms 抓取過渡及持續附著。使用 `http://127.0.0.1:5178/?rabbitRig=v3&rabbit3dDebug=1&mocapDebug=1&carrotGrabDebug=1`，進入拔蘿蔔後選鍵盤測試，即可使用手動骨骼和抓取面板。手臂方向最高 145° 內收，姿勢按現有 IK 的耦合範圍限制。先將雙臂調至約 85–90°、手肘 10°、方向 145°，按「擺放到雙手中間（測試）」放置測試物，再按「抓住蘿蔔」。距離限制預設啟用。面板亦提供放開、重設和握點顯示。此獨立開發預覽隱藏 Sprite 蘿蔔及泥土前唇。使用 `npm run build:carrot3d` 重匯出原 Blender 蘿蔔，`npm run qa:carrot-grab` 執行 Chrome 驗證。座標、抓握限制與驗證記錄見 [Task 4D-1 文檔](docs/task-4d1-3d-carrot-grabbing.md)。

Task 4D-2 將體感入口接上正式即時 3D 遊戲。沿用 `CarrotRound` 的屈膝與站立保持、唯一入籃計分及按所選棵數完成的流程。穩定淺屈膝後，阿兔會自動俯身並以主手捉住生長在地面泥土中的蘿蔔。隨玩家起身，阿兔逐步抬起身體和主手，另一隻手持續跟隨玩家。蘿蔔按起身幅度逐漸離土，再以同一 Three.js scene 移入原有籃子。WebGL／GLB 或不可達抓取會顯示提示並回到原有畫面。正式版本隱藏開發控制。架構、數值、驗證與限制見 [Task 4D-2 文檔](docs/task-4d2-full-3d-carrot-pull.md)。

```sh
npm run dev -- --port 5178 --strictPort
QA_URL=http://127.0.0.1:5178/ npm run qa:carrot-game
```

開發數據可用 `?carrotGameDebug=1`。無 Webcam 的完整 3D 鍵盤模擬使用 `?carrotGameDebug=1&carrotGameSim=1`，沿用 `↓/S` 屈膝、`↑/W` 站立及 Esc 暫停。原有 `rabbitRig=v3&rabbit3dDebug=1&mocapDebug=1&carrotGrabDebug=1` 仍可開啟獨立骨骼／抓握預覽。

## 開發 Preview／Debug

Camera mode 提供「顯示鏡頭小畫面」toggle。開發環境預設顯示小 preview，production 預設隱藏。首頁「設置」的「顯示身體關鍵點」會繪製 33 個綠色點及藍色骨架，低可信度點以半透明紅色顯示。「背景處理」可選模糊／灰色。兩項可獨立使用，預設關閉，於下次開啟鏡頭套用。原始影像、遮罩和骨架使用同一比例及 CSS 鏡像。背景處理沿用同次推理的遮罩，柔化邊緣並只對連續的低幅度邊緣變化作輕量平滑。人物／遮罩丟失、暫停及鏡頭停止會清除舊畫面或改用當前模糊／灰色背景。

如要顯示左右／融合膝角、部分追蹤訊號、PoseState、信心、inference ms、FPS，以及個人動作基準和閾值，在 `.env.local` 加入以下設定後重新啟動 dev server：

```dotenv
VITE_POSE_DEBUG=true
# Optional: hide keyboard test hints
VITE_SHOW_KEYBOARD_HINTS=false
```

數值 Debug 只在 DEV 啟用。身體關鍵點由上述設置獨立控制。Preview 不保存影像或 landmarks。沒有開發快捷鍵。模式切換由明確 UI 按鈕處理。`npm run qa:person-preview` 驗證四種開關組合、兩種背景及持久化。

## 主要檔案

```text
src/game/input/
  MotionInput.ts                 # Shared sample, status and lifecycle interface
  KeyboardMotionInput.ts         # Preserved Arrow/W/S adapter
  MediapipeMotionInput.ts         # Pose-to-input adapter and runtime ownership
  MotionInputController.ts       # Explicit setup, switching and failure fallback
src/game/vision/
  PoseCamera.ts                  # Permission, video and stream lifecycle
  PoseEstimator.ts               # Local model, throttled inference, telemetry
  poseTypes.ts / poseConfig.ts    # Runtime types and temporary constants
  poseMath.ts                    # Aspect-correct knee angle and basic torso gate
  PoseSmoother.ts                 # EMA of current reliable landmarks
  PoseClassifier.ts              # Confidence, states, debounce, stale/loss handling
  PoseDebugOverlay.ts            # Mirrored preview and pose/calibration metrics
src/game/calibration/
  calibrationTypes.ts            # Session-only profile and state types
  calibrationConfig.ts           # Temporary sampling/validation constants
  calibrationMath.ts             # Median, IQR, interpolation, validation
  CalibrationController.ts       # Sampling, loss, retry and profile lifecycle
  CalibrationPanel.ts            # Gentle instructions, progress and confirmation
src/game/scenes/CarrotPullScene.ts # Generic MotionInput only; no pose math
```

Task 2E 的集中 asset keys、同 transform 四層背景、depth、正式 Carrot origin、basket drop target、HUD panels，以及 Rabbit rig／spritesheets／attachment tracker 均沿用。`CarrotRound` 以開局時所選的棵數判定完成。

## 驗證與界線

[v0.2.2 發布驗證](https://github.com/Foster1202/motion_garden/actions/runs/51947816812)通過 541 項測試。從公開連結下載的 APK 和 DMG 均通過 SHA-256 校驗，包內 180 個共用檔案與網頁構建逐一相符。Android 發行憑證與 v0.2.1 相同。Mac 在 Apple Silicon 上直接從唯讀安裝盤啟動，通過 6 項安裝盤檢查及 20 項原生應用檢查。這次沒有在 Android 平板或 Intel Mac 實機試玩。

`npm run typecheck`、`npm test`、`npm run build` 驗證程式與既有回歸。`qa:gameplay-feedback` 用 Chrome 檢查玩法設定、首次莓果教學、不限時結算及重玩。`qa:mocap` 用 Chrome 虛擬鏡頭及合成姿勢測試自動校準、自然站立參考、左右／前抬手臂、組合動作、無人等待、追蹤恢復、手動控制互斥、Sprite 防誤得分及資源釋放。`qa:mocap-engine` 使用真正 MediaPipe WASM／模型及無人的虛擬圖案。既有 `qa:rabbit3d`、`qa:berry`、`qa:berry-camera` 保留。

真人 webcam、不同鏡頭位置、遮擋、延遲、抖動、模型極限組合姿勢及目標硬件仍需實測。Human Webcam QA: NOT VERIFIED。完整即時 3D 與 Sprite 流程已使用手動／合成輸入驗證。
