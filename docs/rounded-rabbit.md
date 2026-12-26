# 圓潤版阿兔

2026-12-23：按提供的封面參考，把正式 3D 阿兔的肩部接回身體、略為提高肩關節，並加厚頭部、耳朵、手端和腳掌。

四個遊戲的 3D 角色使用兩個新衍生檔：

| 檔案 | 保留的動作系統 | 使用位置 |
| --- | --- | --- |
| `rabbit_rounded.glb` | V3 身體／腿和單段肩臂；19 根原名骨骼 | 拔蘿蔔、摘蘋果、阿兔回家 |
| `rabbit_berry_rounded.glb` | V2 分節手腳；19 根原名骨骼 | 莓果大豐收 |

肩關節上移 0.075、向內移 0.020 模型單位；前臂和手骨的世界 Rest 位置保留。圓潤肩部過渡固定於身體，與移動手臂根部重疊。上身略加寬、下腹略降低，減少細長腳踝的外觀。新腳掌使用連續凸曲面，沿高度插值保留原模型的蒙皮權重分布，腳底最低點不變。頭與臉部一起變形，耳朵與內耳一起加厚；莓果頭部整組提高至其他角色的相同基準。手掌握點重新從新末端曲面量取。

原始 `.blend`、V2、V3 和 `rabbit_carrot.glb` 不覆寫。`rabbitRig=v2` / `rabbitRig=v3` 仍可查看歷史模型。預先繪製的 Sprite 備用圖不在本次重建範圍。

## 即時材質與動作

2026-12-24 更新。兩個正式 GLB 沿用原來的網格與骨架。只對標有 `rounded-cover` 的角色套用 [RabbitClay](../src/game/3d/RabbitClay.ts)。載入時按靜姿頂點位置繪製腮紅、肚皮和接觸陰影。柔光與輪廓光跟隨曲面法線，回家路上逐漸轉為月光與屋內暖光。

[RabbitExpression](../src/game/3d/RabbitExpression.ts) 使用遊戲時鐘控制眨眼、呼吸、鼻尖、耳朵和尾巴。耳朵跟隨頭部轉動稍為滯後。這些動作只改動子網格，暫停時停止，系統開啟「減少動態效果」時停用。

- 拔蘿蔔在輔助彎腰時輕微抬頭，受原有肩臂避讓角度限制。腳下陰影隨移動和遠近縮放，切回 Sprite 時復位。正式鍵盤模式仍使用 Sprite。開發時可用 `?carrotGameSim=1` 測試 3D 拔取。
- 莓果與蘋果共用 [OrchardStride](../src/game/3d/OrchardStride.ts)。橫移步頻最高每秒 1.55 個左右循環。莓果在收腳門檻前淡出踏步，伸腳時由軀幹和雙臂平衡。蘋果保留採摘和持果手的姿勢，另一隻手隨步擺動。
- 回家時每隻腳獨立完成一步，另一側手臂前擺。背向行走的左右腳與按鍵及地面揚塵對應。角色放大時繪製區域向上延伸，腳底位置不變。

## 重建

```sh
npm run build:rabbit-rounded
npm run sync:assets
npm run typecheck
npm test
npm run build
```

`model/scripts/build_rounded_rabbit_glb.py` 只用 Python 標準庫，從保留的 GLB 生成新 GLB 和 `rabbit_rounded.report.json`；不需要 Blender。腳本重建變形後的法線、關節 inverse bind 和手掌中繼資料，並在輸出後驗證來源雜湊沒有改變。模型及 runtime 副本一併追蹤；報告記錄來源與輸出雜湊。同一來源的獨立重建須位元組一致。

## 驗證

`tests/RabbitRoundedRig.test.ts` 直接載入兩個新 GLB，檢查骨骼與末端 Rest、肩部連接、頭耳手腳飽滿度、腳底、手掌跟蹤與復位。側抬及前抬 0°／45°／90°搭配受限頭部轉動，使用實際頂點及射線檢查肩部連通和手臂／頭部避讓。這些是有界姿勢取樣，沒有聲稱涵蓋任意組合姿勢。

```sh
npm run dev -- --port 5199 --strictPort
QA_URL=http://127.0.0.1:5199/ QA_OUTPUT=/private/tmp/rounded-rabbit node scripts/qa-rounded-rabbit.mjs
```

對比圖由真實 Three.js / Chrome 繪製，包含正面站立、側抬、前抬及背面站立。另用四個遊戲原有瀏覽器套件驗證抓取、蘋果採摘／入籃、莓果碰樹和回家坐下。鏡頭套件使用合成 landmarks，不代表真人體感驗收。完整指令、結果和限制見根目錄 `AGENTS.md` 的本次交接。
