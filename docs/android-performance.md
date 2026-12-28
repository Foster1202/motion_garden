# Android 流暢度與音樂檢查 · 2026-12-28

此輪源自使用者在小米平板回報：標準模式的動作、特效及音樂慢，低效能模式明顯改善。改動版本為 0.2.3。實體小米未連接；下列瀏覽器、模型與模擬器結果不代表實機 FPS 或真人辨識驗收。

## 本輪改動

- Android 優先在 module Worker 運行同一 Lite CPU 模型。保留標準相機 640×360 理想輸入、25 FPS 取樣上限、0.55 模型信心與原有遊戲閾值。只有一個在途影格，忙碌時跳過取樣，不排隊。原圖不縮小、不鏡像、不儲存或上傳；低效能模式仍使用原有 320×240／10 FPS。
- Worker 保留原始取樣時間。暫停前、退出後和超過原有 250ms 新鮮度界線的結果不送入動作判定。初始化、傳幀或推理失敗時終止 Worker，再回到原有主執行緒 CPU 路徑；不建立第二個並行模型。初始化最長等候 15 秒、單次推理 5 秒。暫停保留模型，離場終止 Worker 並釋放相機。
- 關閉背景處理時，四款遊戲直接顯示原生鏡像 video，Canvas 只畫可選關鍵點。背景模糊／灰色仍沿用同次推理的遮罩與原合成方式。
- Phaser WebGL 直接從 Three 畫布上傳紋理，省去中間 CPU CanvasTexture 及每幀複製；Canvas renderer 仍保留持久副本。上傳在 Three 繪製的同一個工作內完成，避免未保留 drawing buffer 被清除。
- Android 的 Three 繪製限制約 30 FPS；標準模式保留完整渲染尺寸、抗鋸齒、黏土材質、表情、陰影及場景素材。骨骼、手腳投影和接觸判定仍按場景更新，不跟隨繪圖限頻。桌面頻率保持原值。Android 停用 Phaser delta 平滑，避免掉幀時把遊戲時間持續壓慢。
- 正常低 FPS（每幀不超過 250ms）的 Carrot 抓取／入籃、附著、世界移動及 IK 切換按完整經過時間更新；更長停頓仍只推進 50ms，保留恢復保護。沒有放寬動作確認、信心、接觸或得分條件。

Worker 及同步推理 API 參考：[Google Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web)。專案固定版本的 API 型別及實際 WASM 亦已檢查，沒有升級依賴。

## 音樂

未發現播放速率、音高或取樣率被遊戲 delta 改變的程式碼。原生 Web Audio 壓力測試持續製造 80ms 主執行緒阻塞，約 3.03 秒牆鐘對應約 3.03 秒音訊時鐘，playbackRate 維持 1，PCM 有輸出，背景音樂沒有重啟。

找到一條可解釋「音樂進度被拉長」的程式路徑：拔蘿蔔每次追蹤中斷均暫停整首音樂。低 FPS／推理停頓讓追蹤資料過期時，頻繁暫停會反覆停止播放頭。本輪改為只取消音效及待播／正在播放的語音，背景音樂保持連續。明確按暫停、切到背景、重玩和離場仍沿用原有完整清理。

AudioManager 快照新增原生音訊時鐘、取樣率、延遲、音樂播放位置、實際速率及啟動／中斷計數。這些是暫時的診斷數值，不保存音訊。尚未證明小米原回報屬於此原因；若新版仍有音調變低、爆音或斷續，需在該平板查音訊輸出與 WebView，不能把桌面時鐘測試當作實機修復證據。

## 驗證與界線

- 真實 Lite 模型與無人虛擬相機：主執行緒／Worker A/B、暫停／恢復、退出、初始化及運行失敗回退。`qa:pose-worker` 的 CDP 四倍減速只作用於被測主執行緒，不能把兩路 inference ms 解讀成模型加速倍數或平板性能。
- 同一個已授權本地 Carrot 示範影片的八個固定影格：兩路均檢出人體，264 個關鍵點的 x/y/z/visibility 最大差異為 0，八份遮罩正常。這是固定素材的數值等價驗證，不是真人泛化準確度測試。
- WebGL 直接上傳與舊複製路徑逐像素最大差異 0，透明、上下方向、更新及跳幀保留通過；四款遊戲實際瀏覽器畫面已檢視。
- 5／10／15 FPS 回歸驗證抓取、抬起及入籃時長、200ms 附著／IK 過渡、腳底接地及唯一到籃計分。
- 其他實際命令、Android 原生結果、完整檢查數及交付狀態以本輪 `AGENTS.md` 交接為準。

```sh
QA_URL=http://127.0.0.1:5187/ QA_OUTPUT=/private/tmp/mg-worker npm run qa:pose-worker
QA_URL=http://127.0.0.1:5187/ QA_OUTPUT=/private/tmp/mg-bridge npm run qa:three-bridge
QA_URL=http://127.0.0.1:5187/ QA_OUTPUT=/private/tmp/mg-audio npm run qa:audio-timing
```

以上三個專項套件須使用開發服務提供來源模組。發布構建另以原生 APK 和瀏覽器遊戲流程檢查。

## 小米安裝後比較

需重新安裝 0.2.3 APK，已安裝的舊版不會因 GitHub 原始碼更新而自動改變。沿用相同簽名，可直接覆蓋保留設定；不要先解除安裝。[Android 0.2.3 Release](https://github.com/Foster1202/motion_garden/releases/tag/android-v0.2.3) 已上傳相同的簽名 APK；[直接下載 APK](https://github.com/Foster1202/motion_garden/releases/download/android-v0.2.3/Motion-Garden-Android.apk)，或取得 [Android SHA256SUMS](https://github.com/Foster1202/motion_garden/releases/download/android-v0.2.3/SHA256SUMS)。來源為 `1994399`，APK SHA-256 為 `dce4b104abd5d1ab9292e088877347c1f81e3ff9ba126307fc72500a07d0e9d5`。此獨立發布不變更 Mac／共用 latest，README 安卓按鈕已指向新版。

先回首頁把低效能模式關閉、背景處理保持關閉，開啟「顯示效能數據」，儲存並重新開局。記錄平板型號、系統／WebView、推理 ms、Pose／Phaser／3D FPS（標準 Android 3D 約 30 是設計上限）。推理列出現 Worker 代表已使用背景識別；若回退主執行緒會沒有此標籤。比較同樣站位與動作下的標準／低模式，觀察能否抓穩、伸腳後收腳、抬手放低、換路與背景音樂連續性。

若仍慢，提供上述數字，以及首頁尚未開相機時音樂是否正常、聲音是斷續還是音調變低。不要單憑畫面 FPS 推斷辨識準確度，也不需預設保存參與者影片。
