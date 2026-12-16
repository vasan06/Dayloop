package com.dayloop.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.ClipData;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "DayLoopLocalMedia")
public class DayLoopLocalMediaPlugin extends Plugin {
    private static final String AUTHORITY = "com.android.externalstorage.documents";
    private static final int MAX = 512 * 1024;
    private static final long MAX_OFFSET = (1L << 53) - 1;
    private static final Pattern SCOPE = Pattern.compile("[A-Za-z0-9_-]{1,128}");
    private static final Pattern NAME = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\\.[a-z0-9]{1,10})?");
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("dayloop_local_media", Context.MODE_PRIVATE);
    }

    private ContentResolver resolver() { return getContext().getContentResolver(); }

    private static boolean local(Uri uri) {
        return uri != null && "content".equals(uri.getScheme()) && AUTHORITY.equals(uri.getAuthority())
            && DocumentsContract.isTreeUri(uri);
    }

    private static String key(PluginCall call) {
        String scope = call.getString("scope");
        String purpose = call.getString("purpose", "media");
        if (scope == null || !SCOPE.matcher(scope).matches() || (!"media".equals(purpose) && !"backup".equals(purpose))) {
            throw new IllegalArgumentException("Invalid storage scope or purpose.");
        }
        return purpose + ":" + scope;
    }

    private static String name(PluginCall call) {
        String value = call.getString("name");
        if (value == null || !NAME.matcher(value).matches()) {
            throw new IllegalArgumentException("Invalid DayLoop storage file name.");
        }
        return value;
    }

    private static long offset(PluginCall call) {
        Object value = call.getData().opt("offset");
        if (!(value instanceof Number)) throw new IllegalArgumentException("Invalid file offset.");
        double n = ((Number) value).doubleValue();
        if (n < 0 || n > MAX_OFFSET || n != Math.floor(n)) throw new IllegalArgumentException("Invalid file offset.");
        return (long) n;
    }

    private Uri configured(String key) {
        String raw = prefs().getString(key, null);
        if (raw == null) return null;
        Uri uri = Uri.parse(raw);
        if (!local(uri)) return null;
        for (UriPermission permission : resolver().getPersistedUriPermissions()) {
            if (uri.equals(permission.getUri()) && permission.isReadPermission() && permission.isWritePermission()) {
                return uri;
            }
        }
        return null;
    }

    private Uri tree(PluginCall call) throws IOException {
        Uri uri = configured(key(call));
        if (uri == null) throw new IOException("Choose a local folder in DayLoop first.");
        return uri;
    }

    private static Uri root(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    private String directoryName(Uri tree) throws IOException {
        try (Cursor cursor = resolver().query(root(tree),
                new String[]{Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && Document.MIME_TYPE_DIR.equals(cursor.getString(1))) {
                return cursor.getString(0);
            }
        }
        throw new IOException("The selected local folder is no longer available.");
    }

    private Uri find(Uri tree, String name) throws IOException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        try (Cursor cursor = resolver().query(children,
                new String[]{Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE},
                null, null, null)) {
            if (cursor == null) throw new IOException("Cannot list the selected local folder.");
            while (cursor.moveToNext()) {
                if (!name.equals(cursor.getString(1))) continue;
                if (Document.MIME_TYPE_DIR.equals(cursor.getString(2))) throw new IOException("A folder has this name.");
                return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
            }
        }
        return null;
    }

    private static final JSObject ASYNC_RESULT = new JSObject();

    @FunctionalInterface private interface Work { JSObject run() throws IOException; }

    private void run(PluginCall call, Work work) {
        IO.execute(() -> {
            try {
                JSObject result = work.run();
                if (result == ASYNC_RESULT) return;
                if (result == null) call.resolve(); else call.resolve(result);
            } catch (IllegalArgumentException ex) {
                call.reject("Invalid local storage request.");
            } catch (SecurityException ex) {
                call.reject("Permission to the selected folder was lost. Choose it again in DayLoop.");
            } catch (IOException ex) {
                call.reject(ex.getClass() == IOException.class && ex.getMessage() != null ? ex.getMessage() : "Local storage is unavailable.");
            } catch (RuntimeException ex) {
                call.reject("Local storage is unavailable.");
            }
        });
    }

    @PluginMethod public void pickDirectory(PluginCall call) {
        try {
            key(call);
        } catch (IllegalArgumentException ex) {
            call.reject("Invalid storage scope or purpose.");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        intent.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        startActivityForResult(call, intent, "directoryResult");
    }

    @ActivityCallback private void directoryResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("No folder selected.", "CANCELLED");
            return;
        }
        Uri picked = result.getData().getData();
        if (!local(picked)) {
            call.reject("Choose a device or SD-card folder, not a cloud provider.", "NOT_LOCAL");
            return;
        }
        run(call, () -> {
            String key = key(call);
            String saved = prefs().getString(key, null);
            if (Boolean.TRUE.equals(call.getBoolean("preserveExisting", false)) && saved != null && !saved.equals(picked.toString())) {
                throw new IOException("Choose the same folder to reconnect your existing files.");
            }
            Uri previous = configured(key);
            String label = directoryName(picked);
            resolver().takePersistableUriPermission(picked, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if (!prefs().edit().putString(key, picked.toString()).commit()) {
                releaseUnused(picked);
                throw new IOException("Could not remember the selected folder.");
            }
            if (previous != null && !previous.equals(picked)) releaseUnused(previous);
            return new JSObject().put("name", label);
        });
    }

    private void releaseUnused(Uri uri) {
        if (!prefs().getAll().containsValue(uri.toString())) {
            try {
                resolver().releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (SecurityException ignored) { /* Already revoked. */ }
        }
    }

    @PluginMethod public void status(PluginCall call) {
        run(call, () -> {
            Uri uri = configured(key(call));
            if (uri != null) {
                try {
                    return new JSObject().put("available", true).put("name", directoryName(uri));
                } catch (IOException | SecurityException ignored) { /* Folder removed or revoked. */ }
            }
            return new JSObject().put("available", false);
        });
    }

    private SharedPreferences managedFiles() {
        return getContext().getSharedPreferences("dayloop_local_media_files", Context.MODE_PRIVATE);
    }

    private String fileKey(PluginCall call, Uri tree, String name) {
        return key(call) + "|" + tree + "|" + name;
    }

    @PluginMethod public void writeChunk(PluginCall call) {
        run(call, () -> {
            String name = name(call);
            long position = offset(call);
            String encoded = call.getString("data");
            if (encoded == null || encoded.length() > ((MAX + 2) / 3) * 4 || encoded.length() % 4 != 0) {
                throw new IllegalArgumentException();
            }
            byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
            if (bytes.length > MAX || position + bytes.length > MAX_OFFSET) throw new IllegalArgumentException();
            Uri tree = tree(call);
            Uri file = find(tree, name);
            String managed = fileKey(call, tree, name);
            if (file != null && !file.toString().equals(managedFiles().getString(managed, null))) {
                throw new IOException("A file not created by DayLoop already has this name.");
            }
            if (file == null) {
                if (position != 0) throw new IOException("Cannot append to a missing file.");
                file = DocumentsContract.createDocument(resolver(), root(tree), "application/octet-stream", name);
                if (file == null) throw new IOException("Could not create the local file.");
                if (!file.equals(find(tree, name)) || !managedFiles().edit().putString(managed, file.toString()).commit()) {
                    DocumentsContract.deleteDocument(resolver(), file);
                    throw new IOException("Could not register the new local file.");
                }
            }
            ParcelFileDescriptor fd = resolver().openFileDescriptor(file, "rw");
            if (fd == null) throw new IOException("Could not open the local file.");
            try (ParcelFileDescriptor.AutoCloseOutputStream output = new ParcelFileDescriptor.AutoCloseOutputStream(fd)) {
                FileChannel channel = output.getChannel();
                if (position == 0) channel.truncate(0);
                else if (channel.size() != position) throw new IOException("The local file size does not match the next chunk.");
                channel.position(position);
                ByteBuffer buffer = ByteBuffer.wrap(bytes);
                while (buffer.hasRemaining()) channel.write(buffer);
                channel.force(true);
            }
            return null;
        });
    }

    @PluginMethod public void readChunk(PluginCall call) {
        run(call, () -> {
            String name = name(call);
            long position = offset(call);
            Integer limit = call.getInt("limit");
            if (limit == null || limit < 1 || limit > MAX) throw new IllegalArgumentException();
            Uri tree = tree(call);
            Uri file = find(tree, name);
            if (file == null || !file.toString().equals(managedFiles().getString(fileKey(call, tree, name), null))) {
                throw new IOException("Managed DayLoop file not found.");
            }
            ParcelFileDescriptor fd = resolver().openFileDescriptor(file, "r");
            if (fd == null) throw new IOException("Could not open the local file.");
            try (ParcelFileDescriptor.AutoCloseInputStream input = new ParcelFileDescriptor.AutoCloseInputStream(fd)) {
                FileChannel channel = input.getChannel();
                channel.position(position);
                ByteBuffer buffer = ByteBuffer.allocate(limit);
                while (buffer.hasRemaining() && channel.read(buffer) > 0) { /* Read at most one chunk. */ }
                return new JSObject().put("data", Base64.encodeToString(buffer.array(), 0, buffer.position(), Base64.NO_WRAP))
                    .put("eof", channel.position() >= channel.size());
            }
        });
    }

    @PluginMethod public void openDriveConsent(PluginCall call) {
        Uri url = Uri.parse(call.getString("url", ""));
        if (!"https".equals(url.getScheme()) || !"accounts.google.com".equals(url.getAuthority())
                || !"/o/oauth2/v2/auth".equals(url.getPath()) || url.getFragment() != null) {
            call.reject("Invalid Google consent link.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
                call.resolve();
            } catch (ActivityNotFoundException | SecurityException ex) {
                call.reject("Could not open the browser for Google consent.");
            }
        });
    }

    @PluginMethod public void viewFile(PluginCall call) {
        run(call, () -> {
            String name = name(call);
            if (!"media".equals(call.getString("purpose", "media"))) throw new IllegalArgumentException();
            Uri tree = tree(call);
            Uri file = find(tree, name);
            if (file == null || !file.toString().equals(managedFiles().getString(fileKey(call, tree, name), null))) {
                throw new IOException("Managed DayLoop file not found.");
            }
            String mime = call.getString("mime", "application/octet-stream");
            if (!mime.matches("[a-zA-Z0-9.+_-]{1,100}/[a-zA-Z0-9.+_-]{1,100}")) throw new IllegalArgumentException();
            Intent open = new Intent(Intent.ACTION_VIEW).setDataAndType(file, mime);
            open.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            open.setClipData(ClipData.newRawUri("DayLoop original", file));
            getActivity().runOnUiThread(() -> {
                try {
                    getActivity().startActivity(Intent.createChooser(open, "Open DayLoop file"));
                    call.resolve();
                } catch (ActivityNotFoundException | SecurityException ex) {
                    call.reject("No available app could open this file.");
                }
            });
            return ASYNC_RESULT;
        });
    }

    @PluginMethod public void removeFile(PluginCall call) {
        run(call, () -> {
            String name = name(call);
            Uri tree = tree(call);
            Uri file = find(tree, name);
            String managed = fileKey(call, tree, name);
            if (file != null && !file.toString().equals(managedFiles().getString(managed, null))) {
                throw new IOException("DayLoop cannot remove a file it did not create.");
            }
            if (file != null && !DocumentsContract.deleteDocument(resolver(), file)) {
                throw new IOException("Could not remove the local file.");
            }
            managedFiles().edit().remove(managed).apply();
            return null;
        });
    }
}
