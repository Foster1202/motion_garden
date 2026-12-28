# 遊戲音效、粵語配音與原創 BGM

更新於 2026-12-01。

## 使用方式

首頁「設置」可獨立開關及調校音效、語音與 BGM。三項預設開啟，音效 60%、語音 80%、BGM 25%。儲存後即時套用並保留到下次開啟。取消會放棄當次修改，恢復預設需按儲存才生效。舊版 localStorage 會補齊 BGM 欄位，保留已有音效與語音設定。

在「設置」選「BGM 音樂試聽」可播放、暫停或切換五首曲目。暫停後播放同一首會續播。試聽音量只在該視窗生效，即使遊戲 BGM 已關閉仍可試聽。關閉視窗會停止試聽，並依已儲存的設定播放主頁音樂。初次開啟遊戲須先按鍵或點擊以啟用瀏覽器音訊。

五個音效包含四個原創短音，以及 2.8 秒的真人歡呼伴掌聲完成提示。完成提示使用 jessepash 的 CC0 錄音，經裁剪、頻率處理、淡入淡出及峰值限制。來源、檔案規格與數位響度列於音效授權文檔。遊戲收錄使用者提供的 45 段粵語配音。[音效授權文檔](../THIRD_PARTY_NOTICES.md#audio-asset-provenance)

## 管理與事件

每個場景持有一個 `AudioManager`。建立時預載及解碼五個音效 WAV、該遊戲的配音及場景音樂，首次可信任的 pointer／keyboard 互動會恢復 AudioContext。場景切換後可沿用瀏覽器已授予的使用者互動資格，後續互動亦可重試恢復。尚未完成解碼或解鎖的短音事件直接略過。`preload()` 可等待解碼完成，並重試先前載入失敗的音效。

UI 按鈕在 `#game-ui` 內共用 capture click listener，滑鼠及鍵盤啟動均只觸發一次。拔蘿蔔在每棵首次 GRABBED 播放抓握音，Sprite 在實際 pull 回調播放收穫音，正式 3D 在 SUCCESS 轉換播放收穫音。每棵分數標記防止重入或回退重播。拔蘿蔔的初次引導等待玩家選好輸入模式、完成相機動作設定及穩定參考後播放。明確繼續／重設輸入會按當前步驟重新引導。莓果只在 `BerryKickRound` 確認目標樹命中並加三分時播放一次收集音。開局對話框以文字解釋隨機目標，配音提示輕輕伸腳再收回。成功鼓勵保留正在播放的配音，與上一段成功語音至少相隔8秒。四個遊戲都會在完成時播放共同掌聲，並在各自的結算畫面播放專屬配音。

同一音效 45ms 內去重，UI 按鈕為 80ms。每次播放使用獨立 BufferSource，最多六個短音同時播放。達上限時停止最早的短音。輸出經各頻道 gain、master gain 及 compressor 到 destination。

`pause()` 先停止短音及配音，保存 BGM 位置。明確按「暫停」或 Esc 後會播放休息提示，繼續時立即取消。離開視窗／頁面隱藏引起的自動暫停會保持安靜。`resume()` 從該位置恢復選定 BGM。暫停畫面按鈕仍可提供按鍵音。普通 tracking loss 亦暫停 Carrot 音頻，可靠動作恢復後繼續。頁面隱藏停止播放，顯示時只有未被場景暫停的 BGM 可以恢復。完成畫面的輸入停止保留完成提示。退出或重新開始會 `destroy()`，中止 fetch、使待播工作失效、停止聲源、斷開節點、清空快取與註冊，並關閉該 AudioContext。

載入／解碼失敗及不支援 Web Audio 的環境會安全略過播放。`snapshot()` 提供解鎖狀態、頻道音量、活躍聲源、累計短音次數及有界錯誤摘要，供既有場景 debug snapshot 與 QA 使用。

## 收錄的粵語錄音

45 段配音包括 31 段新增提示、7 段重錄及 7 段沿用錄音。台詞按使用者提供的檔名辨認。每段原檔與成品的對應、雜湊、裁切位置、增益及響度見[處理紀錄](voice-processing.json)。

| 場景 | 播放時機 |
| --- | --- |
| 共用 | 安全提示、鏡頭未能啟動時改用鍵盤的提示、持續失去追蹤、休息、繼續、長時間停留時的鼓勵 |
| 拔蘿蔔 | 站立、屈膝設定、開始、重試、反覆過早放開後提示保持、捉穩後起身、仍未起身時提醒、成功、下一棵及完成 |
| 莓果大豐收 | 伸腳與收腳、目標左右方向、教學命中或持續伸腳時提醒收腳、收集、限時最後十秒及完成 |
| 摘蘋果 | 跟箭嘴移動、抬手／放手、摘到後返回籃子、入籃動作、成功、下一個、最後十秒及完成。自動入籃模式略過手動放入提示 |
| 阿兔回家 | 介紹、箭嘴、原地踏步、雙腳落地、點燈、左右移動、過橋、半程、85% 路程及到家 |

鏡頭模式按追蹤狀態提醒手腕或膝蓋。各場景只播放當前步驟需要的提示。快速完成動作可跳過相關提示，短鼓勵遇到其他指示時讓路。語音期間音效降至設定音量的 35%，BGM 降至 30%。切換場景或重新開始會清理舊語音。

## 加入配音

1. 將原始 M4A 放到本機 `assets/audio-sources/`，每句一檔。先檢查實際音軌，確認只有 AAC 音訊才移除多餘的 `.mp4`。收件區由 Git 忽略，請另行保存原件。
2. 在 `scripts/prepare-voice-audio.py` 的 `CLIPS` 指定錄音與輸出名稱。備齊所選原檔，用 Python 3 和 FFmpeg 執行 `npm run prepare:voices`。這會重製 `public/assets/audio/voice/` 內的 WAV 及 `docs/voice-processing.json`。一般開發、構建與測試直接使用成品。
3. 在 `AudioManager.ts` 的 `VoiceId` 與場景對應表登記新提示，接上遊戲事件並更新測試。替換同一提示可沿用原有 ID。以下示範動態註冊。

```ts
const audio = new AudioManager('carrot');
await audio.registerVoice('ready', `${import.meta.env.BASE_URL}assets/audio/voice/carrot-ready.wav`);
await audio.registerVoice('grabbed', `${import.meta.env.BASE_URL}assets/audio/voice/carrot-grabbed.wav`);
audio.setVolume('voice', 0.8);
// Run this handler from the user's start/instructions control.
async function playInstructions() {
  await audio.unlock();
  audio.playVoice('ready');
}
```

每次 `playVoice()` 取代上一句，包括仍在載入的一句。替換同一 ID 的錄音會取消舊待播句子。`stopVoice()` 可立即停止說明。暫停後舊說明會被取消，需要由新的說明事件明確播放。配音播放期間 BGM 降至其設定音量的30%、音效降至35%，配音結束／取消後平滑恢復。

`playVoice(id, { interrupt: false, cooldownMs: 8000 })` 用於短鼓勵，保留正在播放或等候載入的說明，並按該ID上次實際開始的時間限制重播。被略過的鼓勵會由下一次新的事件再嘗試。`playVoice()` 回傳是否接受當次請求，載入／解碼仍以非同步完成。`allowWhilePaused: true` 供休息、鏡頭啟動失敗、動作設定及追蹤提示跨過遊戲的邏輯暫停，仍受頁面可見性、靜音及語音開關限制。`stopVoice(id)` 可只取消該句，保留已切換的新提示。

## 原創曲目與重製

| 場景 | 曲目 | 速度／拍號 | 循環 | 編曲 |
| --- | --- | --- | --- | --- |
| 主頁 | Garden Morning | 80 BPM，4/4 | 48.00 秒 | G 大調，柔和鋼琴、豎琴與持續鋪底，帶 E 小調中段 |
| 拔蘿蔔 | Little Harvest | 96 BPM，4/4 | 40.00 秒 | D 大調，木琴領奏、指撥弦樂與低音，借用 Gm6 收束 |
| 莓果大豐收 | Berry Bounce | 110 BPM，4/4 | 34.91 秒 | F 大調，切分撥弦、鋼琴、刷奏及木琴中段 |
| 摘蘋果 | Orchard Waltz | 90 BPM，3/4 | 32.00 秒 | 降 E 大調，三拍子低音與和弦，鋼琴、豎琴和鐘琴對答 |
| 阿兔回家 | Starlit Journey | 104 BPM，4/4 | 36.92 秒 | E 大調，鋼琴與空靈鋪底，按遊戲狀態加入木琴、豎琴或鐘琴層 |

五首各有 16 小節。`scripts/music/` 保存原創樂譜及音色程式。離線渲染以微量時值、力度與聲像變化、分音衰減、微失諧弦振和立體聲房間反射塑造音色。循環末尾的尾音與反射延續到開頭。輸出為 32 kHz、16-bit 立體聲 FLAC。四首常規循環及 Starlit 全分軌混合為 −20 LUFS-I，Starlit 基礎版為 −21.5 LUFS-I。樂譜與音色均為程式合成，沒有使用樂器採樣或外部音訊服務。

```sh
npm run generate:bgm
npm run generate:bgm -- /private/tmp/motion-garden-bgm-render
```

需要 Node.js 及 FFmpeg。第一個命令更新遊戲資產，第二個命令可獨立重製以作檔案對比。離線混音才需要 FFmpeg，遊戲透過 Web Audio 播放預先渲染的音訊。來源與授權見 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md#audio-asset-provenance)。

## 阿兔回家的分層音樂

鋼琴與鋪底保留同一個 16 小節播放頭。三個分軌與底軌以同一個音訊時鐘、起點、循環長度和續播位置運行。連續接受三步加入木琴節奏，1.6 秒無新一步則淡出。第四十步用豎琴描繪小溪與木橋，第八十二步交接到鐘琴及較寬的鋪底。分軌改動在下一個可排程拍點開始淡入淡出，BPM 和當前樂句保持連續。既有的四個燈籠事件有雙音鐘琴提示，兩次過橋有木琴及豎琴提示。第 120 步切換到一段 5.34 秒的終曲，沿用掌聲與完成語音，語音會壓低樂句音量。

音樂只讀取回合已接受的踏步及其計時和階段事件。分軌的音量交接由 Web Audio 排程。場景與低效能模式共用同一組素材與播放方式。離場或重玩會停止聲源並銷毀場景的音訊管理器。試聽和主頁共用一個管理器，試聽檔案於選擇時才載入，關閉時釋放試聽專用的解碼快取。

## 替換曲目

一般曲目可用相同檔名和格式替換 `public/assets/audio/bgm/` 的資產，也可調整 `src/game/systems/bgmCatalog.ts` 的路徑及顯示資料。`registerBgm(id, url)` 可註冊任意瀏覽器可解碼的循環檔。分軌定義可在 `RabbitHomeMusic.ts` 替換，底軌與分軌須使用同樣的長度與音樂起點，並把 `beatsPerLoop` 設為整個循環的拍數。曲終可註冊 `loop: false`，事件音可用 `registerMusicCue` 接到同一個音樂頻道。試聽面板使用底軌呈現 Starlit Journey，遊戲中才會按狀態加入三個分軌。

## 驗證

```sh
npm run generate:bgm
npm run typecheck
npm test
npm run build
QA_URL=http://127.0.0.1:5194/ QA_OUTPUT=/private/tmp/motion-garden-bgm npm run qa:bgm
QA_URL=http://127.0.0.1:5182/ QA_OUTPUT=/private/tmp/motion-garden-voices npm run qa:voices
QA_URL=http://127.0.0.1:5183/ QA_OUTPUT=/private/tmp/motion-garden-supplementary-voices npm run qa:supplementary-voices
QA_URL=http://127.0.0.1:5182/ QA_OUTPUT=/private/tmp/motion-garden-audio npm run qa:audio
```

`qa:audio` 以 installed Chrome／Playwright 操作真實 DOM、AudioContext 與 BufferSource，量測輸出 PCM，以鍵盤連續拔取五棵蘿蔔並驗證時間到時只播放一次完成音效、實際莓果腳骨投影命中及明確標記的倒數完成 fixture。錄音及 BGM 的接口測試借用本次已授權音效作測試檔。結果與截圖由 `QA_OUTPUT` 輸出至倉庫外。最新實際結果見 [AGENTS.md](../AGENTS.md) 的本次交接記錄。

`qa:bgm` 在 Chrome 使用真實 AudioContext、FLAC 解碼和輸出 PCM，從未互動的主頁開始，檢查五首試聽、音量、開關、localStorage 遷移、視窗關閉和頁面隱藏。它使用原生 Q/E 與方向鍵操作完整 120 步流程，驗證四次點燈、兩次過橋、停步、拍點交接、暫停續播、終曲、語音閃避與換場清理。頁面隱藏使用明示的事件測試，實際瀏覽器解碼和 PCM 可驗證音訊輸出。音色聽感仍需耳聽評估。

2026-12-01 的 Chrome 158 生產版測試在 1512×982 通過 12 項，既有 `qa:audio` 通過 14 項，兩項均無瀏覽器錯誤或警告。120 步鍵盤旅程使用低效能模式。獨立重製的 11 個 FLAC 檔逐位元一致，八個循環檔的最大接縫相鄰取樣差為滿刻度的 0.34%。類型檢查、490 項單元測試及生產構建通過。

## Web Audio 參考

使用者互動解鎖、AudioContext.resume、短音 BufferSource 與分軌的音訊時鐘及偏移排程實作依據。[W3C Web Audio API](https://www.w3.org/TR/webaudio/#AudioBufferSourceNode) [MDN Web Audio best practices](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices) [MDN AudioContext.resume](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/resume) [MDN AudioBufferSourceNode](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode)

## Android 0.2.3 音樂連續性

拔蘿蔔的追蹤等待只呼叫 `stopTransientAudio()` 取消語音／音效，保留背景音樂時鐘；明確暫停與切到背景仍暫停全部。音訊快照新增播放速率、取樣率、原生時鐘、音樂位置及啟動／中斷計數。`npm run qa:audio-timing` 使用既有音樂驗證主執行緒阻塞、追蹤中斷與明確暫停的播放頭行為；不是小米實機音訊驗收。詳見[本輪檢查](android-performance.md#音樂)。
