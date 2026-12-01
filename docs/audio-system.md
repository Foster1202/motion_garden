# 遊戲音效、粵語配音與原創 BGM

更新於 2026-12-01。

## 使用方式

首頁「設置」可獨立開關及調校音效、語音與 BGM。三項預設開啟，音效 60%、語音 80%、BGM 25%。儲存後即時套用並保留到下次開啟。取消會放棄當次修改，恢復預設需按儲存才生效。舊版 localStorage 會補齊 BGM 欄位，保留已有音效與語音設定。

在「設置」選「BGM 音樂試聽」可播放、暫停或切換五首曲目。暫停後播放同一首會續播。試聽音量只在該視窗生效，即使遊戲 BGM 已關閉仍可試聽。關閉視窗會停止試聽，並依已儲存的設定播放主頁音樂。初次開啟遊戲須先按鍵或點擊以啟用瀏覽器音訊。

五個音效包含四個原創短音，以及 2.8 秒的真人歡呼伴掌聲完成提示。完成提示使用 jessepash 的 CC0 錄音，經裁剪、頻率處理、淡入淡出及峰值限制。來源、檔案規格與數位響度列於音效授權文檔。遊戲收錄使用者提供的十四段粵語配音。[音效授權文檔](../THIRD_PARTY_NOTICES.md#audio-asset-provenance)

## 管理與事件

每個場景持有一個 `AudioManager`。建立時預載及解碼五個音效 WAV、該遊戲的配音及場景音樂，首次可信任的 pointer／keyboard 互動會恢復 AudioContext。場景切換後可沿用瀏覽器已授予的使用者互動資格，後續互動亦可重試恢復。尚未完成解碼或解鎖的短音事件直接略過。`preload()` 可等待解碼完成，並重試先前載入失敗的音效。

UI 按鈕在 `#game-ui` 內共用 capture click listener，滑鼠及鍵盤啟動均只觸發一次。拔蘿蔔在每棵首次 GRABBED 播放抓握音，Sprite 在實際 pull 回調播放收穫音，正式 3D 在 SUCCESS 轉換播放收穫音。每棵分數標記防止重入或回退重播。拔蘿蔔的初次引導等待玩家選好輸入模式、完成相機動作設定及穩定參考後播放。明確繼續／重設輸入會按當前步驟重新引導。莓果只在 `BerryKickRound` 確認目標樹命中並加三分時播放一次收集音。開局對話框以文字解釋隨機目標，原先提到兩邊都可收集的錄音保留作存檔。成功鼓勵保留正在播放的配音，與上一段成功語音至少相隔8秒。兩個遊戲在唯一完成入口清理先前聲源並播放各自的完成配音及共同掌聲。

同一音效 45ms 內去重，UI 按鈕為 80ms。每次播放使用獨立 BufferSource，最多六個短音同時播放。達上限時停止最早的短音。輸出經各頻道 gain、master gain 及 compressor 到 destination。

`pause()` 先停止短音及配音，保存 BGM 位置。明確按「暫停」或 Esc 後會播放休息提示，繼續時立即取消。離開視窗／頁面隱藏引起的自動暫停會保持安靜。`resume()` 從該位置恢復選定 BGM。暫停畫面按鈕仍可提供按鍵音。普通 tracking loss 亦暫停 Carrot 音頻，可靠動作恢復後繼續。頁面隱藏停止播放，顯示時只有未被場景暫停的 BGM 可以恢復。完成畫面的輸入停止保留完成提示。退出或重新開始會 `destroy()`，中止 fetch、使待播工作失效、停止聲源、斷開節點、清空快取與註冊，並關閉該 AudioContext。

載入／解碼失敗及不支援 Web Audio 的環境會安全略過播放。`snapshot()` 提供解鎖狀態、頻道音量、活躍聲源、累計短音次數及有界錯誤摘要，供既有場景 debug snapshot 與 QA 使用。

## 收錄的粵語錄音

原始 M4A 保留於 `assets/audio-sources/`。以下文案依使用者提供的檔名記錄，聲音處理只調整音頻訊號。`assets/audio-sources/voice-processing.json` 記錄每段原檔／輸出雜湊、裁剪位置、響度與處理參數。

| 遊戲事件 | 原始錄音檔名 | Runtime 檔名 |
| --- | --- | --- |
| 蘿蔔開始引導 | `慢慢踎低 幫阿兔捉住蘿蔔.m4a` | `carrot-ready.wav` |
| 蘿蔔捉穩／起身 | `捉實啦 慢慢企返起身.m4a` | `carrot-grabbed.wav` |
| 蘿蔔成功拔出 | `成功抆到蘿蔔好叻呀.m4a` | `carrot-success.wav` |
| 蘿蔔五棵完成 | `完成啦.m4a` | `carrot-complete.wav` |
| 莓果原開局玩法（存檔） | `左右兩邊都可以！慢慢伸腳掂下樹幹，再收返隻腳.m4a` | `berry-ready.wav` |
| 莓果收集鼓勵 | `好叻呀！莓果跌落嚟喇.m4a` | `berry-success.wav` |
| 莓果限時完成 | `挑戰完成.m4a` | `berry-complete.wav` |
| 兩個遊戲的安全提示 | `請保持地面清爽旁邊最好有穩固嘅凳.m4a` | `safety.wav` |
| 自然站立動作設定 | `自然企直雙手放鬆保持一陣.m4a` | `calibration-standing.wav` |
| 舒服淺屈膝動作設定 | `舒服咁輕輕踎低唔使夾硬嚟.m4a` | `calibration-bend.wav` |
| 持續未能追蹤人物 | `我睇唔清楚你企返鏡頭中間少少.m4a` | `tracking-lost.wav` |
| 明確暫停／休息 | `休息一陣先準備好再繼續.m4a` | `rest.wav` |
| 動作未保持足夠／設定失敗 | `慢慢嚟，準備好再試一次.m4a` | `retry.wav` |
| 入籃後下一棵蘿蔔 | `下一棵蘿蔔準備好啦.m4a` | `next-carrot.wav` |

安全提示在各遊戲的輸入選擇／介紹畫面播放一次。蘿蔔的站立及屈膝動作設定按階段播放，連續取樣狀態切換共用同一階段，階段改變就取消舊提示。動作保持失敗／設定失敗會有重試提示，至少相隔8秒。非最後一棵入籃後會等候成功語音結束再說下一棵，玩家開始新一輪屈膝就取消尚未播放或仍在播放的下一棵提示。暫停、切換輸入、重新進入動作設定或失去追蹤時，會清除先前的遊戲重試／下一棵待播提示。

相機模式真正丟失人物持續1.5秒才播放追蹤提醒，每次丟失只提醒一次，兩次至少相隔15秒。人物恢復時取消這句，單純等待校準或自然站立參考不會當成人物丟失。鍵盤模式沿用活動配音。

`好叻呀.m4a` 保留作備選，兩個成功錄音已包含相同鼓勵詞。錄音由使用者於2026-11-20提供並指示用於專案。配音期間 SFX 乘以0.35、BGM乘以0.3，結束或取消後平滑恢復。明確暫停、失去追蹤、切換輸入、退出及重新開始都會取消當時的配音，新的遊戲事件才會播放下一句。

```sh
npm run prepare:voices
```

此命令需要 Python3 與 FFmpeg，根據原始錄音重製 `public/assets/audio/voice/` 並更新處理紀錄。實際裁剪、音量與噪音測量以紀錄檔為準。

## 可補錄的語句

兩個遊戲的收穫及輔助提示均有配音。鏡頭啟動失敗仍以文字提供恢復方法，可補錄「鏡頭暫時未能開啟，可以揀鍵盤試玩。」以補上這項提示。

## 加入配音

將自己的錄音加入 `public/assets/audio/voice/`，在對應場景持有的 AudioManager 註冊。`registerVoice()` 回傳的 Promise 在載入嘗試完成後結束，錯誤可由 snapshot 查閱。拔蘿蔔 ready／grabbed 及兩個遊戲的 success／complete 事件由場景呼叫，其餘 ID 可用於後續說明事件。錄音應在事件發生前完成註冊，並在使用者選擇輸入模式／開始說明時播放 ready。

```ts
const audio = new AudioManager('carrot');
await audio.registerVoice('ready', `${import.meta.env.BASE_URL}assets/audio/voice/ready.wav`);
await audio.registerVoice('grabbed', `${import.meta.env.BASE_URL}assets/audio/voice/grabbed.wav`);
audio.setVolume('voice', 0.8);
// Run this handler from the user's start/instructions control.
async function playInstructions() {
  await audio.unlock();
  audio.playVoice('ready');
}
```

`VoiceId` 包含 `ready`、`bend`、`grabbed`、`stand`、`success`、`retry`、`complete`，以及 `safety`、`calibrationStanding`、`calibrationBend`、`trackingLost`、`rest`、`nextRound`。每次 `playVoice()` 取代上一句，包括仍在載入的一句。替換同一 ID 的錄音會取消舊待播句子。`stopVoice()` 可立即停止說明。暫停後舊說明會被取消，需要由新的說明事件明確播放。配音播放期間 BGM 降至其設定音量的30%、音效降至35%，配音結束／取消後平滑恢復。

`playVoice(id, { interrupt: false, cooldownMs: 8000 })` 用於短鼓勵，保留正在播放或等候載入的說明，並按該ID上次實際開始的時間限制重播。被略過的鼓勵會由下一次新的事件再嘗試。`playVoice()` 回傳是否接受當次請求，載入／解碼仍以非同步完成。`allowWhilePaused: true` 只供休息、動作設定及追蹤提示跨過遊戲的邏輯暫停，仍受頁面可見性、靜音及語音開關限制。`stopVoice(id)` 可只取消該句，保留已切換的新提示。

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

`qa:audio` 以 installed Chrome／Playwright 操作真實 DOM、AudioContext 與 BufferSource，量測輸出 PCM，執行完整五棵鍵盤遊戲、實際莓果腳骨投影命中及明確標記的倒數完成 fixture。錄音及 BGM 的接口測試借用本次已授權音效作測試檔。結果與截圖由 `QA_OUTPUT` 輸出至倉庫外。最新實際結果見 [AGENTS.md](../AGENTS.md) 的本次交接記錄。

`qa:bgm` 在 Chrome 使用真實 AudioContext、FLAC 解碼和輸出 PCM，從未互動的主頁開始，檢查五首試聽、音量、開關、localStorage 遷移、視窗關閉和頁面隱藏。它使用原生 Q/E 與方向鍵操作完整 120 步流程，驗證四次點燈、兩次過橋、停步、拍點交接、暫停續播、終曲、語音閃避與換場清理。頁面隱藏使用明示的事件測試，實際瀏覽器解碼和 PCM 可驗證音訊輸出。音色聽感仍需耳聽評估。

2026-12-01 的 Chrome 158 生產版測試在 1512×982 通過 12 項，既有 `qa:audio` 通過 14 項，兩項均無瀏覽器錯誤或警告。120 步鍵盤旅程使用低效能模式。獨立重製的 11 個 FLAC 檔逐位元一致，八個循環檔的最大接縫相鄰取樣差為滿刻度的 0.34%。類型檢查、490 項單元測試及生產構建通過。

## Web Audio 參考

使用者互動解鎖、AudioContext.resume、短音 BufferSource 與分軌的音訊時鐘及偏移排程實作依據。[W3C Web Audio API](https://www.w3.org/TR/webaudio/#AudioBufferSourceNode) [MDN Web Audio best practices](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices) [MDN AudioContext.resume](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/resume) [MDN AudioBufferSourceNode](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode)
