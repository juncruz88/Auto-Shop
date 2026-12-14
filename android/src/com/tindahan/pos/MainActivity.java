package com.tindahan.pos;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilenameFilter;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Comparator;

public class MainActivity extends Activity {

    private static final int REQ_CAMERA = 7;
    private static final int REQ_PICK = 8;
    private static final int REQ_WRITE = 9;
    private static final int KEEP_AUTO = 7;
    private static final String AUTO_PREFIX = "tindahan-auto-";
    // The page shows a clear message when Downloads cannot be read.
    private static final String READ_BLOCKED = "{\"blocked\":true}";

    private WebView web;
    private ValueCallback<Uri[]> picker;
    private boolean storageAsked;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        web = new WebView(this);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);

        web.setWebViewClient(new WebViewClient());
        web.addJavascriptInterface(new Bridge(), "AndroidFile");

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        boolean camera = false;
                        for (String r : request.getResources()) {
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) camera = true;
                        }
                        if (!camera) {
                            request.deny();
                        } else if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                            request.deny();
                        } else {
                            request.grant(request.getResources());
                        }
                    }
                });
            }

            // Without this the page's Import and Restore buttons do nothing.
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "Choose a file"), REQ_PICK);
                    return true;
                } catch (Exception e) {
                    picker = null;
                    return false;
                }
            }
        });

        web.loadUrl("file:///android_asset/pos.html");

        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        getWindow().setStatusBarColor(0xFF101820);
        getWindow().setNavigationBarColor(0xFF101820);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_PICK) {
            ValueCallback<Uri[]> callback = picker;
            picker = null;
            if (callback != null) {
                callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private class Bridge {
        // Both return true only when the bytes really reached the Downloads folder.
        @JavascriptInterface
        public boolean saveFile(String name, String mime, String text) {
            return save(name, mime, text, false);
        }

        @JavascriptInterface
        public boolean saveAutoBackup(String name, String mime, String text) {
            return save(name, mime, text, true);
        }

        // Copies kept inside the app. A cleanup of Downloads cannot touch them.
        @JavascriptInterface
        public String listPrivateBackups() {
            return listOf(privateFiles());
        }

        // Text of the newest copy inside the app, so the page can restore it.
        @JavascriptInterface
        public String readPrivateBackup() {
            File[] files = privateFiles();
            if (files == null || files.length == 0) return "";
            try {
                FileInputStream in = new FileInputStream(files[0]);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                in.close();
                return out.toString("UTF-8");
            } catch (Exception e) {
                return "";
            }
        }

        // Reads the Downloads folder, so the page shows copies that really exist.
        // On Android 9 and older it asks for storage permission once, then says
        // "blocked" until the user allows it, instead of a false empty list.
        @JavascriptInterface
        public String listAutoBackups() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return listModern();
            if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    != PackageManager.PERMISSION_GRANTED) {
                askStorage();
                return READ_BLOCKED;
            }
            return listLegacy();
        }

        // Sends the backup file through the Android share sheet.
        // Returns at once, so a tap never waits. This method also says what
        // happened, so the page needs no answer that could come too late.
        @JavascriptInterface
        public void shareBackup(String name, String mime, String text) {
            final String body = text;
            final String fileName = name == null || name.length() == 0
                    ? "tindahan-backup-" + System.currentTimeMillis() + ".json" : name;
            final String type = mime == null || mime.length() == 0 ? "application/json" : mime;
            final Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(type);
            send.putExtra(Intent.EXTRA_SUBJECT, "Tindahan POS backup");
            // A share with no file would arrive empty, so the sheet is used only
            // when the file is there. Every other case keeps a copy in Downloads.
            final File file = shareFile(fileName, body);
            if (file != null) {
                Uri uri = ShareFiles.uriFor(getPackageName() + ".share", file);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri(file.getName(), uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            // The toast shows over the sheet, where a message inside the page
            // would be hidden.
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (file != null) {
                        try {
                            startActivity(Intent.createChooser(send, "Share backup"));
                            say("Choose an app to send the backup");
                            return;
                        } catch (Exception e) {
                            // No app can take it, so the Downloads copy comes next.
                        }
                    }
                    if (!save(fileName, type, body, false)) {
                        say("Cannot share on this device");
                        return;
                    }
                    say(file == null ? "Cannot share \u2014 saved a backup file in Downloads"
                                     : "No share app \u2014 saved a backup file in Downloads");
                }
            });
        }

        // Sends plain text, such as an utang statement, through the share sheet.
        // The text also goes as a .txt file, because some apps take only the file
        // and some take only the text. Returns at once, so a tap never waits.
        // This method also says what happened, so the page needs no answer.
        @JavascriptInterface
        public void shareText(String subject, String text, String fileName) {
            if (text == null || text.length() == 0) return;
            final String top = subject == null || subject.length() == 0 ? "Tindahan POS" : subject;
            final String body = text;
            final String name = fileName == null || fileName.length() == 0
                    ? "utang-" + System.currentTimeMillis() + ".txt" : fileName;
            final Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_SUBJECT, top);
            send.putExtra(Intent.EXTRA_TEXT, body);
            File file = shareFile(name, body);
            if (file != null) {
                Uri uri = ShareFiles.uriFor(getPackageName() + ".share", file);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri(file.getName(), uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            // The chooser starts on the UI thread and this call returns at once,
            // so the page stays free. A phone toast shows over the sheet, where
            // a message inside the page would be hidden.
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(Intent.createChooser(send, "Send statement"));
                        say("Choose an app to send it");
                    } catch (Exception e) {
                        boolean saved = save(name, "text/plain", body, false);
                        say(saved ? "No share app \u2014 saved a text file in Downloads"
                                  : "Cannot share on this device");
                    }
                }
            });
        }

        // Opens the SMS app with the number and the text ready to send. The user
        // taps send, so the app needs no SMS permission and nothing leaves by itself.
        @JavascriptInterface
        public void sendSms(String phone, String text) {
            if (phone == null || phone.trim().length() == 0) return;
            final Uri to = Uri.parse("smsto:" + phone.trim());
            final String body = text == null ? "" : text;
            // Starts on the UI thread and returns at once, so a tap never waits.
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent send = new Intent(Intent.ACTION_SENDTO, to);
                    send.putExtra("sms_body", body);
                    try {
                        startActivity(send);
                    } catch (Exception e) {
                        say("No SMS app on this phone");
                    }
                }
            });
        }

        // Opens this app's page in Settings, so the user need not hunt menus.
        @JavascriptInterface
        public void openAppSettings() {
            try {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getPackageName())));
            } catch (Exception e) {
                // The page still tells the user to allow storage in Settings.
            }
        }
    }

    // A short phone message that stays visible over other apps.
    private void say(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }

    // Writes the file the share sheet will attach. Old copies stay, so a slow send still works.
    private File shareFile(String name, String text) {
        if (text == null) return null;
        String safe = name == null ? "tindahan-backup.json" : name.replaceAll("[^A-Za-z0-9._-]", "_");
        try {
            File dir = new File(getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) return null;
            File target = new File(dir, safe);
            FileOutputStream out = new FileOutputStream(target);
            out.write(text.getBytes("UTF-8"));
            out.close();
            pruneShare();
            return target;
        } catch (Exception e) {
            return null;
        }
    }

    // Keeps the newest 5 shared files, so a busy month does not fill the cache.
    private void pruneShare() {
        File dir = new File(getCacheDir(), "share");
        File[] files = dir.listFiles();
        if (files == null || files.length <= 5) return;
        Arrays.sort(files, newestFirst());
        for (int i = 5; i < files.length; i++) files[i].delete();
    }

    private boolean save(String name, String mime, String text, boolean auto) {
        if (name == null || text == null) return false;
        String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.length() == 0) safe = "tindahan.txt";
        String type = (mime == null || mime.length() == 0) ? "application/octet-stream" : mime;
        int semi = type.indexOf(';');
        if (semi > 0) type = type.substring(0, semi);

        byte[] bytes;
        try {
            bytes = text.getBytes("UTF-8");
        } catch (Exception e) {
            return false;
        }

        // The copy inside the app goes first, so a Downloads cleanup or a blocked
        // permission still leaves one on the phone.
        if (auto) savePrivate(safe, bytes);
        boolean ok = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? saveModern(safe, type, bytes)
                : saveLegacy(safe, type, bytes);
        if (ok && auto) pruneAuto();
        return ok;
    }

    // Android 10 and newer: MediaStore needs no permission.
    private boolean saveModern(String name, String mime, byte[] bytes) {
        try {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) return false;
            OutputStream out = getContentResolver().openOutputStream(uri);
            if (out == null) {
                getContentResolver().delete(uri, null, null);
                return false;
            }
            out.write(bytes);
            out.close();
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContentResolver().update(uri, done, null, null);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    // Android 9 and older: write the file and ask for storage permission once.
    private boolean saveLegacy(String name, String mime, byte[] bytes) {
        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_WRITE);
                }
            });
            return false;
        }
        File dir = downloadsDir();
        if (dir == null) return false;
        if (!dir.exists() && !dir.mkdirs()) return false;
        File target = freeName(dir, name);
        if (target == null) return false;
        try {
            FileOutputStream out = new FileOutputStream(target);
            out.write(bytes);
            out.close();
            MediaScannerConnection.scanFile(this, new String[]{target.getAbsolutePath()}, new String[]{mime}, null);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private File freeName(File dir, String name) {
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        File f = new File(dir, name);
        for (int i = 1; f.exists(); i++) {
            if (i > 99) return null;
            f = new File(dir, base + " (" + i + ")" + ext);
        }
        return f;
    }

    // Newest automatic copies first, as JSON: [{"name":..,"size":..,"time":..}]
    private String listModern() {
        Cursor c = null;
        try {
            c = getContentResolver().query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[]{
                            MediaStore.MediaColumns.DISPLAY_NAME,
                            MediaStore.MediaColumns.SIZE,
                            MediaStore.MediaColumns.DATE_MODIFIED
                    },
                    MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?",
                    new String[]{AUTO_PREFIX + "%"},
                    MediaStore.MediaColumns.DATE_MODIFIED + " DESC");
            if (c == null) return "[]";
            StringBuilder sb = new StringBuilder("[");
            int n = 0;
            while (c.moveToNext()) {
                if (n++ > 0) sb.append(',');
                sb.append(entry(c.getString(0), c.getLong(1), c.getLong(2) * 1000L));
            }
            return sb.append(']').toString();
        } catch (Exception e) {
            return "[]";
        } finally {
            if (c != null) c.close();
        }
    }

    private String listLegacy() {
        File dir = downloadsDir();
        if (dir == null || !dir.exists()) return "[]";
        File[] files = dir.listFiles(autoFilter());
        if (files == null) return READ_BLOCKED;
        Arrays.sort(files, newestFirst());
        return listOf(files);
    }

    // JSON list of the newest copies from a sorted File[], at most KEEP_AUTO rows.
    private String listOf(File[] files) {
        if (files == null) return "[]";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < files.length && i < KEEP_AUTO; i++) {
            if (i > 0) sb.append(',');
            sb.append(entry(files[i].getName(), files[i].length(), files[i].lastModified()));
        }
        return sb.append(']').toString();
    }

    // Newest copies inside the app first, or null when the folder is not there.
    private File[] privateFiles() {
        File dir = privateDir();
        if (dir == null) return null;
        File[] files = dir.listFiles(autoFilter());
        if (files != null) Arrays.sort(files, newestFirst());
        return files;
    }

    // The app's own backup folder, made when missing, or null.
    private File privateDir() {
        File dir = new File(getFilesDir(), "backups");
        if (!dir.exists() && !dir.mkdirs()) return null;
        return dir;
    }

    // Keeps the newest KEEP_AUTO copies inside the app's own folder.
    private void savePrivate(String name, byte[] bytes) {
        File dir = privateDir();
        if (dir == null) return;
        try {
            FileOutputStream out = new FileOutputStream(new File(dir, name));
            out.write(bytes);
            out.close();
        } catch (Exception e) {
            return; // The Downloads copy is still written.
        }
        File[] files = privateFiles();
        if (files == null) return;
        for (int i = KEEP_AUTO; i < files.length; i++) files[i].delete();
    }

    private String entry(String name, long size, long time) {
        return "{\"name\":\"" + jsonText(name) + "\",\"size\":" + size + ",\"time\":" + time + "}";
    }

    private String jsonText(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '"' || ch == '\\') sb.append('\\').append(ch);
            else if (ch < 32) sb.append(' ');
            else sb.append(ch);
        }
        return sb.toString();
    }

    // Keep only the newest automatic copies, so Downloads does not fill up.
    private void pruneAuto() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            File dir = downloadsDir();
            File[] files = dir == null ? null : dir.listFiles(autoFilter());
            if (files == null || files.length <= KEEP_AUTO) return;
            Arrays.sort(files, newestFirst());
            for (int i = KEEP_AUTO; i < files.length; i++) files[i].delete();
            return;
        }
        Cursor c = null;
        try {
            c = getContentResolver().query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[]{MediaStore.MediaColumns._ID},
                    MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?",
                    new String[]{AUTO_PREFIX + "%"},
                    MediaStore.MediaColumns.DISPLAY_NAME + " DESC");
            if (c == null) return;
            int id = c.getColumnIndex(MediaStore.MediaColumns._ID);
            int seen = 0;
            while (c.moveToNext()) {
                if (++seen <= KEEP_AUTO) continue;
                getContentResolver().delete(ContentUris.withAppendedId(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI, c.getLong(id)), null, null);
            }
        } catch (Exception e) {
            // Old copies left in place is not a failure.
        } finally {
            if (c != null) c.close();
        }
    }

    // One permission prompt per app run; after that the page shows a clear message.
    private void askStorage() {
        if (storageAsked) return;
        storageAsked = true;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_WRITE);
            }
        });
    }

    // Coming back from Settings or the permission dialog shows the real list.
    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.evaluateJavascript("window.refreshAutoFiles&&window.refreshAutoFiles()", null);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_WRITE && web != null) {
            // Show the real list when the user allows, or the clear message when not.
            web.evaluateJavascript("window.refreshAutoFiles&&window.refreshAutoFiles()", null);
        }
    }

    private File downloadsDir() {
        return Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
    }

    private FilenameFilter autoFilter() {
        return new FilenameFilter() {
            @Override
            public boolean accept(File d, String n) {
                return n.startsWith(AUTO_PREFIX) && n.endsWith(".json");
            }
        };
    }

    private Comparator<File> newestFirst() {
        return new Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                return b.getName().compareTo(a.getName());
            }
        };
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
