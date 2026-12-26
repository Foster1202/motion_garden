# 共用核心與跨平台發布

## 原始碼邊界

`src/` 是唯一 TypeScript 遊戲原始碼，`public/` 是唯一執行資源來源。四款遊戲的規則、介面、MediaPipe 推理、兔子模型、圖片、配音、音樂和示範影片共用，不為任何平台複製另一套遊戲。Android 同步目錄及 Electron staging 只是忽略的構建產物，不可手動維護。

```mermaid
flowchart TD
  Core["src/ 共用遊戲、UI、姿勢辨識"] --> Ports["src/platform/ 平台適配"]
  Assets["public/ 共用本機資源"] --> Web["dist/web → Cloudflare"]
  Assets --> App["dist/app 共用離線構建"]
  Ports --> Web
  Ports --> App
  App --> Electron["desktop/ Electron → Mac DMG"]
  App --> Capacitor["android/ Capacitor → Android APK"]
  Electron -. "未來擴展" .-> Windows["Windows 安裝包"]
  Capacitor -. "未來擴展" .-> iOS["iOS Capacitor target"]
```

- `src/platform/PlatformAdapter.ts` 統一偵測 Web、Electron、Android、iOS，並提供 video-only 相機、資源路徑、全螢幕及生命週期介面。
- `src/platform/bootstrap.ts` 安裝平台外圍行為。原生 `motiongarden:native-pause` 轉為標準 `blur`，沿用遊戲既有暫停規則；恢復前仍由玩家按「繼續」，不自動開局或繼續計分。
- `src/platform/input/` 的觸屏操作重用同一套按鍵輸入，不直接改分數、回合或姿勢判定。
- `desktop/` 負責 Electron 本地安全協定、macOS 相機權限、視窗／選單與打包。遊戲 renderer 沒有 Node 權限，也沒有為平台新增可任意呼叫的 IPC。
- `android/` 負責 Android WebView 本地 HTTPS、相機權限、原生安全邊距／全螢幕和返回鍵。只允許本地 video 請求；不要求麥克風、相簿或儲存空間權限。

一般遊戲資源使用 Vite `BASE_URL`；姿勢模型及 WASM 經共用資源路徑介面載入。Mac 使用 `garden://game/`，Android 使用 `https://localhost/` 讀取包內檔案；不是遠端網站，也不需要本機開發伺服器。首次安裝構建工具需要網絡，安裝好的遊戲可離線執行。實體 USB 相機是否可見仍取決於作業系統及驅動。

## 開發與打包

建議使用 Node.js 22.19+。先執行 `npm ci`；已追蹤的模型／媒體可直接構建，`npm run sync:assets` 供重新同步必要資源。不要把未處理的本機收件素材當作構建依賴。

| 命令 | 結果 |
| --- | --- |
| `npm run dev` | 開發共用核心，預設 localhost:5173 |
| `npm run build` | `dist/web/`，保留 Cloudflare Vite 插件及 Worker 資產配置 |
| `npm run build:app` | `dist/app/`，Electron／Capacitor 共用的純靜態離線內容 |
| `npm run desktop:start` | 以 Electron 啟動共用離線內容 |
| `npm run desktop:installer` | Universal Mac DMG，Apple Silicon＋Intel |
| `npm run android:prepare` | 構建 `dist/app/` 並 `cap sync android` |
| `npm run android:apk` | 以固定發行簽名構建 APK，並執行原生 lint／簽名驗證 |
| `npm run qa:build-targets` | 先構建 Web、App 後，檢查輸出互不覆蓋及資源一致 |

Android 需要 JDK 21、SDK Platform 36、Build Tools 35.0.0（Gradle）及 36.0.0（驗簽）。構建前請先接受 Android SDK 許可。環境使用標準 `JAVA_HOME`／`ANDROID_HOME`（或 `ANDROID_SDK_ROOT`）；本機忽略的 `.tooling/` 只是維護者便利設定，CI 不依賴該目錄。原生構建直接使用固定 Gradle wrapper JAR，兼容 Unix／Windows 開發主機。macOS 安裝包需要 Mac 構建；本機相機、真實硬件及 Intel 實機驗收不能由單元測試代替。

