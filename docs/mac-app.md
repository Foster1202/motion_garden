# Mac 安裝包與本地應用

2026-12-26，Universal 試用安裝包，遊戲已合併 GitHub 至 `cf4530a`：兔子黏土材質／自然動作、回家河流／植物、選單字體、四段介紹影片及設置焦點修復。保留備用 Blender 模型及已提交的 V1 測試夾具。遊戲核心仍為原有 Vite／Phaser／Three.js／MediaPipe；Mac 外殼獨立位於 `desktop/`，未把 Electron API 加入遊戲程式，桌面外殼與安卓外殼共用相同遊戲核心。

## 下載與安裝

使用 [README 的 Mac 下載入口](../README.md)取得 `Motion-Garden-mac-universal.dmg`，無須下載整個原始碼資料夾或安裝 Node.js。

1. 雙擊 `.dmg`，把「動態花園」拖到旁邊的 `Applications`。
2. 複製完成後退出安裝盤，在「應用程式」開啟「動態花園」。
3. 選擇遊戲並按「開啟鏡頭」，由玩家在 macOS 提示中允許相機。

下載版適用於 **Intel（x86_64）或 Apple Silicon（M1 或更新）／macOS 13 或以上**，同一個 Universal 安裝包包含兩種架構。安裝盤不需要管理員安裝腳本，也不修改系統設定。

