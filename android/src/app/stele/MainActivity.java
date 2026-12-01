package app.stele;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Stele for Android: the phone edition (scripts/build-phone.mjs) inside a
 * WebView. Everything the app does happens in the page — it answers its own
 * /api/… requests and talks to Groq with the reader's key — so this class
 * only does what a browser would have done for it:
 *
 *  - serves the page's files out of the APK's assets, on an https address
 *    (ES modules refuse file://, and IndexedDB wants a real origin);
 *  - opens the system file picker for <input type="file">;
 *  - saves Export's file through the system "Save to…" screen (a WebView
 *    has no downloads); android.js on the page hands it the bytes;
 *  - lets a video go full screen, and the back button close a pop-up
 *    before it leaves the app;
 *  - runs yt-dlp on the phone (YtDlp.java), so a pasted link imports with
 *    no computer: the page asks through SteleAndroid.ytdlp*(), hears back
 *    through window.steleYtdlpEvent(job, event), and fetches the video from
 *    /__ytdlp/<file> (phone/native.mjs).
 */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String ORIGIN = "https://" + HOST + "/";
    static final String TAG = "Stele";
    static final int PICK_FILE = 1;
    static final int SAVE_FILE = 2;

    WebView web;
    FrameLayout root;
    ValueCallback<Uri[]> pendingPick;
    byte[] pendingSave;
    View fullscreenView;
    WebChromeClient.CustomViewCallback fullscreenCallback;
    YtDlp ytdlp;
    // One yt-dlp job at a time: each is a whole Python, and a phone has
    // neither the memory nor the cores to run two well.
    final ExecutorService ytdlpQueue = Executors.newSingleThreadExecutor();

    static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html");
        MIME.put("js", "text/javascript");
        MIME.put("mjs", "text/javascript");
        MIME.put("css", "text/css");
        MIME.put("json", "application/json");
        MIME.put("webmanifest", "application/manifest+json");
        MIME.put("svg", "image/svg+xml");
        MIME.put("png", "image/png");
        MIME.put("jpg", "image/jpeg");
        MIME.put("ico", "image/x-icon");
        MIME.put("txt", "text/plain");
        MIME.put("woff2", "font/woff2");
        MIME.put("mp4", "video/mp4");
        MIME.put("vtt", "text/vtt");
        MIME.put("srt", "text/plain");
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0d0f12"));
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        keepClearOfSystemBars();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);

        ytdlp = new YtDlp(this);
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        // A debug build (build-android --debug) can be driven over Chrome's
        // remote debugging, as scripts/android-ytdlp-check.mjs does.
        if (debuggable) WebView.setWebContentsDebuggingEnabled(true);
        web.addJavascriptInterface(new Bridge(), "SteleAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        if (debuggable && getIntent().getBooleanExtra("stele.selftest", false)) ytdlpQueue.execute(this::selfTest);
        if (saved != null) web.restoreState(saved);
        if (web.getUrl() == null) web.loadUrl(ORIGIN + "index.html");
        // Android 13+ hands back to a registered callback (and, from 16, no
        // longer calls onBackPressed at all).
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    /** Android 15 draws every app under the status and navigation bars; pad the page clear of them. */
    void keepClearOfSystemBars() {
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(l, t, r, b);
            return insets;
        });
    }

    /** The page's own files, from assets/www. */
    class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri url = req.getUrl();
            if (!HOST.equals(url.getHost())) return null;
            String path = url.getPath() == null ? "/" : url.getPath();
            if (path.endsWith("/")) path += "index.html";
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            // The files are already on the phone; a service worker would only
            // keep a second, older copy of them.
            if (path.equals("/sw.js") || path.contains("..")) return notFound(headers);
            // A video yt-dlp just downloaded, read once by phone/native.mjs.
            if (path.startsWith("/__ytdlp/")) {
                File file = ytdlp.output(path.substring("/__ytdlp/".length()));
                if (file == null) return notFound(headers);
                try {
                    String ext = file.getName().substring(file.getName().lastIndexOf('.') + 1).toLowerCase();
                    String mime = ext.equals("mp4") ? "video/mp4" : ext.equals("webm") ? "video/webm" : ext.equals("m4a") ? "audio/mp4" : "application/octet-stream";
                    headers.put("Content-Length", String.valueOf(file.length()));
                    return new WebResourceResponse(mime, null, 200, "OK", headers, new FileInputStream(file));
                } catch (IOException e) {
                    return notFound(headers);
                }
            }
            try {
                InputStream in = getAssets().open("www" + path, AssetManager.ACCESS_STREAMING);
                String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase();
                String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
                return new WebResourceResponse(mime, "utf-8", 200, "OK", headers, in);
            } catch (IOException e) {
                return notFound(headers);
            }
        }

        WebResourceResponse notFound(Map<String, String> headers) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, null);
        }

        /** Links away from the app (Groq's key page, a licence) open in the browser. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri url = req.getUrl();
            if (HOST.equals(url.getHost())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, url));
            } catch (ActivityNotFoundException e) {
                Log.w(TAG, "No app opens " + url);
            }
            return true;
        }
    }

    class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingPick != null) pendingPick.onReceiveValue(null);
            pendingPick = callback;
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            String[] types = params.getAcceptTypes();
            String type = types.length == 1 && types[0].contains("/") ? types[0] : "*/*";
            pick.setType(type);
            if (types.length > 1) pick.putExtra(Intent.EXTRA_MIME_TYPES, types);
            // A video's sound is as good as the video: let audio through too.
            if (type.equals("video/*")) {
                pick.setType("*/*");
                pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"video/*", "audio/*"});
            }
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(Intent.createChooser(pick, null), PICK_FILE);
            } catch (ActivityNotFoundException e) {
                pendingPick = null;
                return false;
            }
            return true;
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreenView != null) { callback.onCustomViewHidden(); return; }
            fullscreenView = view;
            fullscreenCallback = callback;
            root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.setVisibility(View.GONE);
        }

        @Override
        public void onHideCustomView() {
            if (fullscreenView == null) return;
            root.removeView(fullscreenView);
            fullscreenView = null;
            web.setVisibility(View.VISIBLE);
            if (fullscreenCallback != null) fullscreenCallback.onCustomViewHidden();
            fullscreenCallback = null;
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            Log.d(TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
            return true;
        }
    }

    /** An event for job `job` to the page's window.steleYtdlpEvent. */
    void emit(String job, JSONObject event) {
        String js = "window.steleYtdlpEvent && window.steleYtdlpEvent(" + JSONObject.quote(job) + "," + event + ")";
        web.post(() -> web.evaluateJavascript(js, null));
    }

    static JSONObject event(String type, Object... pairs) {
        JSONObject o = new JSONObject();
        try {
            o.put("type", type);
            for (int i = 0; i + 1 < pairs.length; i += 2) o.put((String) pairs[i], pairs[i + 1]);
        } catch (JSONException ignored) {
            // Keys are literals.
        }
        return o;
    }

    static String message(Exception e) {
        return e.getMessage() == null ? e.toString() : e.getMessage();
    }

    /**
     * Started with --ez stele.selftest true on a debug build: every check, then
     * a real download, written step by step to files/selftest.json for
     * scripts/android-ytdlp-check.mjs (which reads it with run-as).
     */
    void selfTest() {
        File report = new File(getFilesDir(), "selftest.json");
        JSONObject r = new JSONObject();
        try {
            r.put("done", false);
            JSONArray steps = ytdlp.diagnose("selftest", step -> {
                try {
                    r.put("steps", r.optJSONArray("steps") == null ? new JSONArray().put(step) : r.getJSONArray("steps").put(step));
                    YtDlp.writeText(report, r.toString(2));
                } catch (Exception ignored) {
                    // The final write below says what happened.
                }
            });
            r.put("steps", steps);
            boolean ok = true;
            for (int i = 0; i < steps.length(); i++) ok &= "ok".equals(steps.getJSONObject(i).optString("status"));
            if (ok) {
                long start = System.currentTimeMillis();
                long[] seen = {0};
                try {
                    JSONObject got = ytdlp.download("selftest", YtDlp.TEST_URL, (done, total) -> seen[0] = Math.max(seen[0], done));
                    got.put("ms", System.currentTimeMillis() - start);
                    got.put("progressBytes", seen[0]);
                    r.put("download", got);
                } catch (Exception e) {
                    r.put("download", new JSONObject().put("error", message(e)));
                }
            }
            r.put("version", ytdlp.version());
        } catch (Exception e) {
            try { r.put("error", message(e)); } catch (JSONException ignored) { }
        }
        try {
            r.put("done", true);
            YtDlp.writeText(report, r.toString(2));
        } catch (Exception e) {
            Log.e(TAG, "selftest report", e);
        }
    }

    /** What android.js on the page can ask of the phone. */
    class Bridge {
        /** Whether this build can run yt-dlp here: { available, version, abi }. */
        @JavascriptInterface
        public String ytdlpInfo() {
            JSONObject o = event("info", "available", ytdlp.available(), "abi", android.os.Build.SUPPORTED_ABIS[0]);
            try { o.put("version", ytdlp.version()); } catch (JSONException ignored) { }
            return o.toString();
        }

        /** Downloads `url`: "progress" {done,total} events, then "done" {file,title,…} or "error" {error}. */
        @JavascriptInterface
        public void ytdlpDownload(String job, String url) {
            if (!YtDlp.JOB.matcher(String.valueOf(job)).matches()) return;
            ytdlpQueue.execute(() -> {
                emit(job, event("started"));
                long[] last = {0};
                try {
                    JSONObject got = ytdlp.download(job, url, (done, total) -> {
                        long now = System.currentTimeMillis();
                        if (now - last[0] < 250 && done < total) return;
                        last[0] = now;
                        emit(job, event("progress", "done", done, "total", total));
                    });
                    got.put("type", "done");
                    emit(job, got);
                } catch (Exception e) {
                    emit(job, event("error", "error", message(e)));
                }
            });
        }

        @JavascriptInterface
        public void ytdlpCancel(String job) {
            ytdlp.cancel(String.valueOf(job));
        }

        /** Deletes the job's downloaded file once the page has kept it. */
        @JavascriptInterface
        public void ytdlpForget(String job) {
            if (YtDlp.JOB.matcher(String.valueOf(job)).matches()) ytdlp.forget(job);
        }

        /** "step" events as each check finishes, then "done" {steps}. */
        @JavascriptInterface
        public void ytdlpDiagnose(String job) {
            if (!YtDlp.JOB.matcher(String.valueOf(job)).matches()) return;
            ytdlpQueue.execute(() -> {
                JSONArray steps = ytdlp.diagnose(job, step -> emit(job, event("step", "step", step)));
                emit(job, event("done", "steps", steps));
            });
        }

        /** "done" {before, after, updated} or "error". */
        @JavascriptInterface
        public void ytdlpUpdate(String job) {
            if (!YtDlp.JOB.matcher(String.valueOf(job)).matches()) return;
            ytdlpQueue.execute(() -> {
                try {
                    JSONObject r = ytdlp.update(job);
                    r.put("type", "done");
                    emit(job, r);
                } catch (Exception e) {
                    emit(job, event("error", "error", message(e)));
                }
            });
        }

        /** Export: the page's file, saved wherever the reader picks. */
        @JavascriptInterface
        public void saveFile(String name, String mime, String base64) {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            runOnUiThread(() -> {
                pendingSave = bytes;
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                save.addCategory(Intent.CATEGORY_OPENABLE);
                save.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                save.putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(save, SAVE_FILE);
                } catch (ActivityNotFoundException e) {
                    pendingSave = null;
                    Toast.makeText(MainActivity.this, "Nothing on this phone can save files.", Toast.LENGTH_LONG).show();
                }
            });
        }

        /** The page's background, for the strips behind the system bars. */
        @JavascriptInterface
        public void setBarColor(String css) {
            runOnUiThread(() -> {
                try {
                    int c = Color.parseColor(css);
                    root.setBackgroundColor(c);
                    Window w = getWindow();
                    w.setStatusBarColor(c);
                    w.setNavigationBarColor(c);
                    boolean light = (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000 > 140;
                    int flags = w.getDecorView().getSystemUiVisibility();
                    flags = light ? flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= 26) {
                        flags = light ? flags | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    }
                    w.getDecorView().setSystemUiVisibility(flags);
                } catch (IllegalArgumentException ignored) {
                    // Not a colour Android reads; keep the last one.
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK_FILE) {
            if (pendingPick == null) return;
            Uri[] picked = null;
            if (result == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    picked = new Uri[data.getClipData().getItemCount()];
                    for (int i = 0; i < picked.length; i++) picked[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    picked = new Uri[] {data.getData()};
                }
            }
            pendingPick.onReceiveValue(picked);
            pendingPick = null;
        } else if (request == SAVE_FILE) {
            byte[] bytes = pendingSave;
            pendingSave = null;
            if (result != RESULT_OK || data == null || data.getData() == null || bytes == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                out.write(bytes);
                Toast.makeText(this, "Saved.", Toast.LENGTH_SHORT).show();
            } catch (IOException | NullPointerException e) {
                Toast.makeText(this, "Couldn't save the file.", Toast.LENGTH_LONG).show();
            }
        }
    }

    /** Back closes a full-screen video, then whatever the page has open, then leaves. */
    @Override
    public void onBackPressed() {
        goBack();
    }

    void goBack() {
        if (fullscreenView != null) { web.getWebChromeClient().onHideCustomView(); return; }
        web.evaluateJavascript("window.steleAndroidBack ? window.steleAndroidBack() : false", value -> {
            if (!"true".equals(value)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onDestroy() {
        ytdlpQueue.shutdownNow();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
