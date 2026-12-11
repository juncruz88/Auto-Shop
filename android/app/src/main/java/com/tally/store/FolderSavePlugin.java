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

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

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
        String folder = prefs().getString("uri", null);
        if (folder != null && write(Uri.parse(folder), call)) {
            call.resolve(new JSObject());
            return;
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
            getContext()
                .getContentResolver()
                .takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException ignored) {
            // A picker that does not keep the folder open still takes the file now.
        }
        if (!write(tree, call)) {
            call.reject("That folder did not take the file.");
            return;
        }
        prefs().edit().putString("uri", tree.toString()).apply();
        call.resolve(new JSObject());
    }

    /**
     * Writes the call's file into the folder. The text lands in a ".part" file
     * first, and the old copy keeps its name until that file is complete and its
     * size has been read back, so a save that fails loses nothing.
     */
    private boolean write(Uri tree, PluginCall call) {
        ContentResolver resolver = getContext().getContentResolver();
        String name = call.getString("name");
        String type = call.getString("type", "application/octet-stream");
        byte[] bytes = call.getString("data").getBytes(StandardCharsets.UTF_8);
        try {
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            // Clear what an earlier failed save may have left behind.
            remove(resolver, tree, parent, name + PART);
            remove(resolver, tree, parent, name + OLD);
            Uri fresh = DocumentsContract.createDocument(resolver, parent, type, name + PART);
            if (fresh == null) {
                return false;
            }
            try (OutputStream out = resolver.openOutputStream(fresh)) {
                out.write(bytes);
            }
            if (storedSize(resolver, fresh) == 0) {
                DocumentsContract.deleteDocument(resolver, fresh);
                return false;
            }
            Uri old = find(resolver, tree, parent, name);
            // Step the old file aside, so the new file can take its name.
            if (old != null && DocumentsContract.renameDocument(resolver, old, name + OLD) == null) {
                return false;
            }
            if (DocumentsContract.renameDocument(resolver, fresh, name) == null) {
                if (old != null) {
                    DocumentsContract.renameDocument(resolver, old, name);
                }
                return false;
            }
            if (old != null) {
                DocumentsContract.deleteDocument(resolver, old);
            }
            return true;
        } catch (Exception error) {
            return false;
        }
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

    private void remove(ContentResolver resolver, Uri tree, Uri parent, String name) {
        Uri file = find(resolver, tree, parent, name);
        if (file == null) {
            return;
        }
        try {
            DocumentsContract.deleteDocument(resolver, file);
        } catch (Exception ignored) {
            // A leftover that cannot be removed is renamed past by the save below.
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