目前未提供 Apple 發行憑證的試用包採 ad-hoc 簽名，**尚未 Developer ID 簽名或 Apple 公證**。Release 的簽名狀態以該次發行記錄為準。從網路下載後 macOS 可能阻止首次開啟；這與本機包的簽名完整性驗證不同。只在確認來自本專案 Release 並信任來源時，按照 [Apple 的開啟說明](https://support.apple.com/en-hk/102445)，在「系統設定 → 私隱與保安」查看該應用的提示。受管理的 Mac 可能仍不允許開啟。一般對外正式發行仍需 Developer ID 及 Apple 公證。

後續更新先結束正在執行的遊戲，再用新版取代「應用程式」內的同名應用。設置另存於應用資料目錄；取代應用不需要刪除設置。

## 本地開啟

在 Finder 雙擊 `release/mac-arm64/動態花園.app`。不需要啟動 Vite、瀏覽器或其他伺服器。可以把整個 `.app` 複製到自己的「應用程式」資料夾，或保留在目前位置使用。

- 選單「顯示 → 進入／離開全螢幕」切換原生全螢幕；`Command-Q` 結束應用。
- 開啟相機前仍需按遊戲內的「開啟鏡頭」。首次實體相機使用需由玩家同意 macOS 權限，啟動應用時不要求相機。
- 如曾拒絕，可用選單「動態花園 → 相機權限設定…」前往系統設定。更改後重新啟動應用再試。
- 本版沿用遊戲的預設攝像頭選擇。實體內置／USB 攝像頭、不同裝置選擇和真人動作仍需實機驗收。
- 設置保存於應用自己的資料目錄，與 Chrome／網頁版分開。關閉遊戲視窗會銷毀該視窗及攝像頭；Mac 關窗後可從 Dock 重新開啟。暫停沿用原有保留已授權 stream 的行為。

`desktop:mac` 的本地快速構建仍為 **Apple Silicon / arm64**；下載用的 `desktop:installer` 則為 **Universal（arm64 + x86_64）**。兩者最低系統版本為 macOS 13。原生運行測試使用本機 Apple Silicon／macOS 27.3.1；Intel 只驗證包內架構，未在 Intel 實體機運行。Windows 本次未打包或驗證；安卓版本另見 README 的對應入口。

安裝包和本機應用使用相同遊戲資料與權限設計；下載版的首次開啟限制見上方說明。

## 開發和重建

```sh
npm ci
npm run desktop:start
npm run desktop:mac
npm run desktop:installer
QA_NATIVE=1 QA_OUTPUT=/private/tmp/motion-garden-installer npm run qa:mac-installer
QA_OUTPUT=/private/tmp/motion-garden-mac npm run qa:desktop-app
```

`desktop:runtime` 使用 Electron 的安裝器取得鎖定版本；已有正確版本會直接結束。`desktop:prepare` 先執行 `build:app`（`desktop:build` 保留為相容別名；只產生離線靜態資源，不啟用 Cloudflare 插件），再把 `dist/app/`、桌面外殼和專案許可文件複製至 `.desktop-stage/`，產生不含 npm 依賴的最小應用描述。`desktop:mac` 用 electron-builder 產生 `.app`；`desktop:installer` 使用獨立的 `desktop/installer.cjs`，輸出 `release/installers/Motion-Garden-mac-universal.dmg` 及自己的 Universal `.app`，下載並合併對應的 Intel／Apple Silicon Electron runtime，保留原本 `release/mac-arm64/` 的本地版本。打包指令不會自行發布；Release 另行上傳安裝盤。`.desktop-stage/`、`release/` 都是忽略的本地生成物，不能當作已上傳的原始碼。

網頁 `npm run build`、`preview` 及 `deploy` 保留上游 Cloudflare Workers 流程；本次沒有執行部署。網頁輸出到 `dist/web/`，Mac／安卓共用原生輸出 `dist/app/`；桌面 staging 仍將離線資源放在包內 `dist/`，不載入遠端網頁。

## CI 正式簽名與公證

Universal 安裝盤由 `desktop/installer.cjs` 控制。沒有下列 Apple 憑證時，仍可建立 ad-hoc 試用包；一般使用者的首次開啟限制見上方。正式簽名只在以下五項環境變數全部齊備時啟用：

| GitHub Actions Secret／環境變數 | 用途 |
| --- | --- |
| `CSC_LINK` | 匯出的 Developer ID Application `.p12` 憑證，CI 建議存為 Base64 |
| `CSC_KEY_PASSWORD` | `.p12` 密碼 |
| `APPLE_ID` | Apple 公證帳戶 |
| `APPLE_APP_SPECIFIC_PASSWORD` | 該帳戶的 app-specific password |
| `APPLE_TEAM_ID` | Developer Team ID |

把值存入 GitHub Repository Secrets，工作流程只在 Mac 構建步驟注入。不要提交憑證、密碼、`.p12` 或把實際值寫入命令列／日誌。任何一項已填、其他項缺漏都會中止構建，只列出缺少的變數名稱；不會悄悄產生未公證包。

五項齊備時，安裝設定移除繼承的 ad-hoc `identity: '-'`，讓 electron-builder 選擇提供的 Developer ID 憑證，要求簽名成功並啟用 hardened runtime、Apple 公證及 DMG 簽名。`desktop/entitlements.mac.plist` 及 `desktop/entitlements.mac.inherit.plist` 保留 Electron JIT／WASM 及相機權限，不加入麥克風權限。憑證或公證失敗會中止，不能當作正式安裝包發布。依據已鎖定的 electron-builder 版本與 [Mac 簽名設定](https://www.electron.build/mac/)。

GitHub Actions 的 Mac job 可使用 `macos-15`、Node.js 22、`npm ci`、`npm run desktop:installer`；指令會先構建同一套離線遊戲，再合併 Intel／Apple Silicon Electron。下載的 Electron runtime 留在 runner 快取，不放入 Git。`npm run desktop:mac` 仍維持本機 arm64 快速構建，不讀取這套安裝盤的正式簽名設定。

正式簽名的 job 在構建後執行：

```sh
QA_REQUIRE_NOTARIZED=1 QA_NATIVE=1 npm run qa:mac-installer
```

`QA_REQUIRE_NOTARIZED=1` 額外要求憑證簽名、Gatekeeper assessment 和 stapled 公證票據全部通過；這個 QA 步驟不需要再注入密碼。未提供 Apple Secrets 的試用 job 省略該旗標，仍會檢查簽名完整性、架構及離線遊戲。首次本機相機授權與真人動作仍由玩家實測。

本次只完成兩種設定及所有部分憑證組合的檢查；因本機沒有 Apple 發行憑證，**Developer ID／Apple 公證的實際路徑尚未驗證**。不能把 ad-hoc 包的通過結果當作 Apple 公證完成。

圖標沿用 `public/favicon.svg`，`node scripts/create-desktop-icon.mjs` 可用安裝的 Chrome、`sips` 和 `iconutil` 重建 `desktop/icon.icns`。日常打包不需重新產生圖標。

## 資源和平台邊界

應用使用本地 `garden://game/` 協定讀取包內資源，沒有本地 HTTP 伺服器或遠端網頁。協定為 secure／standard，支援 fetch、WASM、影片 Range 及音訊。模型、WASM、圖片、音訊和示範影片都在包內。

Renderer 啟用 sandbox／context isolation，沒有 Node integration、preload 或 renderer IPC 能力。桌面層拒絕外部導覽、新視窗、webview 和遠端請求，只向遊戲自己的主視窗授予 video 攝像頭權限；麥克風不授權。HTML CSP 允許本地 WASM，沒有 `unsafe-eval`。

MediaPipe SDK 曾嘗試連線至其可選 log 端點；CSP 與桌面網路邊界會阻止該外連。原生 QA 也刻意發出一個外部 fetch 驗證被拒。這些被拒記錄列為診斷，不能誤認作遊戲需要網路。

## 驗證範圍與限制

`npm run qa:mac-installer` 驗證 DMG 完整性、唯讀掛載、`Applications` 連結、包內簽名、版本／arm64 與 x86_64／最低系統、相機用途及授權文件，最後退出安裝盤。加上 `QA_NATIVE=1` 會直接從唯讀安裝盤啟動遊戲並執行原生 QA。2026-12-26 本次 DMG 的 6 項安裝盤檢查及唯讀盤內 20 項原生遊戲檢查全部通過，errors 為空；主程式與 Electron Framework 均包含 `x86_64` 和 `arm64`。本次跨平台版本證據位於 `/private/tmp/mg-cross-dmg/`，詳見 `AGENTS.md` 本次交接。

`tests/DesktopResources.test.ts` 驗證本地來源、路徑穿越／符號連結、MIME、HEAD、Range、CSP 和僅 video 的相機政策。整合版原生 QA 的 20 項檢查使用實際打包 `.app`，覆蓋四個遊戲的鍵盤入口／返回、設定保存、音視頻解碼、兩套 GLB、本地真實 MediaPipe 推理、退出鏡頭時釋放 track、拒絕麥克風、阻止外連和原生全螢幕。

自動化使用 Chromium 虛擬攝像頭，專用旗標只在此時跳過實體 macOS TCC 申請。它不驗證真人動作、實體相機或系統授權提示。首次真人試用需由玩家在 macOS 上自行允許相機。

前一輪 GitHub 整合的完整單元測試為 533/533 通過；本次發行的完整測試結果以 `AGENTS.md` 本次交接為準。V1 比較模型改用已提交的 `tests/fixtures/rabbit_realtime_v1.glb`，不再依賴忽略的本機備份。新增工具的 `npm audit` 亦有開發依賴告警（包含既存 Vite 和打包工具間接依賴）；未進行跨範圍的強制升級。打包設定明確排除 `node_modules`，原生 QA 直接檢查 ASAR 內容，並比對全部 45 段配音及四段示範影片及三個選單字體與來源檔完全一致。這修正了早期包仍由打包器自動帶入多餘 npm 套件的問題。公開分發前仍需處理工具鏈／授權審查、正式簽名與公證。

安裝包以 GitHub Release 附件交付；`release/` 保留為忽略的本機產物，二進位檔不放入 Git 原始碼歷史。驗證及實際發布結果見 `AGENTS.md` 本次交接。
