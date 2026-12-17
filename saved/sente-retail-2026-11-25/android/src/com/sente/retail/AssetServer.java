package com.sente.retail;

import android.content.res.AssetManager;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.util.Locale;

/**
 * Tiny loopback HTTP server that serves the bundled app from android_asset/www.
 *
 * The page is served from http://127.0.0.1:PORT instead of file:///android_asset
 * because the camera APIs the scanner uses (getUserMedia and BarcodeDetector) are
 * only available to secure contexts, and loopback addresses count as secure.
 *
 * The port is fixed-ish so the page origin, and therefore the app's localStorage
 * data, stays the same across launches.
 */
public class AssetServer {

    private static final int[] PORTS = {8765, 8766, 8767, 8768};

    private final AssetManager assets;
    private ServerSocket socket;

    public AssetServer(AssetManager assets) {
        this.assets = assets;
    }

    public int start() throws IOException {
        IOException failure = null;
        for (int candidate : PORTS) {
            try {
                socket = new ServerSocket(candidate, 16, InetAddress.getByName("127.0.0.1"));
                Thread thread = new Thread(this::serve, "sente-asset-server");
                thread.setDaemon(true);
                thread.start();
                return candidate;
            } catch (IOException e) {
                failure = e;
            }
        }
        throw failure != null ? failure : new IOException("No local port available");
    }

    public void stop() {
        try {
            if (socket != null) socket.close();
        } catch (IOException ignored) {
            // nothing useful to do while shutting down
        }
    }

    private void serve() {
        while (socket != null && !socket.isClosed()) {
            try (Socket client = socket.accept()) {
                answer(client);
            } catch (IOException ignored) {
                // A dropped connection or shutdown: keep serving.
            }
        }
    }

    private void answer(Socket client) {
        try {
            InputStream in = new BufferedInputStream(client.getInputStream());
            String requestLine = readLine(in);
            if (requestLine == null) return;

            String header;
            int guard = 0;
            while ((header = readLine(in)) != null && !header.isEmpty() && guard++ < 64) {
                // discard request headers
            }

            String[] parts = requestLine.split(" ");
            String target = parts.length > 1 ? parts[1] : "/";
            int query = target.indexOf('?');
            if (query >= 0) target = target.substring(0, query);
            target = URLDecoder.decode(target, "UTF-8");
            if (target.contains("..") || target.equals("/")) target = "/index.html";

            byte[] body;
            try (InputStream asset = assets.open("www" + target)) {
                body = readAll(asset);
            } catch (IOException missing) {
                write(client, 404, "text/plain; charset=utf-8", "Not found".getBytes("UTF-8"));
                return;
            }
            write(client, 200, mime(target), body);
        } catch (IOException ignored) {
            // client went away mid-response
        }
    }

    private void write(Socket client, int code, String type, byte[] body) throws IOException {
        OutputStream out = client.getOutputStream();
        String head = "HTTP/1.1 " + code + (code == 200 ? " OK" : " Not Found") + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Cache-Control: no-store\r\n"
                + "Connection: close\r\n"
                + "\r\n";
        out.write(head.getBytes("UTF-8"));
        out.write(body);
        out.flush();
    }

    private static String mime(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') buffer.write(c);
        }
        if (c == -1 && buffer.size() == 0) return null;
        return buffer.toString("UTF-8");
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        int read;
        while ((read = in.read(chunk)) > 0) out.write(chunk, 0, read);
        return out.toByteArray();
    }
}