兩種輸出目錄分開清理。等兩種構建完成後才執行 `npm run qa:build-targets`，逐一比對檔名與內容。只有網頁版包含 `wrangler.json` 和 `.assetsignore`。Cloudflare 的 `.wrangler/deploy/config.json` 只指向 `dist/web/wrangler.json`。開發服務忽略 Android／打包／工具生成物，並拒絕讀取 `.signing/` 和 `.tooling/`。

## 自動發行

既有 `.github/workflows/deploy-cloudflare.yml` 保持主分支推送及手動觸發的網頁部署。新增 `.github/workflows/release-installers.yml` 只接受版本標籤，不會因普通 commit 重複發布安裝包。

1. 把根目錄 `package.json` 的版本改為穩定的 `X.Y.Z`，並同步 lockfile。Android `versionName`、Capacitor User-Agent 和 Electron 版本均由這裡取得。
2. 測試並提交到 `main`，先推送程式碼。一般功能更新繼續走現有 Cloudflare 自動部署。
3. 推送同名版本標籤，例如版本為 `1.0.0` 時執行 `git tag v1.0.0`，再 `git push origin v1.0.0`。不要為已公開的版本重寫標籤；修正後發布新版本。
4. Actions 先核對標籤與 package 版本完全相同，執行類型／單元／Web／App 輸出隔離檢查；再分別於 Linux 與 macOS runner 構建 APK、Universal DMG。
5. 兩邊成功才建立同一個 draft Release，上傳兩個安裝包和 `SHA256SUMS`，最後公開並設為最新版。任何一邊失敗都不公開不完整的新版本。已公開的 Release 不會被重跑任務覆寫。

例如版本 `0.2.2` 的 Android code 為 `2002`。公式為 `major × 1,000,000 + minor × 1,000 + patch`，minor／patch 均須小於 1000，並受 Android code 上限限制。此流程只發布穩定 `vX.Y.Z`；不把 prerelease 或 build metadata 靜默映射為相同 code。

README 的下載按鈕使用 GitHub `releases/latest/download/` 與固定資產名稱，因此後續版本無須逐一改寫連結。完整版本與下載校驗值以 Releases 頁為準。

## 簽名與 Secrets

原始碼只包含環境變數名稱和構建配置，不提交簽名檔、密碼、Apple 證書或個人憑證。維護者須安全備份原始私鑰；CI Secrets 不作可取回的私鑰備份。

| GitHub repository Secret | 用途 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 固定 Android 發行 keystore 的 Base64 內容 |
| `ANDROID_KEYSTORE_PASSWORD` | keystore 密碼 |
| `ANDROID_KEY_ALIAS` | 發行 key alias |
| `ANDROID_KEY_PASSWORD` | 發行 key 密碼 |
| `CSC_LINK`、`CSC_KEY_PASSWORD` | 可選的 Apple Developer ID Application 憑證／密碼 |
| `APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID` | 可選的 Apple 公證帳戶配置 |

Android 缺少任何簽名 Secret 就停止構建，不會改用 debug key。CI 只在 runner 暫存目錄還原 keystore，權限設為 600，結束時清理；發布的 APK 只含公開簽名證書。沿用同一個 key 才能覆蓋更新既有安裝。

Mac 五項 Secrets 全部沒有時，產生 ad-hoc 簽名、未公證試用包，版本說明須明確標註。五項完整時才要求正式 Developer ID 簽名、hardened runtime 及 Apple 公證；若只配置部分或正式簽名失敗，構建直接失敗。倉庫目前沒有 Apple Developer ID 憑證，不能把試用包宣稱為 Apple 已公證。

`CLOUDFLARE_API_TOKEN` 及 `CLOUDFLARE_ACCOUNT_ID` 保持給原網頁工作流使用，安裝包工作流不使用它們。

## 未來 iOS／Windows

iOS 沿用同一 Capacitor 設定、`dist/app/` 及平台介面；之後新增 `@capacitor/ios`、Xcode target、相機使用說明及 Apple 簽名／商店流程，不複製遊戲。Windows 沿用 Electron `desktop/`、安全協定及同一 staging，只需新增對應安裝目標、Windows UI／簽名與實機驗證。這兩個平台尚未交付安裝包，不能視作已完成相容性驗收。
