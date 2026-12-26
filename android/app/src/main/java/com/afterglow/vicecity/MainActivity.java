package com.afterglow.vicecity;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

/**
 * Full-screen Android 15 wrapper around the GTA VI: Afterglow web build.
 *
 * The WebView is edge-to-edge (mandatory for targetSdk 35), draws behind the
 * display cutout and hidden system bars, and forwards the real safe-area insets
 * into CSS custom properties so the HUD stays clear of notches and gesture bars.
 *
 * Assets are served through WebViewAssetLoader on https://appassets.androidplatform.net
 * instead of file://, which gives ES modules a real origin (file:// is blocked by
 * CORS) and gives localStorage a stable origin so saves persist across launches.
 */
public class MainActivity extends Activity {
    private static final String TAG = "Afterglow";
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + APP_HOST + "/assets/www/index.html";

    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private Insets lastInsets = Insets.NONE;
    private boolean resumed = false;

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setNavigationBarContrastEnforced(false);
            getWindow().setStatusBarContrastEnforced(false);
        }
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        FrameLayout container = new FrameLayout(this);
        container.setBackgroundColor(Color.parseColor("#070411"));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#070411"));
        container.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(container);

        configureWebView();

        ViewCompat.setOnApplyWindowInsetsListener(container, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
                            | WindowInsetsCompat.Type.ime());
            if (!bars.equals(lastInsets)) {
                lastInsets = bars;
                injectSafeAreas();
            }
            return windowInsets;
        });

        hideSystemBars();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(START_URL);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    @SuppressWarnings("deprecation")
    private void configureWebView() {
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setLayoutAlgorithm(WebSettings.LayoutAlgorithm.NORMAL);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            s.setSafeBrowsingEnabled(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            s.setForceDark(WebSettings.FORCE_DARK_OFF);
        }

        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setLongClickable(false);
        webView.setOnLongClickListener(v -> true);
        webView.setHapticFeedbackEnabled(false);
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);

        webView.addJavascriptInterface(new Bridge(), "AndroidApp");
        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (APP_HOST.equals(uri.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                    // No browser installed / nothing can handle it: stay in the game.
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                injectSafeAreas();
                hideSystemBars();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                Log.e(TAG, "WebView error " + error.getErrorCode() + " " + error.getDescription()
                        + " for " + request.getUrl());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(@NonNull ConsoleMessage message) {
                Log.d(TAG, "console " + message.messageLevel() + ": " + message.message()
                        + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                return true;
            }
        });
    }

    /** Push native insets into CSS variables (dp units) and let the canvas re-fit. */
    private void injectSafeAreas() {
        if (webView == null) return;
        float density = getResources().getDisplayMetrics().density;
        if (density <= 0f) density = 1f;
        String js = "(function(){try{"
                + "var s=document.documentElement.style;"
                + "s.setProperty('--safe-t','" + (lastInsets.top / density) + "px');"
                + "s.setProperty('--safe-b','" + (lastInsets.bottom / density) + "px');"
                + "s.setProperty('--safe-l','" + (lastInsets.left / density) + "px');"
                + "s.setProperty('--safe-r','" + (lastInsets.right / density) + "px');"
                + "window.dispatchEvent(new Event('resize'));"
                + "}catch(e){}})()";
        webView.evaluateJavascript(js, null);
    }

    private void hideSystemBars() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        hideSystemBars();
        // Insets change with rotation; the listener normally fires, this is a belt-and-braces refresh.
        if (webView != null) webView.postDelayed(this::injectSafeAreas, 80);
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (webView != null) {
            webView.resumeTimers();
            webView.onResume();
        }
        hideSystemBars();
    }

    @Override
    protected void onPause() {
        resumed = false;
        if (webView != null) {
            // Auto-pause + save so a call or the home button never costs the player progress.
            webView.evaluateJavascript(
                    "(function(){try{var g=window.__GAME__;if(!g)return;"
                            + "if(g.started&&!g.ended&&!g.finaleOpen&&!g.phoneOpen&&!g.paused&&g.setPaused)g.setPaused(true);"
                            + "if(g.saveGame)g.saveGame(false);}catch(e){}})()", null);
            webView.postDelayed(() -> {
                if (!resumed && webView != null) {
                    webView.onPause();
                    webView.pauseTimers();
                }
            }, 180);
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidApp");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        // Android 12 and older do not use the OnBackInvokedDispatcher callback.
        handleBack();
    }

    /** Back closes the phone, finale or pause sheet first; otherwise it backgrounds the game. */
    private void handleBack() {
        if (webView == null) {
            finish();
            return;
        }
        String js = "(function(){try{var g=window.__GAME__;if(!g)return 'exit';"
                + "if(g.phoneOpen){g.closePhone();return 'handled';}"
                + "if(g.finaleOpen){g.closeFinale();return 'handled';}"
                + "if(g.paused){g.setPaused(false);return 'handled';}"
                + "if(g.started&&!g.ended){g.setPaused(true);return 'handled';}"
                + "return 'exit';}catch(e){return 'exit';}})()";
        webView.evaluateJavascript(js, value -> {
            if (value == null || !value.contains("handled")) {
                moveTaskToBack(true);
            }
        });
    }

    /** Small bridge the game can call for native haptics and platform info. */
    private class Bridge {
        @JavascriptInterface
        public void vibrate(int ms) {
            int duration = Math.max(5, Math.min(ms, 120));
            try {
                Vibrator vibrator;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    VibratorManager manager = (VibratorManager) getSystemService(VIBRATOR_MANAGER_SERVICE);
                    vibrator = manager != null ? manager.getDefaultVibrator() : null;
                } else {
                    vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                }
                if (vibrator != null && vibrator.hasVibrator()) {
                    vibrator.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE));
                }
            } catch (Exception ignored) {
                // Haptics are best-effort only.
            }
        }

        @JavascriptInterface
        public int sdkInt() {
            return Build.VERSION.SDK_INT;
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }
    }
}
