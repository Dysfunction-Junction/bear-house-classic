package com.bearhouse.app;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/**
 * Holds one share-sheet payload in memory until the web app consumes it.
 * Nothing here is written to disk or to a server by native code.
 */
@CapacitorPlugin(name = "HermesShare")
public class HermesSharePlugin extends Plugin {
    private static final int MAX_IMAGE_BYTES = 2_500_000;
    private static String pendingText;
    private static String pendingSubject;
    private static Uri pendingStream;

    public static void hold(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        pendingText = intent.getStringExtra(Intent.EXTRA_TEXT);
        pendingSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        pendingStream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
    }

    @PluginMethod
    public void consume(PluginCall call) {
        JSObject result = new JSObject();
        result.put("text", pendingText);
        result.put("subject", pendingSubject);
        if (pendingStream != null && getContext() != null) {
            String mediaType = getContext().getContentResolver().getType(pendingStream);
            String image = readStream(pendingStream);
            if (image != null) {
                result.put("imageBase64", image);
                result.put("mediaType", mediaType != null ? mediaType : "image/jpeg");
            }
        }
        pendingText = null;
        pendingSubject = null;
        pendingStream = null;
        call.resolve(result);
    }

    private String readStream(Uri uri) {
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > MAX_IMAGE_BYTES) return null;
                out.write(buf, 0, n);
            }
            return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Exception ignored) {
            return null;
        }
    }
}
