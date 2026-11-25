package com.sente.retail;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public class MainActivity extends Activity {

    private static final int REQUEST_FILE = 4001;
    private static final int REQUEST_CAMERA = 4002;
    /** How long the "press back again" warning stays armed. */
    private static final long EXIT_WINDOW_MS = 2500;

    private WebView web;
    private AssetServer server;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest cameraRequest;
    private long lastExitPress;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        Window window = getWindow();
        window.setStatusBarColor(0xFF176B4D);
        window.setNavigationBarColor(0xFF0F4433);

        web = new WebView(this);
        web.setBackgroundColor(0xFFF5F7F5);
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        try {
            server = new AssetServer(getAssets());
            int port = server.start();
            web.loadUrl("http://127.0.0.1:" + port + "/index.html");
        } catch (IOException e) {
            toast("Could not start Sente Retail: " + e.getMessage());
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String host = url.getHost();
            if (host == null || isLoopback(host)) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, url));
            } catch (Exception ignored) {
                // no browser installed
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            String shim = readAsset("webview-shim.js");
            if (shim != null) view.evaluateJavascript(shim, null);
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            for (String resource : request.getResources()) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    } else {
                        cameraRequest = request;
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQUEST_CAMERA);
                    }
                    return;
                }
            }
            request.deny();
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;

            Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            pick.setType("*/*");
            pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                    "application/json", "text/plain", "text/csv", "application/octet-stream"});
            try {
                startActivityForResult(Intent.createChooser(pick, "Select backup file"), REQUEST_FILE);
                return true;
            } catch (Exception e) {
                fileCallback = null;
                return false;
            }
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
                    .setOnCancelListener(dialog -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
                    .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
                    .setOnCancelListener(dialog -> result.cancel())
                    .show();
            return true;
        }
    }

    /** Called from the injected shim when the app exports a backup or CSV. */
    private class Bridge {
        @JavascriptInterface
        public void saveFile(final String name, final String mime, final String base64) {
            runOnUiThread(() -> {
                try {
                    byte[] data = Base64.decode(base64, Base64.DEFAULT);
                    String safe = cleanName(name);
                    String where = writeToDownloads(safe, mime == null ? "application/octet-stream" : mime, data);
                    toast("Saved " + safe + " to " + where);
                } catch (Exception e) {
                    toast("Export failed: " + e.getMessage());
                }
            });
        }

        /** Writes the daily automatic backup straight to Downloads, no dialog. */
        @JavascriptInterface
        public void writeBackup(final String name, final String json) {
            runOnUiThread(() -> {
                try {
                    writeDownloadsOverwrite(cleanName(name), "application/json",
                            json.getBytes(StandardCharsets.UTF_8));
                } catch (Exception e) {
                    toast("Automatic backup failed: " + e.getMessage());
                }
            });
        }

        /** Sends the receipt shown by the page to the Android print dialog. */
        @JavascriptInterface
        public void printPage() {
            runOnUiThread(() -> {
                try {
                    PrintManager manager = (PrintManager) getSystemService(PRINT_SERVICE);
                    if (manager == null) {
                        toast("Printing is not available on this device.");
                        return;
                    }
                    PrintDocumentAdapter adapter = web.createPrintDocumentAdapter("Sente receipt");
                    manager.print("Sente receipt", adapter, new PrintAttributes.Builder().build());
                } catch (Exception e) {
                    toast("Could not open printing: " + e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void toast(final String message) {
            runOnUiThread(() -> MainActivity.this.toast(message));
        }
    }

    private String writeToDownloads(String name, String mime, byte[] data) throws IOException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri target = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (target == null) throw new IOException("could not create the Downloads entry");

            try (OutputStream out = getContentResolver().openOutputStream(target)) {
                if (out == null) throw new IOException("could not open the Downloads entry");
                out.write(data);
                out.flush();
            }

            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContentResolver().update(target, values, null, null);
            return "Downloads/" + name;
        }

        File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) throw new IOException("storage unavailable");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("could not create the export folder");
        File file = new File(dir, name);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(data);
        }
        return file.getAbsolutePath();
    }

    /** Like writeToDownloads, but replaces an earlier file of the same name. */
    private void writeDownloadsOverwrite(String name, String mime, byte[] data) throws IOException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            String where = MediaStore.MediaColumns.DISPLAY_NAME + "=? AND "
                    + MediaStore.MediaColumns.RELATIVE_PATH + "=?";
            String[] args = {name, Environment.DIRECTORY_DOWNLOADS + "/"};
            try (Cursor c = getContentResolver().query(collection,
                    new String[]{MediaStore.MediaColumns._ID}, where, args, null)) {
                if (c != null && c.moveToFirst()) {
                    Uri target = ContentUris.withAppendedId(collection, c.getLong(0));
                    try (OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
                        if (out == null) throw new IOException("could not open " + name);
                        out.write(data);
                    }
                    return;
                }
            }
        }
        writeToDownloads(name, mime, data);
    }

    private static String cleanName(String name) {
        String cleaned = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "_");
        if (cleaned.isEmpty() || cleaned.startsWith(".")) cleaned = "sente-export";
        return cleaned;
    }

    private String readAsset(String path) {
        try (InputStream in = getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = in.read(chunk)) > 0) out.write(chunk, 0, read);
            return out.toString("UTF-8");
        } catch (IOException e) {
            return null;
        }
    }

    private static boolean isLoopback(String host) {
        return "127.0.0.1".equals(host) || "localhost".equalsIgnoreCase(host);
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_FILE) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode == REQUEST_CAMERA && cameraRequest != null) {
            boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                cameraRequest.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else {
                cameraRequest.deny();
                toast("Camera permission was denied. Enable it in Android Settings to scan codes.");
            }
            cameraRequest = null;
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, results);
    }

    /**
     * Back never destroys work silently: the page closes an open scanner, an
     * unfinished sale asks before leaving, and a clean app needs a second press.
     */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) {
            exitOrWarn();
            return;
        }
        web.evaluateJavascript("window.__senteBack ? window.__senteBack() : 'exit'", this::handleBack);
    }

    private void handleBack(String value) {
        String action = value == null ? "" : value.trim();
        if (action.length() >= 2 && action.startsWith("\"") && action.endsWith("\"")) {
            action = action.substring(1, action.length() - 1);
        }

        if ("scanner".equals(action)) {
            // The page stopped the camera and is back on the sale screen.
            return;
        }

        if (action.startsWith("confirm:")) {
            String[] parts = action.split(":");
            int items = 0;
            double total = 0;
            try {
                if (parts.length > 1) items = Integer.parseInt(parts[1]);
                if (parts.length > 2) total = Double.parseDouble(parts[2]);
            } catch (NumberFormatException ignored) {
                // fall back to the general warning
            }
            confirmLeave(items, total);
            return;
        }

        exitOrWarn();
    }

    private void confirmLeave(int items, double total) {
        String message = items > 0
                ? "Unfinished sale: " + items + (items == 1 ? " item" : " items")
                        + ", " + String.format(Locale.US, "\u20B1%,.2f", total)
                        + ". It is kept as a draft and reopens the next time you start Sente Retail."
                : "Leave Sente Retail?";
        new AlertDialog.Builder(this)
                .setTitle("Leave Sente Retail?")
                .setMessage(message)
                .setPositiveButton("Leave", (dialog, which) -> finish())
                .setNegativeButton("Stay", null)
                .show();
    }

    private void exitOrWarn() {
        long now = SystemClock.uptimeMillis();
        if (now - lastExitPress <= EXIT_WINDOW_MS) {
            finish();
            return;
        }
        lastExitPress = now;
        toast("Press back again to leave Sente Retail.");
    }

    @Override
    protected void onDestroy() {
        if (server != null) server.stop();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
