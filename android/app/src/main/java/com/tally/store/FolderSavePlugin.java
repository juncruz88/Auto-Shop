package com.tally.store;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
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
 * Saves a text file into a folder the user picks with the phone's folder picker.
 *
 * This is the fallback for phones that block the Documents folder. The picked
 * folder is remembered, so the next backup or template goes there without a
 * second question.
 */
@CapacitorPlugin(name = "FolderSave")
public class FolderSavePlugin extends Plugin {

    private static final String PREFS = "tally_folder";
    private static final String KEY = "uri";

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        String text = call.getString("data");
        String type = call.getString("type", "application/octet-stream");
        if (name == null || text == null) {
            call.reject("The file needs a name and some text.");
            return;
        }
        Uri remembered = rememberedFolder();
        if (remembered != null && write(remembered, name, text, type)) {
            call.resolve(new JSObject());
            return;
        }
        forgetFolder();
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        try {
            startActivityForResult(call, intent, "folderPicked");
        } catch (Exception error) {
            call.reject("This phone has no folder picker.");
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
            getContext()
                .getContentResolver()
                .takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException ignored) {
            // A few pickers hand out a folder that does not stay open. The file still lands now.
        }
        String name = call.getString("name");
        String text = call.getString("data");
        String type = call.getString("type", "application/octet-stream");
        if (name == null || text == null || !write(tree, name, text, type)) {
            call.reject("That folder did not take the file.");
            return;
        }
        rememberFolder(tree);
        call.resolve(new JSObject());
    }

    private boolean write(Uri tree, String name, String text, String type) {
        ContentResolver resolver = getContext().getContentResolver();
        try {
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            deleteOld(resolver, tree, parent, name);
            Uri file = DocumentsContract.createDocument(resolver, parent, type, name);
            if (file == null) {
                return false;
            }
            OutputStream out = resolver.openOutputStream(file);
            if (out == null) {
                return false;
            }
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.close();
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    /** A second save of the same month replaces its file instead of making "name (1)". */
    private void deleteOld(ContentResolver resolver, Uri tree, Uri parent, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent));
        String[] columns = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME };
        try (android.database.Cursor cursor = resolver.query(children, columns, null, null, null)) {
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

    private Uri rememberedFolder() {
        String saved = prefs().getString(KEY, null);
        return saved == null ? null : Uri.parse(saved);
    }

    private void rememberFolder(Uri tree) {
        prefs().edit().putString(KEY, tree.toString()).apply();
    }

    private void forgetFolder() {
        prefs().edit().remove(KEY).apply();
    }
}
