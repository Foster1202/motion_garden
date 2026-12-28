# Android 平板安裝版

Android 版沿用 Mac／網頁版同一套四遊戲、3D 角色、配音、影片及 MediaPipe 資源，以 Capacitor 8.7.2 包成本機應用。點擊圖標便進入遊戲，不用另開瀏覽器，也不用連接開發伺服器。

[Android 0.2.3 已發布](https://github.com/Foster1202/motion_garden/releases/tag/android-v0.2.3)，加入 Worker 辨識、保留畫質的 30 FPS 3D 繪製與音樂連續性修正。請[下載新版 APK](https://github.com/Foster1202/motion_garden/releases/download/android-v0.2.3/Motion-Garden-Android.apk)直接覆蓋安裝，詳見[流暢度與音樂檢查](android-performance.md)。此為 Android 專用 Release，Mac 下載維持原有版本。

## 支援範圍

- 同一個 APK 可供相容的 Android 裝置安裝，沒有綁定個別小米平板。最低 Android 7（API 24）；本次重點適配的系統為 Android 12（API 31）／MIUI Pad Global 13.1.4。
- 請先更新 **Android System WebView 至 108 或更新版本**，建議使用裝置可用的最新版。過舊時會顯示原生更新提示。遊戲使用的版面與 JavaScript 功能高於 Capacitor 的最低 WebView 要求。
- 橫向使用，平板可轉向另一邊橫放；原有 16:9 畫面在 16:10 等比例螢幕保留留邊。上滑可暫時顯示系統導覽列。安全留邊由原生 insets 處理，避免舊 WebView 的 CSS safe-area 值有誤或注入時機問題。
- 需要支援 WebGL 2 的圖形硬件。硬件較慢時，可從「設置」開啟原有低效能模式。沒有為所有 Android 裝置的速度或相機相容性作保證。
- 攝像頭模式需要可被 Android System WebView 偵測到的相機。內置前置相機優先；USB 攝像頭是否可用取決於平板、Android 驅動及 WebView 暴露的視訊裝置。外接相機不保證即插即用。

## 觸屏操作

Android 按「開始遊戲」後，畫面兩側會顯示對應遊戲的按鈕：拔蘿蔔為屈膝／站立，莓果和蘋果為左右移動／左右腳或手，回家為換路／左右踏步。按住操作、放開還原；暫停、切到背景及離開遊戲會釋放按住狀態。也可以連接實體鍵盤。可同時用鏡頭控制。

## 安裝與更新

1. 在 README 點擊 Android APK 的下載連結，或把同一個 APK 複製到平板。
2. 開啟下載的 APK；按系統提示，暫時允許目前使用的瀏覽器／檔案管理器「安裝未知來源應用」。安裝後可關閉該權限。
3. 開啟「動態花園」。按遊戲內的「開啟鏡頭」後，才會出現 Android 相機權限提示。毋須授予麥克風或儲存空間權限。
4. 日後下載新版 APK，直接安裝覆蓋原版，保留原有設定。請勿先解除安裝；解除安裝會刪除應用資料。開發者必須沿用相同應用 ID 與簽名金鑰。

若拒絕了相機，可在系統「設定 → 應用 → 動態花園 → 權限」重新允許。MIUI 的介面名稱可能略有差異。切換應用、鎖屏或按返回鍵，遊戲會沿用原有暫停流程；回來後按「繼續」。若系統已終止整個應用，當局路程／分數不會持久保存。

Android 返回鍵在遊戲中開啟暫停，暫停或介紹對話框可返回主頁，設定對話框則取消關閉。在主頁按返回會把應用移到背景。

## 本機資源與權限

應用只載入 APK 內的 `https://localhost/` 本地安全來源。`capacitor.config.ts` 沒有遠端 `server.url` 或額外導覽白名單；原生 WebView 保留 Capacitor 的本地資源路由，阻止外部網絡請求及導覽，關閉混合內容、檔案／content URL 存取、檔案選擇及地理定位。發行版關閉 WebView 遠端除錯；debug 構建可供本機模擬器檢查。較舊 WebView 的 Capacitor inline bridge 使用每個 client 唯一的 CSP nonce，遊戲本身仍使用本地外部模組，不開放任意 inline script。

`MainActivity` 在原有 Capacitor 權限流程前，只接受本地來源、只含 `VIDEO_CAPTURE` 的請求；`AndroidManifest.xml` 只宣告 CAMERA 與本地 WebView 所需的 INTERNET，沒有麥克風、錄音或媒體庫權限。相機影像在裝置即時辨識，不錄影或上傳。

切到背景會傳送 `motiongarden:native-pause`，由共用平台介面觸發原有暫停，讓遊戲停下計時、動作辨識及音訊；既有暫停保留已授權的相機 session。離開鏡頭遊戲或退出應用才釋放相機 tracks。不要把「已暫停」寫成「已釋放相機」。若 Android 在背景回收相機，回到遊戲後可按提示重開相機。

圖標是 `public/favicon.svg` 的 Android VectorDrawable 轉換，原始圖案保留。遊戲和第三方授權說明隨網頁資源一併封裝。

## 構建

需要 Node.js、JDK 21、Android SDK Platform 36、Build Tools 35.0.0（Gradle）及 36.0.0（驗簽）、網絡連線以取得首次構建依賴，以及已接受的 Android SDK 許可。原生專案固定 Gradle 8.14.3／Android Gradle Plugin 8.13.0；最低執行系統仍為 API 24。

執行 `npm ci` 後，以 `npm run android:apk` 構建簽名發行 APK（輸出 `release/installers/Motion-Garden-Android.apk`）。若要測試，先執行 `npm run android:prepare` 構建並同步靜態資源，再執行 `node scripts/build-android.mjs --debug` 產生 debug APK。`dist/app/` 是共用離線應用構建，Capacitor 從這裡同步到 `android/app/src/main/assets/public/`；兩者均為生成物，不提交到 Git，且不會覆蓋 `dist/web/` 的網頁構建。網頁、Mac 與 Android 共用同一套遊戲來源；Android 應使用離線靜態構建，不把 Cloudflare Worker 構建產物當成原生外殼。

macOS、Linux 與 Windows 使用同一個 `scripts/build-android.mjs`。腳本直接透過 JDK 啟動專案固定版本的 Gradle wrapper JAR 與 Android `apksigner.jar`，毋須依賴 Unix shell 或 Windows `.bat` 引號規則。請設定 `JAVA_HOME` 到 **JDK 21**，並設定 `ANDROID_HOME` 或 `ANDROID_SDK_ROOT` 到已安裝的 SDK；`GRADLE_USER_HOME`／`ANDROID_USER_HOME` 如已設定會保留。沒有環境設定時，才嘗試忽略的 `.tooling/java-home.txt`、`.tooling/android-sdk-path.txt` 或一般 SDK 位置；這些本機路徑不是其他協作者的安裝前提。Debug 構建不讀取或要求私人簽名設定。

若專案路徑包含 Java 類別路徑分隔符（例如 macOS 的冒號），打包腳本會把各模組的中間檔案放在臨時目錄，完成後將產物複製回 `android/app/build/outputs/` 並清理臨時目錄。Gradle 快取沿用 `GRADLE_USER_HOME` 或系統預設位置。

版本以根目錄 `package.json` 為唯一來源：Android `versionName`、User-Agent 與其他平台一致；`versionCode = major × 1,000,000 + minor × 1,000 + patch`，因此 `0.2.2` 為 `2002`，可覆蓋此前本機測試的 code `2`。發行版使用無 prerelease 的三段版本，minor／patch 上限為 999，計算結果上限為 2,100,000,000。後續版本須遞增，否則 Android 會拒絕降版安裝。

維護者可使用忽略的 `.signing/android-release.json`（權限 600），或提供四個環境變數。`.signing/` 的固定發行金鑰及密碼必須另作安全備份，不能提交 Git／放入下載包；腳本不會自動重新產生金鑰。首次自行構建的開發者須建立自己的簽名，不能以不同金鑰覆蓋官方下載版。

GitHub Actions 只從 Repository Secrets 取得簽名，`CI` 環境不會讀取 `.signing/android-release.json`。私鑰檔在 runner 的暫存目錄解碼，完成後清除；GitHub Release 只包含 APK／安裝包及檢查碼。不要把金鑰、密碼或含金鑰的 JSON 放進原始碼或 Release。

發行構建環境變數：

- `MOTION_GARDEN_KEYSTORE`：私有 keystore 的絕對路徑。
- `MOTION_GARDEN_STORE_PASSWORD`：keystore 密碼。
- `MOTION_GARDEN_KEY_ALIAS`：簽名 alias。
- `MOTION_GARDEN_KEY_PASSWORD`：金鑰密碼。

缺少簽名資料時，`assembleRelease`／`bundleRelease`／`packageRelease` 會直接失敗，不會自動改用 debug 簽名。簽名檔及密碼必須保持在本機忽略目錄並備份；遺失後不能讓使用者直接覆蓋更新既有 APK。

## 驗證界線

原生打包、簽名及模擬器結果由本次 `AGENTS.md` 交接記錄。真正的小米平板、不同品牌相機、USB 相機與真人體感仍需實測；桌面 Chrome 或模擬器結果不能當作實體 MIUI 相容性驗證。

本次統一核心整合已通過本機 Android release 編譯、lint、簽名／權限／73 個資源一致性核對，以及 Android 12／Google WebView 124 模擬器的 7 項原生流程檢查。相機使用模擬畫面及真正的本地 MediaPipe，並非真人動作驗證；模擬器 FPS 不能用來代表實機效能。
