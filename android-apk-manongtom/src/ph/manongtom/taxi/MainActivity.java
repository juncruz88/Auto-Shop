package ph.manongtom.taxi;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import android.view.inputmethod.EditorInfo;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Hosts the single-file Manong Tom Taxi app from the APK assets.
 * Requests for app.local are served locally; Supabase and its CDN go to the
 * network untouched. The wrapper also provides the native halves the web app
 * expects: JavaScript dialogs for Clear local data and a save dialog for the
 * blob-backed CSV export.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://app.local/index.html";
    private static final int SAVE_CSV_REQUEST = 41;

    private WebView webView;
    private String downloadHook = "";
    private volatile String pendingCsvName;
    private volatile String pendingCsvContent;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);
        downloadHook = readAsset("download-hook.js");

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setSupportZoom(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        webView.addJavascriptInterface(new DownloadBridge(), "AndroidDownloads");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!"app.local".equals(request.getUrl().getHost())) {
                    return null;
                }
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
            public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Manong Tom Taxi")
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
                        .setOnCancelListener(dialog -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Manong Tom Taxi")
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
                        .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
                        .setOnCancelListener(dialog -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(
                    WebView view,
                    String url,
                    String message,
                    String defaultValue,
                    final JsPromptResult result
            ) {
                final EditText input = new EditText(MainActivity.this);
                input.setSingleLine(true);
                input.setImeOptions(EditorInfo.IME_ACTION_DONE);
                input.setText(defaultValue == null ? "" : defaultValue);
                input.setSelection(input.getText().length());

                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Manong Tom Taxi")
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton(
                                android.R.string.ok,
                                (dialog, which) -> result.confirm(input.getText().toString())
                        )
                        .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
                        .setOnCancelListener(dialog -> result.cancel())
                        .show();
                return true;
            }
        });

        if (savedInstanceState == null) {
            webView.loadUrl(START_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    /** Receives the CSV text read from the page's blob and saves it where the user chooses. */
    private class DownloadBridge {
        @JavascriptInterface
        public void save(final String filename, final String content) {
            if (content == null) return;
            pendingCsvName = csvName(filename);
            pendingCsvContent = content;
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("text/csv");
                intent.putExtra(Intent.EXTRA_TITLE, pendingCsvName);
                try {
                    startActivityForResult(intent, SAVE_CSV_REQUEST);
                } catch (Exception error) {
                    toast("No file picker is available");
                }
            });
        }
    }

    private static String csvName(String filename) {
        String name = filename == null
                ? ""
                : filename.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").trim();
        if (name.isEmpty()) name = "manong-tom-taxi-backup.csv";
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

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode != SAVE_CSV_REQUEST) return;

        String content = pendingCsvContent;
        String name = pendingCsvName;
        pendingCsvContent = null;
        pendingCsvName = null;

        if (resultCode == RESULT_OK && data != null && data.getData() != null && content != null) {
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out != null) {
                    out.write(content.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                }
                toast((name == null ? "CSV" : name) + " saved");
            } catch (Exception error) {
                toast("Could not save the CSV");
            }
        }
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

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        webView.saveState(outState);
        super.onSaveInstanceState(outState);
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
