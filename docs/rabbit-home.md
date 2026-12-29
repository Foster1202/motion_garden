# 阿兔回家

阿兔走過森林小徑、小溪與木橋和星光歸途。預設走 120 步，可在設定改為 60 或 180 步。每走 30 步有鼓勵提示，停下 3 秒阿兔會坐下看風景，繼續踏步就會起身。全程不計時，休息時保留進度和已點亮的燈籠。

| 路程 | 四盞燈籠 | 進入溪畔 | 左橋 | 右橋 | 進入星光歸途 |
| --- | --- | --- | --- | --- | --- |
| 60 步 | 9、24、39、54 | 20 | 25 | 37 | 41 |
| 120 步 | 18、48、78、108 | 40 | 50 | 74 | 82 |
| 180 步 | 27、72、117、162 | 60 | 75 | 111 | 123 |

燈籠分佈在全程的 15%、40%、65%、90%。橋邊燈柱設在路牌對側的岸上。兩橋相隔全程的 20%。距離木橋 8 步時會提示方向。按一次方向鍵或輕輕向指定方向移一次，就能直接換路。由左橋換去右橋無需停在中間。換對路時，橋上的箭嘴和提示框會變綠。換路不計步，仍要踏步過橋。在橋前被攔下時，換好路後可放低雙腳，再用剛才那隻腳重試。

- `RabbitHomeRound` 管理路程、左右腳交替、換路、燈籠、關卡和抵達。
- `RabbitHomeInput` 共用 MediaPipe 模型、鏡頭、畫面及效能統計。鍵盤使用 `Q`／`E` 和方向鍵。開啟攝像頭期間也可按鍵，首次未能開啟可直接用鍵盤。已連接的鏡頭斷線會暫停遊戲，可原地重連或用按鍵繼續。暫停選單也可以重開已斷線的鏡頭。重連時重新校準站姿，保留步數、最後踏出的腳、燈籠、所在路線及過橋狀態。
- `HomeStepDetector` 用當次站立參考、時間式平滑和雙腳高低差辨識踏步，以未抬腿作為支撐檢查。可用腳踝或膝頭，兩套量測各自校準。踏步間隔使用輸入時間戳。失去追蹤、重新入鏡或轉換訊號後，先確認已站穩才接收下一步。鏡像換路以肩寬比例估算輕微重心移動。企穩後直接開始，校準動作不計步。
- `HomeJourneyView` 繪製森林的蝴蝶、溪畔飛鳥、落葉、螢火蟲和沿途景物，與共用 Three.js 兔子分層合成。到家時小屋開門亮燈，家人出來揮手。低效能模式降低渲染成本、鏡頭解像度和推理頻率。
- `HomeRiver` 以相同的彎曲河岸定位水面、木橋、路牌和岸邊植物。溪流從遠處漸現，延伸到畫面兩側以外。橋上提前換路會立即更新方向提示，阿兔先在欄杆內靠向所選方向，上岸後再平順移到該路。
- `RabbitHomeScene` 透過共用 `Overlay`、`GameIntroLayout` 和 `AudioManager` 管理示範、提示和休息畫面。粵語播放沿用安全、站立、失去追蹤、休息和完成錄音，可用 `AudioManager.registerVoice` 或 `home` 配音設定替換錄音。走路、關卡和抵達沿用遊戲音效。

## 場景圖片

`public/assets/rabbit_home/` 有四張 768×512 WebP，來自同一張 Codex ImageGen 圖集。以專案的 `berry_background.png` 作為色調、質地和樹形參考。四格分別為黃昏森林、青藍溪畔、靛藍星空及橡果屋封面。原圖等分裁切成四格後以 `cwebp -q 88 -m 6` 壓縮。內建工具未回傳可核對的 Images 2.6 API 變體識別碼。

生圖提示詞

> Create a production-ready scenic environment atlas for the existing indie game Motion Garden (soft rounded clay, satin pastel surfaces, simple large shapes like a gentle children's picture book rendered as miniature clay diorama), landscape 3:2, exact edge-to-edge 2x2 grid without gutters. Four equal independently cropped illustrations. Be exceptionally careful to align the horizon/vanishing point at x50%, y50% within the three environment panels. TOP LEFT: twilight forest path with dusty apricot sky glimpses and muted sage green distant wooded hills; flanking dark sage treetops build a welcoming tunnel, space in center. TOP RIGHT: dusk pale teal woodland beside a little creek, lilac clouds and cool aqua fog, broad grassy margins, no foreground water (that is animated separately). BOTTOM LEFT: indigo starlit forest with distant lilac hills, blue-green conifers, scattered small stars; warmly welcoming mood, no building (that is rendered separately). For all three scenic plates keep center clear, far layers silhouettes, lower half covered in simple flat grassy glade gradients without paths at all (path animated separately). Saturated enough to distinguish, subtly textured, soft gradients, no hard lineart, softly-lit, reminiscent of a cozy community garden. Use the supplied existing daylight orchard strictly as the soft matte illustration/texture and tree-shape style reference. BOTTOM RIGHT: a separate full artwork as a cozy miniature cover for the same game, featuring a golden-window acorn cottage with sage green scalloped roof in a moonlit clearing, pastel clay wildflowers, winding butter-colored path, teal fern fringe, lanterns. No rabbit or people anywhere, no typography, no words, no numbers, no UI, no dividers, no watermarks. Treat each quadrant as a complete image with exact 50% divisions.

## 驗證方式

```sh
npm run typecheck
npm test
npm run build
QA_URL=http://127.0.0.1:5173/ npm run qa:rabbit-home
```

預設鍵盤測試會走完 120 步，再於 640×360 低效能模式確認 180 步設定及攝像頭拒絕授權後的鍵盤操作。要測試全部三條路程，在開發伺服器執行以下指令。

```sh
QA_CAMERA=1 QA_LONG=1 QA_URL=http://127.0.0.1:5173/ npm run qa:rabbit-home
```

`QA_CAMERA=1` 加測合成關鍵點的直接開局、60 步完整路程、右橋前斷線及重連失敗後再試、暫停中重開鏡頭，以及兩座橋前被攔下後用原腳重試。`QA_LONG=1` 加測 180 步完整路程和減少動態效果。

真人舒適踏步的抬腳幅度、站位、不同鏡頭高度與遮擋及兒童和長者的可用性，需在目標裝置上驗證。
