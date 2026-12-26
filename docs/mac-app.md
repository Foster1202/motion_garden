# Mac 本地應用

2026-12-26，本機整合試用版，已合併 GitHub 至 `cf4530a`：兔子黏土材質／自然動作、回家河流／植物、選單字體、四段介紹影片及設置焦點修復。保留備用 Blender 模型及已提交的 V1 測試夾具。遊戲核心仍為原有 Vite／Phaser／Three.js／MediaPipe；Mac 外殼獨立位於 `desktop/`，未把 Electron API 加入遊戲程式，方便日後另用 Capacitor 適配 Android。

## 開啟

在 Finder 雙擊 `release/mac-arm64/動態花園.app`。不需要啟動 Vite、瀏覽器或其他伺服器。可以把整個 `.app` 複製到自己的「應用程式」資料夾，或保留在目前位置使用。

- 選單「顯示 → 進入／離開全螢幕」切換原生全螢幕；`Command-Q` 結束應用。
- 開啟相機前仍需按遊戲內的「開啟鏡頭」。首次實體相機使用需由玩家同意 macOS 權限，啟動應用時不要求相機。
- 如曾拒絕，可用選單「動態花園 → 相機權限設定…」前往系統設定。更改後重新啟動應用再試。
- 本版沿用遊戲的預設攝像頭選擇。實體內置／USB 攝像頭、不同裝置選擇和真人動作仍需實機驗收。
- 設置保存於應用自己的資料目錄，與 Chrome／網頁版分開。關閉遊戲視窗會銷毀該視窗及攝像頭；Mac 關窗後可從 Dock 重新開啟。暫停沿用原有保留已授權 stream 的行為。

目前只產生 **Apple Silicon / arm64** 版本。包內最低系統版本為 macOS 13，實際驗證環境為本機 macOS 27.3.1。Intel Mac、Windows 和安卓本次未打包或驗證。

此包採本機 ad-hoc 簽名，未做 Developer ID 簽名或 Apple 公證；先供本機試用，正式對外分發另行處理。

## 開發和重建

```sh
npm ci
npm run desktop:start
npm run desktop:mac
QA_OUTPUT=/private/tmp/motion-garden-mac npm run qa:desktop-app
```

`desktop:runtime` 使用 Electron 的安裝器取得鎖定版本；已有正確版本會直接結束。`desktop:prepare` 先執行 `desktop:build`（Vite `--mode desktop`，只產生離線靜態資源，不啟用 Cloudflare 插件），再把 `dist/`、桌面外殼和專案許可文件複製至 `.desktop-stage/`，產生不含 npm 依賴的最小應用描述。`desktop:mac` 用 electron-builder 產生 `.app`。`.desktop-stage/`、`release/` 都是忽略的本地生成物，不能當作已上傳的原始碼。

網頁 `npm run build`、`preview` 及 `deploy` 保留上游 Cloudflare Workers 流程；本次沒有執行部署。網頁與桌面構建共用 `dist/`，切換目標後需重新執行對應構建。

圖標沿用 `public/favicon.svg`，`node scripts/create-desktop-icon.mjs` 可用安裝的 Chrome、`sips` 和 `iconutil` 重建 `desktop/icon.icns`。日常打包不需重新產生圖標。

## 資源和平台邊界

應用使用本地 `garden://game/` 協定讀取包內資源，沒有本地 HTTP 伺服器或遠端網頁。協定為 secure／standard，支援 fetch、WASM、影片 Range 及音訊。模型、WASM、圖片、音訊和示範影片都在包內。

Renderer 啟用 sandbox／context isolation，沒有 Node integration、preload 或 renderer IPC 能力。桌面層拒絕外部導覽、新視窗、webview 和遠端請求，只向遊戲自己的主視窗授予 video 攝像頭權限；麥克風不授權。HTML CSP 允許本地 WASM，沒有 `unsafe-eval`。

MediaPipe SDK 曾嘗試連線至其可選 log 端點；CSP 與桌面網路邊界會阻止該外連。原生 QA 也刻意發出一個外部 fetch 驗證被拒。這些被拒記錄列為診斷，不能誤認作遊戲需要網路。

## 驗證範圍與限制

`tests/DesktopResources.test.ts` 驗證本地來源、路徑穿越／符號連結、MIME、HEAD、Range、CSP 和僅 video 的相機政策。整合版原生 QA 的 20 項檢查使用實際打包 `.app`，覆蓋四個遊戲的鍵盤入口／返回、設定保存、音視頻解碼、兩套 GLB、本地真實 MediaPipe 推理、退出鏡頭時釋放 track、拒絕麥克風、阻止外連和原生全螢幕。

自動化使用 Chromium 虛擬攝像頭，專用旗標只在此時跳過實體 macOS TCC 申請。它不驗證真人動作、實體相機或系統授權提示。首次真人試用需由玩家在 macOS 上自行允許相機。

整合後完整單元測試 533/533 通過；V1 比較模型改用已提交的 `tests/fixtures/rabbit_realtime_v1.glb`，不再依賴忽略的本機備份。新增工具的 `npm audit` 亦有開發依賴告警（包含既存 Vite 和打包工具間接依賴）；未進行跨範圍的強制升級。打包設定明確排除 `node_modules`，原生 QA 直接檢查 ASAR 內容，並比對全部 45 段配音及四段示範影片及三個選單字體與來源檔完全一致。這修正了早期包仍由打包器自動帶入多餘 npm 套件的問題。公開分發前仍需處理工具鏈／授權審查、正式簽名與公證。

本次依使用者要求只交付本地版本，不推送 GitHub。驗證結果和證據見 `AGENTS.md` 本次交接。
