package com.tally.store;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Saves a text file into a folder the user picks with the phone's folder picker,
 * for phones that block the Documents folder. The folder is remembered, so the
 * next backup or template needs no second pick.
 */
@CapacitorPlugin(name = "FolderSave")
public class FolderSavePlugin extends Plugin {

    private static final String PREFS = "tally_folder";
    private static final String PART = ".part";
    private static final String OLD = ".old";

    @PluginMethod
    public void save(PluginCall call) {
        if (call.getString("name") == null || call.getString("data") == null) {
            call.reject("The file needs a name and some text.");
            return;
        }
        // A test build sends failAt to break one step on purpose. Such a save
        // keeps its folder, so one tap needs one pick.
        String fail = call.getString("failAt", "");
        String folder = prefs().getString("uri", null);
        if (folder != null) {
            if (write(Uri.parse(folder), fail, call)) {
                call.resolve();
                return;
            }
            if (!fail.isEmpty()) {
                call.reject("The test save failed on purpose.");
                return;
            }
        }
        prefs().edit().remove("uri").apply();
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "folderPicked");
    }

    /** A background save: the remembered folder only, so no picker opens. */
    @PluginMethod
    public void saveQuiet(PluginCall call) {
        if (call.getString("name") == null || call.getString("data") == null) {
            call.reject("The file needs a name and some text.");
            return;
        }
        String folder = prefs().getString("uri", null);
        if (folder == null) {
            call.reject("No folder is picked yet.");
            return;
        }
        if (!write(Uri.parse(folder), "", call)) {
            call.reject("That folder did not take the file.");
            return;
        }
        call.resolve();
    }

    /**
     * Reads a file back from the remembered folder, so a restore needs no
     * picker. No permission is asked for: the save that wrote the file kept the
     * folder open.
     */
    @PluginMethod
    public void readQuiet(PluginCall call) {
        String name = call.getString("name");
        if (name == null) {
            call.reject("The file needs a name.");
            return;
        }
        String folder = prefs().getString("uri", null);
        if (folder == null) {
            call.reject("No folder is picked yet.");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        try {
            Uri tree = Uri.parse(folder);
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            Uri file = find(resolver, tree, parent, name);
            if (file == null) {
                call.reject("That file is not in the folder you picked.");
                return;
            }
            try (InputStream in = resolver.openInputStream(file)) {
                if (in == null) {
                    call.reject("That file could not be opened.");
                    return;
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                }
                JSObject answer = new JSObject();
                answer.put("data", out.toString(StandardCharsets.UTF_8.name()));
                call.resolve(answer);
            }
        } catch (Exception error) {
            call.reject("That file could not be read.");
        }
    }

    /** Removes an old copy from the remembered folder, with no picker. */
    @PluginMethod
    public void removeQuiet(PluginCall call) {
        String name = call.getString("name");
        if (name == null) {
            call.reject("The file needs a name.");
            return;
        }
        String folder = prefs().getString("uri", null);
        if (folder == null) {
            call.reject("No folder is picked yet.");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        try {
            Uri tree = Uri.parse(folder);
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            Uri file = find(resolver, tree, parent, name);
            if (file == null) {
                // Already gone, which is what the caller wanted.
                call.resolve();
                return;
            }
            drop(resolver, file);
            call.resolve();
        } catch (Exception error) {
            call.reject("That file could not be removed.");
        }
    }

    /**
     * The names of the files in the remembered folder, so the app can find its
     * own old copies after a reinstall. No permission is asked for: the save that
     * wrote them kept the folder open.
     */
    @PluginMethod
    public void listQuiet(PluginCall call) {
        JSArray names = new JSArray();
        String folder = prefs().getString("uri", null);
        if (folder == null) {
            call.resolve(new JSObject().put("names", names));
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        try {
            Uri tree = Uri.parse(folder);
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent));
            String[] columns = { DocumentsContract.Document.COLUMN_DISPLAY_NAME };
            try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
                if (cursor == null) {
                    call.resolve(new JSObject().put("names", names));
                    return;
                }
                while (cursor.moveToNext()) {
                    String name = cursor.getString(0);
                    if (name != null) {
                        names.put(name);
                    }
                }
            }
            call.resolve(new JSObject().put("names", names));
        } catch (Exception error) {
            call.reject("That folder could not be read.");
        }
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("No folder was picked.");
            return;
        }
        Uri tree = data.getData();
        try {
            ContentResolver resolver = getContext().getContentResolver();
            resolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException ignored) {
            // A picker that does not keep the folder open still takes the file now.
        }
        if (!write(tree, call.getString("failAt", ""), call)) {
            call.reject("That folder did not take the file.");
            return;
        }
        prefs().edit().putString("uri", tree.toString()).apply();
        call.resolve();
    }

    /**
     * Writes the call's file into the folder. The text lands in a ".part" file
     * first, and the old copy keeps its name until that file is complete and its
     * size has been read back, so a save that fails loses nothing.
     *
     * @param fail empty on a normal save; a test build's break step otherwise
     */
    private boolean write(Uri tree, String fail, PluginCall call) {
        ContentResolver resolver = getContext().getContentResolver();
        String name = call.getString("name");
        byte[] bytes = call.getString("data").getBytes(StandardCharsets.UTF_8);
        try {
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            clear(resolver, tree, parent, name);
            String type = call.getString("type", "application/octet-stream");
            Uri fresh = DocumentsContract.createDocument(resolver, parent, type, name + PART);
            if (fresh == null) {
                return false;
            }
            try (OutputStream out = resolver.openOutputStream(fresh)) {
                out.write(bytes);
            }
            if (storedSize(resolver, fresh) == 0) {
                drop(resolver, fresh);
                return false;
            }
            if ("swap".equals(fail)) {
                // With no new file to move, the swap has to put the old one back.
                drop(resolver, fresh);
            }
            return swap(resolver, tree, parent, fresh, name);
        } catch (Exception error) {
            return false;
        }
    }

    /**
     * Puts the new file in place of the old one, and puts the old one back if that
     * fails.
     */
    private boolean swap(ContentResolver resolver, Uri tree, Uri parent, Uri fresh, String name) {
        Uri old = find(resolver, tree, parent, name);
        if (old == null) {
            return rename(resolver, fresh, name);
        }
        // Step the old file aside, so it can go back under its own name.
        if (!rename(resolver, old, name + OLD)) {
            return false;
        }
        if (rename(resolver, fresh, name)) {
            drop(resolver, old);
            return true;
        }
        if (rename(resolver, old, name)) {
            // The old file is back, so the half-written copy can go.
            drop(resolver, fresh);
        }
        return false;
    }

    /** The stored size, or -1 when the folder does not report one. */
    private long storedSize(ContentResolver resolver, Uri file) {
        try (Cursor cursor = resolver.query(file, new String[] { DocumentsContract.Document.COLUMN_SIZE }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) {
                return cursor.getLong(0);
            }
        } catch (Exception ignored) {
            // A folder that does not report sizes still takes the file.
        }
        return -1;
    }

    private Uri find(ContentResolver resolver, Uri tree, Uri parent, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent));
        String[] columns = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME };
        try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
            while (cursor != null && cursor.moveToNext()) {
                if (name.equals(cursor.getString(1))) {
                    return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                }
            }
        } catch (Exception ignored) {
            // A folder that cannot be listed still takes a new file.
        }
        return null;
    }

    private boolean rename(ContentResolver resolver, Uri file, String name) {
        try {
            return DocumentsContract.renameDocument(resolver, file, name) != null;
        } catch (Exception error) {
            return false;
        }
    }

    private void drop(ContentResolver resolver, Uri file) {
        try {
            DocumentsContract.deleteDocument(resolver, file);
        } catch (Exception ignored) {
            // A file that cannot be removed is stepped past by the next save.
        }
    }

    /** Removes the half-written files an earlier failed save left behind. */
    private void clear(ContentResolver resolver, Uri tree, Uri parent, String name) {
        Uri part = find(resolver, tree, parent, name + PART);
        if (part != null) {
            drop(resolver, part);
        }
        Uri old = find(resolver, tree, parent, name + OLD);
        if (old != null) {
            drop(resolver, old);
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
