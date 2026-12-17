package ph.ridgeline.autoshop;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {

    private static final String START_URL = "https://app.local/index.html";
    private static final String RELEASES_URL = "https://github.com/juncruz88/Auto-Shop/releases/latest";
    private static final int CAMERA_REQUEST = 41;
    private static final int SAVE_BACKUP_REQUEST = 42;
    private static final int OPEN_BACKUP_REQUEST = 43;
    private static final int AUTO_BACKUP_PERMISSION_REQUEST = 44;
    private static final int EXTERNAL_BACKUP_FOLDER_REQUEST = 45;
    private static final int SAVE_CSV_REQUEST = 46;

    private WebView webView;
    private AutoBackupStore autoBackupStore;
    private ExternalBackupStore externalBackupStore;
    private String downloadHook = "";
    private PermissionRequest pendingCameraRequest;
    private ValueCallback<Uri[]> pendingFileChooser;
    private volatile String pendingBackupContent;
    private volatile String pendingCsvContent;
    private volatile String pendingAutoBackupContent;
    private volatile boolean autoBackupPermissionAsked;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        autoBackupStore = new AutoBackupStore(this);
        externalBackupStore = new ExternalBackupStore(this);
        webView = new WebView(this);
        setContentView(webView);
        downloadHook = readAsset("download-hook.js");

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setAllowFileAccess(false);

        webView.addJavascriptInterface(new BackupBridge(), "AndroidBackup");
        webView.addJavascriptInterface(new AppBridge(), "AndroidApp");
        webView.addJavascriptInterface(new AutoBackupBridge(), "AndroidAutoBackups");
        webView.addJavascriptInterface(new DownloadBridge(), "AndroidDownloads");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String path = request.getUrl().getPath();
                if (path == null || path.equals("/")) {
                    path = "/index.html";
                }
                if (path.startsWith("/")) {
                    path = path.substring(1);
                }
                if (path.contains("..")) {
                    return null;
                }
                try {
                    InputStream stream = getAssets().open(path);
                    return new WebResourceResponse(mimeType(path), "utf-8", stream);
                } catch (IOException missing) {
                    return new WebResourceResponse(
                            "text/plain",
                            "utf-8",
                            new ByteArrayInputStream("Not found".getBytes())
                    );
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!downloadHook.isEmpty()) {
                    view.evaluateJavascript(downloadHook, null);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                boolean wantsCamera = false;
                for (String resource : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                        wantsCamera = true;
                    }
                }
                if (wantsCamera
                        && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    pendingCameraRequest = request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_REQUEST);
                } else {
                    request.grant(request.getResources());
                }
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params
            ) {
                if (pendingFileChooser != null) {
                    pendingFileChooser.onReceiveValue(null);
                }
                pendingFileChooser = callback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                startActivityForResult(
                        Intent.createChooser(intent, "Choose backup file"),
                        OPEN_BACKUP_REQUEST
                );
                return true;
            }
        });

        if (savedInstanceState == null) {
            webView.loadUrl(START_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    /** Receives backup JSON from the web app and lets the user choose where to save it. */
    private class BackupBridge {
        @JavascriptInterface
        public void save(final String filename, final String content) {
            pendingBackupContent = content;
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, filename);
                startActivityForResult(intent, SAVE_BACKUP_REQUEST);
            });
        }
    }

    /** Receives CSV text read from the page's blob and saves it where the user chooses. */
    private class DownloadBridge {
        @JavascriptInterface
        public void save(final String filename, final String content) {
            if (content == null) return;
            final String name = csvName(filename);
            runOnUiThread(() -> {
                if (!isLocalPage()) return;
                pendingCsvContent = content;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("text/csv");
                intent.putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(intent, SAVE_CSV_REQUEST);
                } catch (Exception error) {
                    pendingCsvContent = null;
                    toast("No file picker is available");
                }
            });
        }
    }

    private boolean isLocalPage() {
        String url = webView == null ? null : webView.getUrl();
        return url != null && "app.local".equals(Uri.parse(url).getHost());
    }

    private static String csvName(String filename) {
        String name = filename == null
                ? ""
                : filename.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").trim();
        if (name.isEmpty()) name = "shop-sales.csv";
        if (!name.toLowerCase().endsWith(".csv")) name = name + ".csv";
        return name;
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            return out.toString("UTF-8");
        } catch (IOException missing) {
            return "";
        }
    }

    /** Stores rotating snapshots in shared Downloads so they survive clearing app data. */
    private class AutoBackupBridge {
        @JavascriptInterface
        public boolean save(final String content) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q || hasStorageAccess()) {
                return autoBackupStore.save(content);
            }

            pendingAutoBackupContent = content;
            if (!autoBackupPermissionAsked) {
                autoBackupPermissionAsked = true;
                runOnUiThread(() -> requestPermissions(
                        new String[]{
                                Manifest.permission.WRITE_EXTERNAL_STORAGE,
                                Manifest.permission.READ_EXTERNAL_STORAGE,
                        },
                        AUTO_BACKUP_PERMISSION_REQUEST
                ));
            }
            return false;
        }

        @JavascriptInterface
        public String list() {
            return autoBackupStore.list();
        }

        @JavascriptInterface
        public String read(String id) {
            return autoBackupStore.read(id);
        }

        @JavascriptInterface
        public String externalStatus() {
            return externalBackupStore.status();
        }

        @JavascriptInterface
        public String saveExternal(String content) {
            return externalBackupStore.save(content);
        }

        @JavascriptInterface
        public void chooseExternalFolder() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                try {
                    startActivityForResult(
                            Intent.createChooser(intent, "Choose backup folder"),
                            EXTERNAL_BACKUP_FOLDER_REQUEST
                    );
                } catch (Exception error) {
                    toast("No file picker is available");
                }
            });
        }

        @JavascriptInterface
        public void clearExternalFolder() {
            externalBackupStore.clear();
            notifyAutoBackupsChanged();
        }
    }

    private boolean hasStorageAccess() {
        return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }

    /** Opens the latest GitHub Release in the system browser, prints and shares. */
    private class AppBridge {
        @JavascriptInterface
        public void openReleases() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(RELEASES_URL)));
                } catch (Exception error) {
                    toast("Could not open the releases page");
                }
            });
        }

        /** Shows the invoice in the Android print dialog, which can save a PDF. */
        @JavascriptInterface
        public void printInvoice(final String html) {
            runOnUiThread(() -> {
                final WebView printer = new WebView(MainActivity.this);
                printer.getSettings().setJavaScriptEnabled(false);
                printer.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        PrintManager manager =
                                (PrintManager) getSystemService(Context.PRINT_SERVICE);
                        if (manager == null) {
                            toast("This phone cannot print");
                            return;
                        }
                        PrintDocumentAdapter adapter =
                                view.createPrintDocumentAdapter("invoice");
                        manager.print("invoice", adapter,
                                new PrintAttributes.Builder().build());
                    }
                });
                printer.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
            });
        }

        /** Hands the invoice text to Viber, Messages or any app that can share. */
        @JavascriptInterface
        public void shareText(final String title, final String text) {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType("text/plain");
                intent.putExtra(Intent.EXTRA_SUBJECT, title);
                intent.putExtra(Intent.EXTRA_TEXT, text);
                try {
                    startActivity(Intent.createChooser(intent, "Share the invoice"));
                } catch (Exception error) {
                    toast("No app can share this");
                }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == AUTO_BACKUP_PERMISSION_REQUEST) {
            String content = pendingAutoBackupContent;
            pendingAutoBackupContent = null;
            if (content != null && hasStorageAccess()) {
                autoBackupStore.save(content);
            }
            notifyAutoBackupsChanged();
            return;
        }
        if (requestCode != CAMERA_REQUEST || pendingCameraRequest == null) {
            return;
        }
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            pendingCameraRequest.grant(pendingCameraRequest.getResources());
        } else {
            pendingCameraRequest.deny();
        }
        pendingCameraRequest = null;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == SAVE_CSV_REQUEST) {
            String content = pendingCsvContent;
            pendingCsvContent = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && content != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    if (out != null) {
                        out.write(content.getBytes(StandardCharsets.UTF_8));
                        out.flush();
                    }
                    toast("Sales file saved");
                } catch (Exception error) {
                    toast("Could not save the sales file");
                }
            }
            return;
        }

        if (requestCode == SAVE_BACKUP_REQUEST) {
            String content = pendingBackupContent;
            pendingBackupContent = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && content != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    if (out != null) {
                        out.write(content.getBytes(StandardCharsets.UTF_8));
                        out.flush();
                    }
                    toast("Backup saved");
                    notifyBackupSaved();
                } catch (Exception error) {
                    toast("Could not save the backup");
                }
            }
            return;
        }

        if (requestCode == EXTERNAL_BACKUP_FOLDER_REQUEST) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri uri = data.getData();
                int flags = data.getFlags()
                        & (Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                if ((flags & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) {
                    toast("Choose a folder the app can write to");
                    return;
                }
                try {
                    getContentResolver().takePersistableUriPermission(uri, flags);
                    externalBackupStore.setTree(uri);
                    toast("Backup folder set");
                    notifyAutoBackupsChanged();
                } catch (SecurityException error) {
                    toast("Could not keep access to that folder");
                }
            }
            return;
        }

        if (requestCode == OPEN_BACKUP_REQUEST) {
            if (pendingFileChooser == null) {
                return;
            }
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            pendingFileChooser.onReceiveValue(results);
            pendingFileChooser = null;
        }
    }

    /** The file picker finishes after the JS call returns, so confirm the save from here. */
    private void notifyBackupSaved() {
        if (webView == null) return;
        webView.post(() -> webView.evaluateJavascript(
                "window.dispatchEvent(new Event('android-backup-saved'))",
                null
        ));
    }

    private void notifyAutoBackupsChanged() {
        if (webView == null) return;
        webView.post(() -> webView.evaluateJavascript(
                "window.dispatchEvent(new Event('android-auto-backups-changed'))",
                null
        ));
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    private static String mimeType(String path) {
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".json")) return "application/json";
        return "text/html";
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
