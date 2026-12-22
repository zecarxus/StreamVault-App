package com.zecarxus.streamvault;

import android.util.Log;

import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.ConnectionPool;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * In-process loopback (127.0.0.1) HTTP media relay backed by OkHttp.
 *
 * Fetches HLS playlists and video segments DIRECTLY from the user's Android device
 * with Referer and Origin headers injected, rewrites nested playlist URLs back to
 * 127.0.0.1, strips fake PNG headers prepended to MPEG-TS segments, and responds
 * with CORS headers so WebView/hls.js playback uses ZERO Render proxy bandwidth.
 */
public final class LocalStreamRelayServer {
    private static final String TAG = "StreamVaultRelay";
    private static final int MAX_M3U8_BYTES = 4 * 1024 * 1024;
    private static final int STREAM_BUFFER_SIZE = 32 * 1024;
    private static final String USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 "
                    + "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    private static final Pattern URI_ATTR_PATTERN = Pattern.compile("URI=\"([^\"]+)\"", Pattern.CASE_INSENSITIVE);
    private static final Pattern M3U8_EXT_PATTERN = Pattern.compile("\\.m3u8(\\?|#|$)", Pattern.CASE_INSENSITIVE);
    private static final Pattern TXT_EXT_PATTERN = Pattern.compile("\\.txt(\\?|#|$)", Pattern.CASE_INSENSITIVE);
    private static final Pattern RANGE_PATTERN = Pattern.compile("^bytes=\\d*-\\d*$");
    private static final byte[] PNG_IEND = new byte[]{
            0x49, 0x45, 0x4e, 0x44, (byte) 0xae, 0x42, 0x60, (byte) 0x82
    };

    private static LocalStreamRelayServer instance;

    private final OkHttpClient client;
    private final String sessionToken;
    private final ExecutorService executor;
    private volatile ServerSocket serverSocket;
    private volatile Thread acceptThread;
    private volatile boolean running = false;
    private volatile int port = -1;

    // Isolated opt-in LAN Wi-Fi TV Share state (OFF by default; zero site bandwidth)
    private volatile ServerSocket lanServerSocket;
    private volatile Thread lanAcceptThread;
    private volatile boolean lanRunning = false;
    private volatile int lanPort = -1;
    private volatile String lanIp = "";
    private volatile String lanToken = "";
    private volatile String lanTargetUrl = "";
    private volatile String lanRefOrigin = null;
    private volatile String lanTitle = "StreamVault TV";
    private volatile boolean lanIsHls = false;

    public static final class LanShareInfo {
        public final boolean active;
        public final String lanIp;
        public final int port;
        public final String watchUrl;
        public final String streamUrl;
        public final String title;

        LanShareInfo(boolean active, String lanIp, int port, String watchUrl, String streamUrl, String title) {
            this.active = active;
            this.lanIp = lanIp;
            this.port = port;
            this.watchUrl = watchUrl;
            this.streamUrl = streamUrl;
            this.title = title;
        }
    }

    private interface RelayUrlBuilder {
        String build(String targetUrl, String refOrigin, boolean isHls, boolean isSegment);
    }

    private LocalStreamRelayServer() {
        this.client = new OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(25, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .followRedirects(true)
                .followSslRedirects(true)
                .retryOnConnectionFailure(true)
                .connectionPool(new ConnectionPool(12, 60, TimeUnit.SECONDS))
                .build();
        this.sessionToken = generateToken();
        this.executor = Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "sv-relay-worker");
            t.setDaemon(true);
            return t;
        });
    }

    public static synchronized LocalStreamRelayServer getInstance() {
        if (instance == null) {
            instance = new LocalStreamRelayServer();
        }
        return instance;
    }

    private static String generateToken() {
        byte[] bytes = new byte[12];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    public synchronized boolean start() {
        if (running && serverSocket != null && !serverSocket.isClosed() && port > 0) {
            return true;
        }
        try {
            InetAddress loopback = InetAddress.getByName("127.0.0.1");
            ServerSocket ss = new ServerSocket();
            ss.setReuseAddress(true);
            ss.bind(new InetSocketAddress(loopback, 0), 64);
            this.serverSocket = ss;
            this.port = ss.getLocalPort();
            this.running = true;

            Thread t = new Thread(this::acceptLoop, "sv-relay-accept");
            t.setDaemon(true);
            this.acceptThread = t;
            t.start();
            Log.i(TAG, "Local direct relay started on 127.0.0.1:" + this.port);
            return true;
        } catch (IOException e) {
            Log.e(TAG, "Failed to start local direct relay", e);
            this.running = false;
            this.port = -1;
            return false;
        }
    }

    public synchronized void stop() {
        running = false;
        port = -1;
        ServerSocket ss = this.serverSocket;
        this.serverSocket = null;
        if (ss != null) {
            try {
                ss.close();
            } catch (IOException ignored) {
            }
        }
        if (acceptThread != null) {
            acceptThread.interrupt();
            acceptThread = null;
        }
        stopLanTvShare();
    }

    public synchronized LanShareInfo startLanTvShare(String rawUrl, String rawRef, String rawTitle, boolean isHls) {
        URI targetUri = validatePublicHttpUri(rawUrl != null ? rawUrl.trim() : "");
        if (targetUri == null) {
            throw new IllegalArgumentException("Invalid or private stream URL.");
        }

        String safeRef = null;
        if (rawRef != null && !rawRef.trim().isEmpty()) {
            URI refUri = validatePublicHttpUri(rawRef.trim());
            if (refUri != null) {
                safeRef = extractOrigin(refUri);
            }
        }

        String ip = findLocalWifiIpv4();
        if (ip == null || ip.isEmpty()) {
            throw new IllegalStateException("No local Wi-Fi network found. Connect your phone and TV to the same Wi-Fi (or enable hotspot) first.");
        }

        // Reuse existing LAN socket if open, just rotate token & update shared target
        if (!lanRunning || lanServerSocket == null || lanServerSocket.isClosed() || lanPort <= 0) {
            try {
                ServerSocket ss = new ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new InetSocketAddress(InetAddress.getByName("0.0.0.0"), 0), 64);
                this.lanServerSocket = ss;
                this.lanPort = ss.getLocalPort();
                this.lanRunning = true;

                Thread t = new Thread(this::lanAcceptLoop, "sv-lan-tv-accept");
                t.setDaemon(true);
                this.lanAcceptThread = t;
                t.start();
                Log.i(TAG, "LAN TV Share started on " + ip + ":" + this.lanPort);
            } catch (IOException e) {
                Log.e(TAG, "Failed to start LAN TV Share", e);
                this.lanRunning = false;
                this.lanPort = -1;
                throw new IllegalStateException("Could not open local Wi-Fi share port on this device.");
            }
        }

        this.lanIp = ip;
        this.lanToken = generateToken().substring(0, 10);
        this.lanTargetUrl = targetUri.toString();
        this.lanRefOrigin = safeRef;
        String cleanTitle = (rawTitle != null && !rawTitle.trim().isEmpty()) ? rawTitle.trim() : "StreamVault TV";
        this.lanTitle = cleanTitle.length() > 120 ? cleanTitle.substring(0, 120) : cleanTitle;
        this.lanIsHls = isHls;

        return getLanTvShareInfo();
    }

    public synchronized void stopLanTvShare() {
        lanRunning = false;
        lanPort = -1;
        lanIp = "";
        lanToken = "";
        lanTargetUrl = "";
        lanRefOrigin = null;
        ServerSocket ss = this.lanServerSocket;
        this.lanServerSocket = null;
        if (ss != null) {
            try {
                ss.close();
            } catch (IOException ignored) {
            }
        }
        if (lanAcceptThread != null) {
            lanAcceptThread.interrupt();
            lanAcceptThread = null;
        }
    }

    public LanShareInfo getLanTvShareInfo() {
        if (!lanRunning || lanPort <= 0 || lanIp.isEmpty() || lanToken.isEmpty() || lanTargetUrl.isEmpty()) {
            return new LanShareInfo(false, "", -1, "", "", "");
        }
        String base = "http://" + lanIp + ":" + lanPort;
        return new LanShareInfo(
                true,
                lanIp,
                lanPort,
                base + "/tv/" + lanToken,
                base + "/stream/" + lanToken,
                lanTitle
        );
    }

    private String buildLanSegmentUrl(String targetUrl, String refOrigin, boolean isHls, boolean isSegment) {
        if (!lanRunning || lanPort <= 0 || lanIp.isEmpty() || lanToken.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder("http://").append(lanIp).append(':').append(lanPort)
                .append("/seg/").append(lanToken)
                .append("?url=").append(urlEncode(targetUrl.trim()));
        if (refOrigin != null && !refOrigin.trim().isEmpty()) {
            sb.append("&ref=").append(urlEncode(refOrigin.trim()));
        }
        if (isHls) {
            sb.append("&hls=1");
        }
        if (isSegment) {
            sb.append("&seg=1");
        }
        return sb.toString();
    }

    private void lanAcceptLoop() {
        while (lanRunning) {
            ServerSocket ss = this.lanServerSocket;
            if (ss == null || ss.isClosed()) {
                break;
            }
            try {
                Socket socket = ss.accept();
                InetAddress remote = socket.getInetAddress();
                if (!isPrivateLanAddress(remote)) {
                    socket.close();
                    continue;
                }
                socket.setTcpNoDelay(true);
                socket.setSoTimeout(30_000);
                executor.execute(() -> handleLanClient(socket));
            } catch (IOException e) {
                if (lanRunning) {
                    Log.w(TAG, "LAN TV Share accept error: " + e.getMessage());
                }
            }
        }
    }

    private void handleLanClient(Socket socket) {
        try (Socket s = socket;
             InputStream in = s.getInputStream();
             OutputStream out = new BufferedOutputStream(s.getOutputStream(), STREAM_BUFFER_SIZE)) {

            BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.US_ASCII));
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                sendJsonError(out, 400, "Bad Request", "Malformed request line.");
                return;
            }

            String method = parts[0].toUpperCase(Locale.ROOT);
            String fullPath = parts[1];

            Map<String, String> reqHeaders = new HashMap<>();
            String headerLine;
            while ((headerLine = reader.readLine()) != null && !headerLine.isEmpty()) {
                int colon = headerLine.indexOf(':');
                if (colon > 0) {
                    String name = headerLine.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                    String val = headerLine.substring(colon + 1).trim();
                    reqHeaders.put(name, val);
                }
            }

            if ("OPTIONS".equals(method)) {
                sendCorsPreflight(out);
                return;
            }

            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendJsonError(out, 405, "Method Not Allowed", "Only GET/HEAD/OPTIONS supported.");
                return;
            }

            int qIdx = fullPath.indexOf('?');
            String pathOnly = qIdx >= 0 ? fullPath.substring(0, qIdx) : fullPath;
            String queryStr = qIdx >= 0 ? fullPath.substring(qIdx + 1) : "";

            String activeToken = this.lanToken;
            if (!lanRunning || activeToken.isEmpty()) {
                sendJsonError(out, 404, "Not Found", "TV share is not active.");
                return;
            }

            // 1. Clean fullscreen TV Player HTML hosted straight from the phone (0 site bandwidth)
            if (("/tv/" + activeToken).equals(pathOnly)) {
                String streamUrl = "http://" + this.lanIp + ":" + this.lanPort + "/stream/" + activeToken;
                byte[] html = buildTvPlayerHtml(this.lanTitle, streamUrl, this.lanIsHls)
                        .getBytes(StandardCharsets.UTF_8);
                writeResponseHeaders(out, 200, "OK", "text/html; charset=utf-8",
                        html.length, null, null, null, "no-store");
                if (!"HEAD".equals(method)) {
                    out.write(html);
                }
                out.flush();
                return;
            }

            // 2. Primary stream endpoint (locked to the shared movie/match only)
            if (("/stream/" + activeToken).equals(pathOnly)) {
                String sharedUrl = this.lanTargetUrl;
                String sharedRef = this.lanRefOrigin;
                boolean sharedHls = this.lanIsHls;
                URI targetUri = validatePublicHttpUri(sharedUrl);
                if (targetUri == null) {
                    sendJsonError(out, 404, "Not Found", "No active stream shared.");
                    return;
                }
                proxyUpstreamRequest(method, reqHeaders, out, targetUri, sharedRef, sharedHls, false,
                        this::buildLanSegmentUrl);
                return;
            }

            // 3. Rewritten child playlist / segment endpoint for HLS playback on the TV
            if (("/seg/" + activeToken).equals(pathOnly)) {
                Map<String, String> query = parseQueryParams(queryStr);
                String rawUrl = query.get("url");
                if (rawUrl == null || rawUrl.isEmpty()) {
                    sendJsonError(out, 400, "Bad Request", "Missing url parameter.");
                    return;
                }
                URI targetUri = validatePublicHttpUri(rawUrl);
                if (targetUri == null) {
                    sendJsonError(out, 400, "Bad Request", "Disallowed or invalid upstream URL.");
                    return;
                }
                String safeRefOrigin = null;
                String rawRef = query.get("ref");
                if (rawRef != null && !rawRef.trim().isEmpty()) {
                    URI refUri = validatePublicHttpUri(rawRef.trim());
                    if (refUri != null) {
                        safeRefOrigin = extractOrigin(refUri);
                    }
                }
                if (safeRefOrigin == null) {
                    safeRefOrigin = this.lanRefOrigin;
                }
                boolean isSegmentRelay = "1".equals(query.get("seg"));
                boolean isHlsFlag = "1".equals(query.get("hls"));
                proxyUpstreamRequest(method, reqHeaders, out, targetUri, safeRefOrigin, isHlsFlag, isSegmentRelay,
                        this::buildLanSegmentUrl);
                return;
            }

            sendJsonError(out, 403, "Forbidden", "Invalid or expired TV share link.");
        } catch (IOException e) {
            Log.d(TAG, "LAN TV connection ended: " + e.getMessage());
        } catch (Throwable t) {
            Log.w(TAG, "LAN TV error: " + t.getMessage());
        }
    }

    private static boolean isPrivateLanAddress(InetAddress addr) {
        if (addr == null) return false;
        if (addr.isLoopbackAddress() || addr.isSiteLocalAddress() || addr.isLinkLocalAddress()) {
            return true;
        }
        byte[] raw = addr.getAddress();
        if (raw.length == 4) {
            int a = raw[0] & 0xff;
            int b = raw[1] & 0xff;
            return a == 10
                    || a == 127
                    || (a == 192 && b == 168)
                    || (a == 172 && b >= 16 && b <= 31)
                    || (a == 169 && b == 254);
        }
        if (raw.length == 16) {
            int first = raw[0] & 0xff;
            // Unique local IPv6 fc00::/7
            return (first & 0xfe) == 0xfc;
        }
        return false;
    }

    private static String findLocalWifiIpv4() {
        String bestFallback = null;
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces != null && interfaces.hasMoreElements()) {
                NetworkInterface nif = interfaces.nextElement();
                if (!nif.isUp() || nif.isLoopback() || nif.isVirtual()) continue;
                String name = nif.getName() != null ? nif.getName().toLowerCase(Locale.ROOT) : "";
                boolean isPreferred = name.startsWith("wlan") || name.startsWith("ap")
                        || name.startsWith("eth") || name.startsWith("swlan");
                Enumeration<InetAddress> addrs = nif.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress()) continue;
                    if (!addr.isSiteLocalAddress()) continue;
                    String host = addr.getHostAddress();
                    if (host == null || host.isEmpty()) continue;
                    if (isPreferred) {
                        return host;
                    }
                    if (bestFallback == null) {
                        bestFallback = host;
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Unable to discover local Wi-Fi IP: " + e.getMessage());
        }
        return bestFallback;
    }

    private static String escapeHtml(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }

    private static String escapeJsString(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("'", "\\'")
                .replace("\r", "")
                .replace("\n", " ")
                .replace("<", "\\u003c");
    }

    private static String buildTvPlayerHtml(String title, String streamUrl, boolean isHls) {
        String safeTitle = escapeHtml(title);
        String jsStreamUrl = escapeJsString(streamUrl);
        return "<!doctype html><html lang=\"en\"><head>"
                + "<meta charset=\"utf-8\"/>"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/>"
                + "<title>" + safeTitle + " — StreamVault TV</title>"
                + "<style>"
                + "*{box-sizing:border-box;margin:0;padding:0}"
                + "html,body{width:100%;height:100%;background:#000;color:#fff;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}"
                + ".wrap{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000}"
                + "video{width:100%;height:100%;object-fit:contain;background:#000}"
                + ".bar{position:fixed;left:0;right:0;top:0;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 22px;background:linear-gradient(180deg,rgba(0,0,0,.85),transparent);transition:opacity .25s}"
                + ".bar.hide{opacity:0;pointer-events:none}"
                + ".title{font-size:18px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"
                + ".badge{font-size:12px;color:#34d399;white-space:nowrap;border:1px solid rgba(52,211,153,.4);background:rgba(16,185,129,.12);padding:4px 10px;border-radius:999px}"
                + ".actions{display:flex;align-items:center;gap:10px}"
                + "button{background:rgba(255,255,255,.14);color:#fff;border:1px solid rgba(255,255,255,.28);border-radius:10px;padding:8px 14px;font-size:14px;font-weight:600;cursor:pointer}"
                + "button:focus,button:hover{outline:none;border-color:#f59e0b;background:rgba(245,158,11,.28)}"
                + ".msg{position:fixed;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;background:rgba(0,0,0,.9);padding:24px;text-align:center;gap:12px}"
                + ".msg.show{display:flex}"
                + ".url{font-family:monospace;font-size:12px;color:#cbd5e1;word-break:break-all;max-width:90vw}"
                + "</style></head><body>"
                + "<div class=\"wrap\">"
                + "<video id=\"v\" controls autoplay playsinline></video>"
                + "<div id=\"bar\" class=\"bar\">"
                + "<div class=\"title\">" + safeTitle + "</div>"
                + "<div class=\"actions\">"
                + "<span class=\"badge\">Direct Wi-Fi · Ad-Free</span>"
                + "<button id=\"fsBtn\" type=\"button\">Fullscreen</button>"
                + "</div></div>"
                + "<div id=\"msg\" class=\"msg\">"
                + "<div style=\"font-size:18px;font-weight:700\">Stream couldn't play in this TV browser</div>"
                + "<div style=\"font-size:13px;color:#94a3b8;max-width:460px\">Keep StreamVault open on your phone and try VLC/Cast app or Screen Mirroring.</div>"
                + "<div class=\"url\">" + escapeHtml(streamUrl) + "</div>"
                + "<button id=\"retryBtn\" type=\"button\">Retry</button>"
                + "</div></div>"
                + "<script>"
                + "(function(){"
                + "var v=document.getElementById('v'),bar=document.getElementById('bar'),msg=document.getElementById('msg'),fsBtn=document.getElementById('fsBtn'),retryBtn=document.getElementById('retryBtn');"
                + "var src='" + jsStreamUrl + "',isHls=" + (isHls ? "true" : "false") + ",hideT=null;"
                + "function showBar(){bar.classList.remove('hide');clearTimeout(hideT);hideT=setTimeout(function(){if(!v.paused)bar.classList.add('hide');},3500);}"
                + "function showErr(){msg.classList.add('show');}"
                + "function loadScript(u,cb){var s=document.createElement('script');s.src=u;s.onload=cb;s.onerror=showErr;document.head.appendChild(s);}"
                + "function start(){msg.classList.remove('show');"
                + "if(isHls&&!v.canPlayType('application/vnd.apple.mpegurl')){"
                + "loadScript('https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js',function(){"
                + "if(window.Hls&&window.Hls.isSupported()){var h=new window.Hls({enableWorker:true,lowLatencyMode:false});h.loadSource(src);h.attachMedia(v);h.on(window.Hls.Events.MANIFEST_PARSED,function(){v.play().catch(function(){});});h.on(window.Hls.Events.ERROR,function(e,d){if(d&&d.fatal)showErr();});}"
                + "else{v.src=src;v.play().catch(function(){});}});"
                + "}else{v.src=src;v.play().catch(function(){});}}"
                + "fsBtn.onclick=function(){if(document.fullscreenElement){document.exitFullscreen&&document.exitFullscreen();}else{var el=document.documentElement;(el.requestFullscreen||el.webkitRequestFullscreen).call(el);}};"
                + "retryBtn.onclick=start;"
                + "v.onerror=showErr;"
                + "document.addEventListener('mousemove',showBar);"
                + "document.addEventListener('touchstart',showBar);"
                + "document.addEventListener('keydown',function(e){showBar();"
                + "if(e.key==='ArrowLeft'){v.currentTime=Math.max(0,v.currentTime-10);}"
                + "else if(e.key==='ArrowRight'){v.currentTime=(v.duration||v.currentTime+10)<v.currentTime+10?(v.duration||v.currentTime+10):v.currentTime+10;}"
                + "else if(e.key===' '||e.key==='MediaPlayPause'){e.preventDefault();if(v.paused)v.play();else v.pause();}"
                + "else if(e.key==='f'||e.key==='F'){fsBtn.click();}});"
                + "start();showBar();"
                + "})();</script></body></html>";
    }

    public boolean isRunning() {
        return running && serverSocket != null && !serverSocket.isClosed() && port > 0;
    }

    public int getPort() {
        return port;
    }

    public String getBaseUrl() {
        if (!isRunning()) return "";
        return "http://127.0.0.1:" + port + "/relay/" + sessionToken;
    }

    public String buildRelayUrl(String targetUrl, String refOrigin, boolean isHls, boolean isSegment) {
        if (!isRunning()) {
            start();
        }
        if (!isRunning() || targetUrl == null || targetUrl.trim().isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder(getBaseUrl());
        sb.append("?url=").append(urlEncode(targetUrl.trim()));
        if (refOrigin != null && !refOrigin.trim().isEmpty()) {
            sb.append("&ref=").append(urlEncode(refOrigin.trim()));
        }
        if (isHls) {
            sb.append("&hls=1");
        }
        if (isSegment) {
            sb.append("&seg=1");
        }
        return sb.toString();
    }

    private void acceptLoop() {
        while (running) {
            ServerSocket ss = this.serverSocket;
            if (ss == null || ss.isClosed()) {
                break;
            }
            try {
                Socket socket = ss.accept();
                socket.setTcpNoDelay(true);
                socket.setSoTimeout(30_000);
                executor.execute(() -> handleClient(socket));
            } catch (IOException e) {
                if (running) {
                    Log.w(TAG, "Relay accept error: " + e.getMessage());
                }
            }
        }
    }

    private void handleClient(Socket socket) {
        try (Socket s = socket;
             InputStream in = s.getInputStream();
             OutputStream out = new BufferedOutputStream(s.getOutputStream(), STREAM_BUFFER_SIZE)) {

            BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.US_ASCII));
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                sendJsonError(out, 400, "Bad Request", "Malformed request line.");
                return;
            }

            String method = parts[0].toUpperCase(Locale.ROOT);
            String fullPath = parts[1];

            Map<String, String> reqHeaders = new HashMap<>();
            String headerLine;
            while ((headerLine = reader.readLine()) != null && !headerLine.isEmpty()) {
                int colon = headerLine.indexOf(':');
                if (colon > 0) {
                    String name = headerLine.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                    String val = headerLine.substring(colon + 1).trim();
                    reqHeaders.put(name, val);
                }
            }

            if ("OPTIONS".equals(method)) {
                sendCorsPreflight(out);
                return;
            }

            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendJsonError(out, 405, "Method Not Allowed", "Only GET/HEAD/OPTIONS supported.");
                return;
            }

            int qIdx = fullPath.indexOf('?');
            String pathOnly = qIdx >= 0 ? fullPath.substring(0, qIdx) : fullPath;
            String queryStr = qIdx >= 0 ? fullPath.substring(qIdx + 1) : "";

            String expectedPrefix = "/relay/" + sessionToken;
            if ("/health".equals(pathOnly)) {
                byte[] okBytes = "{\"ok\":true}".getBytes(StandardCharsets.UTF_8);
                writeResponseHeaders(out, 200, "OK", "application/json; charset=utf-8",
                        okBytes.length, null, null, null, "no-store");
                if (!"HEAD".equals(method)) {
                    out.write(okBytes);
                }
                out.flush();
                return;
            }

            if (!expectedPrefix.equals(pathOnly)) {
                sendJsonError(out, 403, "Forbidden", "Invalid relay session token.");
                return;
            }

            Map<String, String> query = parseQueryParams(queryStr);
            String rawUrl = query.get("url");
            if (rawUrl == null || rawUrl.isEmpty()) {
                sendJsonError(out, 400, "Bad Request", "Missing url parameter.");
                return;
            }

            URI targetUri = validatePublicHttpUri(rawUrl);
            if (targetUri == null) {
                sendJsonError(out, 400, "Bad Request", "Disallowed or invalid upstream URL.");
                return;
            }

            String safeRefOrigin = null;
            String rawRef = query.get("ref");
            if (rawRef != null && !rawRef.trim().isEmpty()) {
                URI refUri = validatePublicHttpUri(rawRef.trim());
                if (refUri != null) {
                    safeRefOrigin = extractOrigin(refUri);
                }
            }

            boolean isSegmentRelay = "1".equals(query.get("seg"));
            boolean isHlsFlag = "1".equals(query.get("hls"));

            proxyUpstreamRequest(method, reqHeaders, out, targetUri, safeRefOrigin, isHlsFlag, isSegmentRelay,
                    this::buildRelayUrl);
        } catch (IOException e) {
            // Client closed connection mid-stream or upstream timed out
            Log.d(TAG, "Relay connection ended: " + e.getMessage());
        } catch (Throwable t) {
            Log.w(TAG, "Relay error: " + t.getMessage());
        }
    }

    private void proxyUpstreamRequest(
            String method,
            Map<String, String> reqHeaders,
            OutputStream out,
            URI targetUri,
            String safeRefOrigin,
            boolean isHlsFlag,
            boolean isSegmentRelay,
            RelayUrlBuilder urlBuilder
    ) throws IOException {
        Request.Builder reqBuilder = new Request.Builder()
                .url(targetUri.toString())
                .header("User-Agent", USER_AGENT)
                .header("Accept", "*/*")
                .header("Accept-Language", "en-US,en;q=0.9");

        String rangeHeader = reqHeaders.get("range");
        if (rangeHeader != null && RANGE_PATTERN.matcher(rangeHeader).matches()) {
            reqBuilder.header("Range", rangeHeader);
        }
        if (safeRefOrigin != null) {
            reqBuilder.header("Referer", safeRefOrigin + "/");
            reqBuilder.header("Origin", safeRefOrigin);
        }

        if ("HEAD".equals(method)) {
            reqBuilder.head();
        }

        try (Response upstream = client.newCall(reqBuilder.build()).execute()) {
            String finalUrl = upstream.request().url().toString();
            String rawContentType = upstream.header("Content-Type");
            String contentType = (rawContentType != null ? rawContentType : "application/octet-stream")
                    .toLowerCase(Locale.ROOT);

            if ("HEAD".equals(method)) {
                writeResponseHeaders(out, upstream.code(), safeReason(upstream.code()),
                        rawContentType != null ? rawContentType : "application/octet-stream",
                        parseContentLength(upstream.header("Content-Length")),
                        upstream.header("Content-Range"),
                        upstream.header("Accept-Ranges"),
                        upstream.header("Cache-Control"),
                        null);
                out.flush();
                return;
            }

            ResponseBody body = upstream.body();
            if (body == null) {
                writeResponseHeaders(out, upstream.code(), safeReason(upstream.code()),
                        "application/octet-stream", 0, null, null, null, null);
                out.flush();
                return;
            }

            boolean isActiveDocMime = contentType.contains("text/html")
                    || contentType.contains("application/xhtml")
                    || contentType.contains("javascript");

            boolean maybePlaylistByExt = isHlsFlag
                    || M3U8_EXT_PATTERN.matcher(finalUrl).find()
                    || contentType.contains("mpegurl");
            boolean maybeTextPlaylist = contentType.contains("text/plain");

            String effectiveRefOrigin = safeRefOrigin != null ? safeRefOrigin : extractOrigin(finalUrl);

            if (!isSegmentRelay && (maybePlaylistByExt || maybeTextPlaylist)) {
                String text = readTextUpTo(body.byteStream(), MAX_M3U8_BYTES);
                String trimmedStart = stripBom(text).trim();
                boolean isValidM3u8 = trimmedStart.startsWith("#EXTM3U")
                        || (!isActiveDocMime && (M3U8_EXT_PATTERN.matcher(finalUrl).find()
                        || contentType.contains("mpegurl")));

                if (isValidM3u8) {
                    String rewritten = rewriteM3u8Playlist(text, finalUrl, effectiveRefOrigin, urlBuilder);
                    byte[] payload = rewritten.getBytes(StandardCharsets.UTF_8);
                    writeResponseHeaders(out, 200, "OK",
                            "application/vnd.apple.mpegurl; charset=utf-8",
                            payload.length, null, null, null, "no-store");
                    out.write(payload);
                    out.flush();
                    return;
                }

                if (isActiveDocMime) {
                    sendJsonError(out, 415, "Unsupported Media Type",
                            "Active web documents cannot be relayed.");
                    return;
                }

                byte[] textBytes = text.getBytes(StandardCharsets.UTF_8);
                writeResponseHeaders(out, upstream.code(), safeReason(upstream.code()),
                        rawContentType != null ? rawContentType : "text/plain; charset=utf-8",
                        textBytes.length, null, null, null, null);
                out.write(textBytes);
                out.flush();
                return;
            }

            if (isActiveDocMime && !isSegmentRelay) {
                sendJsonError(out, 415, "Unsupported Media Type",
                        "Active web documents cannot be relayed.");
                return;
            }

            InputStream upStream = body.byteStream();

            if (isSegmentRelay) {
                handleSegmentStream(upstream, upStream, out, isActiveDocMime);
                return;
            }

            // Catch disguised #EXTM3U playlists served as image/*, text/css, or octet-stream
            boolean mayDisguiseManifest = rangeHeader == null
                    && (contentType.startsWith("image/")
                    || contentType.contains("text/css")
                    || contentType.contains("octet-stream"));

            if (mayDisguiseManifest) {
                byte[] peek = readUpToBytes(upStream, 256);
                String peekStr = stripBom(new String(peek, StandardCharsets.UTF_8)).trim();
                if (peekStr.startsWith("#EXTM3U")) {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream(Math.min(MAX_M3U8_BYTES, 65536));
                    baos.write(peek, 0, peek.length);
                    byte[] buf = new byte[8192];
                    int total = peek.length;
                    int n;
                    while (total < MAX_M3U8_BYTES && (n = upStream.read(buf)) != -1) {
                        int toWrite = Math.min(n, MAX_M3U8_BYTES - total);
                        baos.write(buf, 0, toWrite);
                        total += toWrite;
                    }
                    String rewritten = rewriteM3u8Playlist(
                            baos.toString(StandardCharsets.UTF_8.name()),
                            finalUrl,
                            effectiveRefOrigin,
                            urlBuilder);
                    byte[] payload = rewritten.getBytes(StandardCharsets.UTF_8);
                    writeResponseHeaders(out, 200, "OK",
                            "application/vnd.apple.mpegurl; charset=utf-8",
                            payload.length, null, null, null, "no-store");
                    out.write(payload);
                    out.flush();
                    return;
                }

                writeResponseHeaders(out, upstream.code(), safeReason(upstream.code()),
                        rawContentType != null ? rawContentType : "application/octet-stream",
                        parseContentLength(upstream.header("Content-Length")),
                        upstream.header("Content-Range"),
                        upstream.header("Accept-Ranges"),
                        upstream.header("Cache-Control"),
                        null);
                if (peek.length > 0) {
                    out.write(peek);
                }
                pipeStream(upStream, out);
                return;
            }

            writeResponseHeaders(out, upstream.code(), safeReason(upstream.code()),
                    rawContentType != null ? rawContentType : "application/octet-stream",
                    parseContentLength(upstream.header("Content-Length")),
                    upstream.header("Content-Range"),
                    upstream.header("Accept-Ranges"),
                    upstream.header("Cache-Control"),
                    null);
            pipeStream(upStream, out);
        }
    }

    private void handleSegmentStream(
            Response upstream,
            InputStream upStream,
            OutputStream out,
            boolean isActiveDocMime
    ) throws IOException {
        byte[] headBuf = readUpToBytes(upStream, 512);
        int tsOffset = -1;
        String detectedContentType = null;

        // Check MPEG-TS sync cadence (0x47 at i and i+188) or fake PNG wrapper before TS bytes
        if (headBuf.length > 0 && (headBuf[0] & 0xff) == 0x47
                && (headBuf.length < 189 || (headBuf[188] & 0xff) == 0x47)) {
            tsOffset = 0;
            detectedContentType = "video/mp2t";
        } else if (headBuf.length > 196) {
            int iendPos = indexOfBytes(headBuf, PNG_IEND, Math.min(512, headBuf.length));
            if (iendPos != -1) {
                int afterIend = iendPos + PNG_IEND.length;
                if (afterIend < headBuf.length && (headBuf[afterIend] & 0xff) == 0x47) {
                    tsOffset = afterIend;
                    detectedContentType = "video/mp2t";
                }
            }
            if (tsOffset == -1) {
                int limit = Math.min(512, headBuf.length - 189);
                for (int i = 1; i < limit; i++) {
                    if ((headBuf[i] & 0xff) == 0x47 && (headBuf[i + 188] & 0xff) == 0x47) {
                        tsOffset = i;
                        detectedContentType = "video/mp2t";
                        break;
                    }
                }
            }
        }

        // Check fMP4 (ftyp/moof/styp/sidx), WebM EBML, or WebVTT
        if (detectedContentType == null && headBuf.length >= 8) {
            String box = new String(headBuf, 4, 4, StandardCharsets.US_ASCII);
            if ("ftyp".equals(box) || "moof".equals(box) || "styp".equals(box) || "sidx".equals(box)) {
                detectedContentType = "video/mp4";
            } else if ((headBuf[0] & 0xff) == 0x1a
                    && (headBuf[1] & 0xff) == 0x45
                    && (headBuf[2] & 0xff) == 0xdf
                    && (headBuf[3] & 0xff) == 0xa3) {
                detectedContentType = "video/webm";
            } else {
                String prefix = stripBom(new String(headBuf, 0, Math.min(64, headBuf.length), StandardCharsets.UTF_8)).trim();
                if (prefix.startsWith("WEBVTT")) {
                    detectedContentType = "text/vtt; charset=utf-8";
                }
            }
        }

        if (isActiveDocMime && detectedContentType == null) {
            sendJsonError(out, 415, "Unsupported Media Type", "Active web documents cannot be relayed.");
            return;
        }

        long origLen = parseContentLength(upstream.header("Content-Length"));
        String outType = detectedContentType != null
                ? detectedContentType
                : (upstream.header("Content-Type") != null ? upstream.header("Content-Type") : "application/octet-stream");
        long outLen = (tsOffset > 0 && origLen > tsOffset) ? (origLen - tsOffset) : origLen;

        writeResponseHeaders(out, upstream.code(), safeReason(upstream.code()),
                outType, outLen, upstream.header("Content-Range"),
                upstream.header("Accept-Ranges"), upstream.header("Cache-Control"), null);

        if (tsOffset > 0) {
            if (tsOffset < headBuf.length) {
                out.write(headBuf, tsOffset, headBuf.length - tsOffset);
            }
        } else if (headBuf.length > 0) {
            out.write(headBuf);
        }
        out.flush();
        pipeStream(upStream, out);
    }

    private String rewriteM3u8Playlist(
            String manifest,
            String playlistUrl,
            String refOrigin,
            RelayUrlBuilder urlBuilder
    ) {
        String[] lines = manifest.split("\\r?\\n", -1);
        StringBuilder out = new StringBuilder(manifest.length() + 1024);
        boolean nextUriIsVariant = false;

        for (int i = 0; i < lines.length; i++) {
            if (i > 0) out.append('\n');
            String line = lines[i];
            String trimmed = line.trim();
            if (trimmed.isEmpty()) {
                out.append(line);
                continue;
            }

            if (trimmed.startsWith("#")) {
                if (trimmed.startsWith("#EXT-X-STREAM-INF")) {
                    nextUriIsVariant = true;
                }
                final boolean isMediaPlaylistTag =
                        trimmed.startsWith("#EXT-X-MEDIA") || trimmed.startsWith("#EXT-X-I-FRAME-STREAM-INF");
                final boolean isInitSegmentTag = trimmed.startsWith("#EXT-X-MAP");

                Matcher matcher = URI_ATTR_PATTERN.matcher(line);
                StringBuffer sb = new StringBuffer();
                while (matcher.find()) {
                    String uri = matcher.group(1);
                    String resolved = resolveHttpUrl(uri, playlistUrl);
                    String replacement;
                    if (resolved == null) {
                        replacement = "URI=\"" + uri + "\"";
                    } else {
                        String relay = urlBuilder.build(resolved, refOrigin, isMediaPlaylistTag, isInitSegmentTag);
                        replacement = "URI=\"" + relay + "\"";
                    }
                    matcher.appendReplacement(sb, Matcher.quoteReplacement(replacement));
                }
                matcher.appendTail(sb);
                out.append(sb);
                continue;
            }

            String resolved = resolveHttpUrl(trimmed, playlistUrl);
            boolean isVariant = nextUriIsVariant;
            nextUriIsVariant = false;

            if (resolved == null || isBlockedAdUrl(resolved)) {
                out.append(line);
                continue;
            }

            boolean isPlaylistTarget = isVariant
                    || M3U8_EXT_PATTERN.matcher(resolved).find()
                    || TXT_EXT_PATTERN.matcher(resolved).find();
            out.append(urlBuilder.build(resolved, refOrigin, isPlaylistTarget, !isPlaylistTarget));
        }
        return out.toString();
    }

    private static boolean isBlockedAdUrl(String url) {
        String lower = url.toLowerCase(Locale.ROOT);
        return lower.contains("doubleclick.net")
                || lower.contains("googlesyndication.com")
                || lower.contains("googleadservices.com")
                || lower.contains("exoclick.com")
                || lower.contains("popads.net")
                || lower.contains("popcash.net")
                || lower.contains("propellerads.com")
                || lower.contains("trafficjunky.com")
                || lower.contains("juicyads.com")
                || lower.contains("adsterra.com");
    }

    private static String resolveHttpUrl(String raw, String baseUrl) {
        if (raw == null || raw.isEmpty()) return null;
        try {
            URI base = URI.create(baseUrl);
            URI resolved = base.resolve(raw.trim());
            String scheme = resolved.getScheme();
            if (scheme == null) return null;
            String lower = scheme.toLowerCase(Locale.ROOT);
            if (!"http".equals(lower) && !"https".equals(lower)) return null;
            return resolved.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private static URI validatePublicHttpUri(String rawUrl) {
        try {
            URI uri = URI.create(rawUrl);
            String scheme = uri.getScheme();
            if (scheme == null) return null;
            String lowerScheme = scheme.toLowerCase(Locale.ROOT);
            if (!"http".equals(lowerScheme) && !"https".equals(lowerScheme)) return null;
            String host = uri.getHost();
            if (host == null || host.isEmpty()) return null;
            String lowerHost = host.toLowerCase(Locale.ROOT);
            if ("localhost".equals(lowerHost)
                    || "127.0.0.1".equals(lowerHost)
                    || "::1".equals(lowerHost)
                    || "0.0.0.0".equals(lowerHost)
                    || lowerHost.endsWith(".local")
                    || isPrivateIpv4Literal(lowerHost)) {
                return null;
            }
            return uri;
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean isPrivateIpv4Literal(String host) {
        String[] octets = host.split("\\.");
        if (octets.length != 4) return false;
        try {
            int a = Integer.parseInt(octets[0]);
            int b = Integer.parseInt(octets[1]);
            if (a == 10 || a == 127 || a == 0) return true;
            if (a == 169 && b == 254) return true;
            if (a == 172 && b >= 16 && b <= 31) return true;
            if (a == 192 && b == 168) return true;
            return false;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private static String extractOrigin(String url) {
        try {
            return extractOrigin(URI.create(url));
        } catch (Exception e) {
            return null;
        }
    }

    private static String extractOrigin(URI uri) {
        if (uri == null || uri.getScheme() == null || uri.getHost() == null) return null;
        int p = uri.getPort();
        String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
        boolean defaultPort = (p == -1)
                || ("http".equals(scheme) && p == 80)
                || ("https".equals(scheme) && p == 443);
        return defaultPort
                ? scheme + "://" + uri.getHost()
                : scheme + "://" + uri.getHost() + ":" + p;
    }

    private static void pipeStream(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[STREAM_BUFFER_SIZE];
        int n;
        while ((n = in.read(buffer)) != -1) {
            out.write(buffer, 0, n);
        }
        out.flush();
    }

    private static byte[] readUpToBytes(InputStream in, int maxBytes) throws IOException {
        byte[] buf = new byte[maxBytes];
        int total = 0;
        while (total < maxBytes) {
            int n = in.read(buf, total, maxBytes - total);
            if (n == -1) break;
            total += n;
        }
        return total == maxBytes ? buf : Arrays.copyOf(buf, total);
    }

    private static String readTextUpTo(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream(Math.min(maxBytes, 16384));
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while (total < maxBytes && (n = in.read(buf)) != -1) {
            int toWrite = Math.min(n, maxBytes - total);
            baos.write(buf, 0, toWrite);
            total += toWrite;
        }
        return baos.toString(StandardCharsets.UTF_8.name());
    }

    private static int indexOfBytes(byte[] haystack, byte[] needle, int maxEnd) {
        int end = Math.min(haystack.length, maxEnd) - needle.length;
        for (int i = 0; i <= end; i++) {
            boolean match = true;
            for (int j = 0; j < needle.length; j++) {
                if (haystack[i + j] != needle[j]) {
                    match = false;
                    break;
                }
            }
            if (match) return i;
        }
        return -1;
    }

    private static String stripBom(String s) {
        if (s != null && !s.isEmpty() && s.charAt(0) == '\uFEFF') {
            return s.substring(1);
        }
        return s != null ? s : "";
    }

    private static long parseContentLength(String val) {
        if (val == null || val.isEmpty()) return -1;
        try {
            return Long.parseLong(val.trim());
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private static Map<String, String> parseQueryParams(String query) {
        Map<String, String> map = new HashMap<>();
        if (query == null || query.isEmpty()) return map;
        String[] pairs = query.split("&");
        for (String pair : pairs) {
            if (pair.isEmpty()) continue;
            int eq = pair.indexOf('=');
            try {
                if (eq >= 0) {
                    String k = URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8.name());
                    String v = URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8.name());
                    map.put(k, v);
                } else {
                    map.put(URLDecoder.decode(pair, StandardCharsets.UTF_8.name()), "");
                }
            } catch (Exception ignored) {
            }
        }
        return map;
    }

    private static String urlEncode(String val) {
        try {
            return URLEncoder.encode(val, StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            return val;
        }
    }

    private static void sendCorsPreflight(OutputStream out) throws IOException {
        String headers = "HTTP/1.1 204 No Content\r\n"
                + "Access-Control-Allow-Origin: *\r\n"
                + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n"
                + "Access-Control-Allow-Headers: Range, Content-Type\r\n"
                + "Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n"
                + "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private static void sendJsonError(OutputStream out, int code, String reason, String message) throws IOException {
        String safeMsg = message.replace("\\", "\\\\").replace("\"", "\\\"");
        byte[] body = ("{\"error\":\"" + safeMsg + "\"}").getBytes(StandardCharsets.UTF_8);
        writeResponseHeaders(out, code, reason, "application/json; charset=utf-8",
                body.length, null, null, null, "no-store");
        out.write(body);
        out.flush();
    }

    private static void writeResponseHeaders(
            OutputStream out,
            int code,
            String reason,
            String contentType,
            long contentLength,
            String contentRange,
            String acceptRanges,
            String cacheControl,
            String overrideCacheControl
    ) throws IOException {
        StringBuilder sb = new StringBuilder(256);
        sb.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        sb.append("Content-Type: ").append(contentType).append("\r\n");
        if (contentLength >= 0) {
            sb.append("Content-Length: ").append(contentLength).append("\r\n");
        }
        if (contentRange != null && !contentRange.isEmpty()) {
            sb.append("Content-Range: ").append(contentRange).append("\r\n");
        }
        if (acceptRanges != null && !acceptRanges.isEmpty()) {
            sb.append("Accept-Ranges: ").append(acceptRanges).append("\r\n");
        }
        String cc = overrideCacheControl != null ? overrideCacheControl : cacheControl;
        if (cc != null && !cc.isEmpty()) {
            sb.append("Cache-Control: ").append(cc).append("\r\n");
        }
        sb.append("X-Content-Type-Options: nosniff\r\n");
        sb.append("Access-Control-Allow-Origin: *\r\n");
        sb.append("Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.US_ASCII));
    }

    private static String safeReason(int code) {
        switch (code) {
            case 200: return "OK";
            case 204: return "No Content";
            case 206: return "Partial Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 415: return "Unsupported Media Type";
            case 416: return "Range Not Satisfiable";
            case 502: return "Bad Gateway";
            case 504: return "Gateway Timeout";
            default: return "Status";
        }
    }
}
