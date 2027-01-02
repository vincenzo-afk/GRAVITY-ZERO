package io.github.vincenzoafk.gravityzero;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;

/** Shows the game, which is packed inside the app, over the whole screen. */
public class MainActivity extends Activity {
  /** Reserved by Android for files inside an app, so it never leads to a real site. */
  private static final String HOST = "appassets.androidplatform.net";

  private WebView web;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    web = new WebView(this);
    web.setBackgroundColor(Color.rgb(11, 14, 19));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(100);
    web.setWebViewClient(new Files());
    setContentView(web);
    boolean touch = getPackageManager().hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN);
    web.loadUrl("https://" + HOST + "/index.html" + (touch ? "?touch" : ""));
  }

  private class Files extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      Uri url = request.getUrl();
      if (!HOST.equals(url.getHost())) return null;
      String path = url.getPath();
      try {
        return new WebResourceResponse(type(path), null, getAssets().open("game" + path));
      } catch (IOException e) {
        return new WebResourceResponse(
            "text/plain", "utf-8", 404, "Not found", null, new ByteArrayInputStream(new byte[0]));
      }
    }

    /** Nothing may take the page elsewhere. The project's own page opens in the browser. */
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      Uri url = request.getUrl();
      if (HOST.equals(url.getHost())) return false;
      if ("https".equals(url.getScheme()) && "github.com".equals(url.getHost())) {
        try {
          startActivity(new Intent(Intent.ACTION_VIEW, url));
        } catch (ActivityNotFoundException e) {
          // No browser on this device. There is nothing better to do than stay in the game.
        }
      }
      return true;
    }
  }

  private static String type(String path) {
    if (path.endsWith(".html")) return "text/html";
    if (path.endsWith(".js")) return "text/javascript";
    if (path.endsWith(".css")) return "text/css";
    if (path.endsWith(".svg")) return "image/svg+xml";
    if (path.endsWith(".png")) return "image/png";
    if (path.endsWith(".woff2")) return "font/woff2";
    return "application/octet-stream";
  }

  /** Back pauses a race, and leaves the app from a menu. */
  @Override
  @SuppressWarnings("deprecation")
  public void onBackPressed() {
    web.evaluateJavascript(
        "(()=>{const racing=!document.querySelector('#menu > *');"
            + "if(racing)dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',key:'Escape'}));return racing})()",
        racing -> {
          if (!"true".equals(racing)) finish();
        });
  }

  @Override
  public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (focused) hideBars();
  }

  @SuppressWarnings("deprecation")
  private void hideBars() {
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      WindowInsetsController bars = getWindow().getInsetsController();
      if (bars == null) return;
      bars.hide(WindowInsets.Type.systemBars());
      bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    } else {
      getWindow()
          .getDecorView()
          .setSystemUiVisibility(
              View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                  | View.SYSTEM_UI_FLAG_FULLSCREEN
                  | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                  | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                  | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                  | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
  }

  @Override
  protected void onPause() {
    super.onPause();
    web.onPause();
    web.pauseTimers();
  }

  @Override
  protected void onResume() {
    super.onResume();
    web.resumeTimers();
    web.onResume();
  }

  @Override
  protected void onDestroy() {
    web.destroy();
    super.onDestroy();
  }
}
