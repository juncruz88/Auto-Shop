package com.tindahan.pos;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

// Serves the backup file in the app cache, so another app can read the shared file.
// The build has no support library, so this small provider stands in for FileProvider.
public class ShareFiles extends ContentProvider {

    static Uri uriFor(String authority, File file) {
        return new Uri.Builder().scheme("content").authority(authority)
                .appendPath(file.getName()).build();
    }

    private File file(Uri uri) {
        String name = uri.getLastPathSegment();
        if (name == null) return null;
        File f = new File(new File(getContext().getCacheDir(), "share"),
                name.replaceAll("[^A-Za-z0-9._-]", "_"));
        return f.isFile() ? f : null;
    }

    @Override
    public boolean onCreate() { return true; }

    @Override
    public String getType(Uri uri) { return "application/json"; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = file(uri);
        if (f == null) throw new FileNotFoundException(String.valueOf(uri));
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    // Share targets ask for the file name and size.
    @Override
    public Cursor query(Uri uri, String[] cols, String selection, String[] args, String sort) {
        File f = file(uri);
        if (f == null) return null;
        MatrixCursor c = new MatrixCursor(cols != null ? cols
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, 1);
        Object[] row = new Object[c.getColumnCount()];
        for (int i = 0; i < row.length; i++) {
            String col = c.getColumnName(i);
            row[i] = OpenableColumns.DISPLAY_NAME.equals(col) ? f.getName()
                    : OpenableColumns.SIZE.equals(col) ? (Object) f.length() : null;
        }
        c.addRow(row);
        return c;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) { return null; }

    @Override
    public int delete(Uri uri, String selection, String[] args) { return 0; }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) { return 0; }
}
