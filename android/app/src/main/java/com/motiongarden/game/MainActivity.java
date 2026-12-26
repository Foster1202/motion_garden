package com.motiongarden.game;

import android.app.AlertDialog;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

public class MainActivity extends BridgeActivity {
    private static final String CONTENT_POLICY = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; " +
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; " +
        "font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (bridge == null) return;
        if (!bridge.isMinimumWebViewInstalled()) {
            new AlertDialog.Builder(this)
                .setTitle("請更新 Android System WebView")
                .setMessage("動態花園需要 Android System WebView 108 或更新版本。請在系統應用商店更新後重新開啟。")
                .setPositiveButton("關閉", (dialog, which) -> finish())
                .setCancelable(false)
                .show();
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WebView webView = bridge.getWebView();
        webView.stopLoading();
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebSettings settings = webView.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        webView.setWebChromeClient(new CameraClient(bridge));
        bridge.setWebViewClient(new LocalClient(bridge));
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                handleGameBack();
            }
        });
        enterFullscreen();
        // Bridge starts loading in its constructor; reopen only after installing local policy.
        bridge.reload();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterFullscreen();
    }

    @Override
    public void onPause() {
        if (bridge != null) bridge.eval("window.dispatchEvent(new Event('motiongarden:native-pause'))", null);
        super.onPause();
    }

    private void enterFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }

    private void handleGameBack() {
        if (bridge == null) {
            moveTaskToBack(true);
            return;
        }
        // Reuse visible actions so Android back follows each scene's normal cleanup.
        String action = "(() => {" +
            "const visible = el => el && !el.disabled && el.getClientRects().length > 0;" +
            "const dialog = document.querySelector('dialog[open]');" +
            "if (dialog) {" +
            "if (dialog.classList.contains('game-settings')) {" +
            "dialog.dispatchEvent(new Event('cancel', {cancelable:true})); return true;}" +
            "const exit = [...dialog.querySelectorAll('[data-action=home], [data-input-action=home], button')]" +
            ".find(el => visible(el) && (el.dataset.action === 'home' || el.dataset.inputAction === 'home' || /^(取消|關閉|返回)$/.test(el.textContent.trim())));" +
            "if (exit) {exit.click(); return true;} return true;}" +
            "const pause = document.querySelector('[data-action=pause]');" +
            "if (visible(pause)) {pause.click(); return true;}" +
            "const home = document.querySelector('[data-action=home]');" +
            "if (visible(home)) {home.click(); return true;} return false;})()";
        bridge.eval(action, handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    static boolean isLocal(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && "localhost".equals(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null;
    }

    private static class CameraClient extends BridgeWebChromeClient {
        CameraClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            String[] resources = request.getResources();
            if (!isLocal(request.getOrigin()) || resources.length != 1
                || !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])) {
                request.deny();
                return;
            }
            super.onPermissionRequest(request);
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            callback.invoke(origin, false, false);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
            callback.onReceiveValue(null);
            return true;
        }
    }

    private static class LocalClient extends BridgeWebViewClient {
        private final String scriptNonce = UUID.randomUUID().toString();

        LocalClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !isLocal(request.getUrl());
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (!isLocal(request.getUrl())) {
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            WebResourceResponse response = super.shouldInterceptRequest(view, request);
            if (response != null && "text/html".equals(response.getMimeType())) {
                try (InputStream stream = response.getData()) {
                    if (stream != null) {
                        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                        byte[] buffer = new byte[4096];
                        int count;
                        while ((count = stream.read(buffer)) != -1) bytes.write(buffer, 0, count);
                        String html = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
                        // Only Capacitor's legacy inline bridge receives a nonce; app modules remain external.
                        String bridgeTag = "<script type=\"text/javascript\">window.Capacitor = { DEBUG: ";
                        int bridgeStart = html.indexOf(bridgeTag);
                        if (bridgeStart >= 0) {
                            String permitted = "<script nonce=\"" + scriptNonce + "\" type=\"text/javascript\">window.Capacitor = { DEBUG: ";
                            html = html.substring(0, bridgeStart) + permitted + html.substring(bridgeStart + bridgeTag.length());
                        }
                        response.setData(new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
                        response.setEncoding("UTF-8");
                    }
                } catch (IOException error) {
                    return new WebResourceResponse("text/plain", "UTF-8", 500, "Local HTML unavailable", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
                }
                Map<String, String> headers = new HashMap<>();
                if (response.getResponseHeaders() != null) headers.putAll(response.getResponseHeaders());
                headers.keySet().removeIf(name -> name.equalsIgnoreCase("Content-Length"));
                headers.put("Content-Security-Policy", CONTENT_POLICY.replace("script-src 'self'", "script-src 'self' 'nonce-" + scriptNonce + "'"));
                headers.put("X-Content-Type-Options", "nosniff");
                response.setResponseHeaders(headers);
            }
            return response;
        }
    }
}
