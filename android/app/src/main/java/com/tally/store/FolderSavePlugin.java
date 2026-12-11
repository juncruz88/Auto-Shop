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

    /** Writes the call's file into the folder, in place of a file with the same name. */
    private boolean write(Uri tree, PluginCall call) {
        ContentResolver resolver = getContext().getContentResolver();
        String name = call.getString("name");
        try {
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            removeOld(resolver, tree, parent, name);
            String type = call.getString("type", "application/octet-stream");
            Uri file = DocumentsContract.createDocument(resolver, parent, type, name);
            if (file == null) {
                return false;
            }
            try (OutputStream out = resolver.openOutputStream(file)) {
                out.write(call.getString("data").getBytes(StandardCharsets.UTF_8));
            }
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private void removeOld(ContentResolver resolver, Uri tree, Uri parent, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent));
        String[] columns = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME };
        try (Cursor cursor = resolver.query(children, columns, null, null, null)) {
            while (cursor != null && cursor.moveToNext()) {
                if (name.equals(cursor.getString(1))) {
                    DocumentsContract.deleteDocument(resolver, DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0)));
                }
            }
        } catch (Exception ignored) {
            // A folder that cannot be listed still takes a new file.
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
