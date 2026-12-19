package com.tally.store;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

import androidx.core.content.FileProvider;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Sends a text file off the phone with Android's own share sheet, so a backup
 * can go to Drive, email or a chat.
 *
 * The file is written to the app's cache first, and the share sheet gets a
 * temporary read permission for that one file. No storage permission is asked
 * for and nothing is left in the user's folders.
 */
@CapacitorPlugin(name = "ShareFile")
public class ShareFilePlugin extends Plugin {

    @PluginMethod
    public void share(PluginCall call) {
        String name = call.getString("name");
        String data = call.getString("data");
        if (name == null || data == null) {
            call.reject("The file needs a name and some text.");
            return;
        }
        // Only the last part of the name is used, so a path never leaves the cache folder.
        String safe = new File(name).getName();
        if (safe.isEmpty()) {
            call.reject("The file needs a name.");
            return;
        }
        Context context = getContext();
        try {
            File dir = new File(context.getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) {
                call.reject("Tally could not prepare the file to send.");
                return;
            }
            // Old copies are not needed: this one takes the place of any file with the same name.
            File[] stale = dir.listFiles();
            if (stale != null) {
                for (File old : stale) {
                    //noinspection ResultOfMethodCallIgnored
                    old.delete();
                }
            }
            File file = new File(dir, safe);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(data.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
            String type = call.getString("type", "application/octet-stream");

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(type);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            String subject = call.getString("subject");
            if (subject != null) {
                send.putExtra(Intent.EXTRA_SUBJECT, subject);
            }
            String text = call.getString("text");
            if (text != null) {
                send.putExtra(Intent.EXTRA_TEXT, text);
            }
            // The clip data gives every app in the chooser a read grant for this file.
            send.setClipData(ClipData.newUri(context.getContentResolver(), safe, uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            String title = call.getString("title", "Send backup");
            Intent chooser = Intent.createChooser(send, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (getActivity() != null) {
                getActivity().startActivity(chooser);
            } else {
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(chooser);
            }
            call.resolve();
        } catch (ActivityNotFoundException error) {
            call.reject("No app on this phone can send the file.");
        } catch (Exception error) {
            call.reject("Tally could not prepare the file to send.");
        }
    }
}
