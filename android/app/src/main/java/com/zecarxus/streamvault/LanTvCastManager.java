package com.zecarxus.streamvault;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.util.Log;
import android.util.Xml;

import org.xmlpull.v1.XmlPullParser;

import java.io.StringReader;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Pure-Java SSDP + UPnP/DLNA Smart TV discovery and direct casting controller.
 *
 * Scans the user's home Wi-Fi for DLNA/UPnP Smart TVs (Samsung, LG, Sony, Hisense,
 * TCL, Roku, Fire TV, Kodi, VLC, etc.) and pushes the phone-local Wi-Fi stream URL
 * directly to the TV using AVTransport SOAP commands — zero TV app required and
 * zero website bandwidth consumed.
 */
public final class LanTvCastManager {
    private static final String TAG = "StreamVaultTvCast";
    private static final String SSDP_ADDR = "239.255.255.250";
    private static final int SSDP_PORT = 1900;
    private static final String AV_TRANSPORT_SERVICE = "urn:schemas-upnp-org:service:AVTransport:1";
    private static final MediaType XML_MEDIA_TYPE = MediaType.parse("text/xml; charset=utf-8");

    public static final class TvDevice {
        public final String id;
        public final String name;
        public final String manufacturer;
        public final String model;
        public final String location;
        public final String controlUrl;
        public final boolean canDirectCast;
        public final String protocol;

        TvDevice(
                String id,
                String name,
                String manufacturer,
                String model,
                String location,
                String controlUrl,
                boolean canDirectCast,
                String protocol
        ) {
            this.id = id;
            this.name = name;
            this.manufacturer = manufacturer;
            this.model = model;
            this.location = location;
            this.controlUrl = controlUrl;
            this.canDirectCast = canDirectCast;
            this.protocol = protocol;
        }
    }

    private final OkHttpClient client;

    public LanTvCastManager() {
        this.client = new OkHttpClient.Builder()
                .connectTimeout(3, TimeUnit.SECONDS)
                .readTimeout(4, TimeUnit.SECONDS)
                .writeTimeout(4, TimeUnit.SECONDS)
                .followRedirects(true)
                .build();
    }

    public List<TvDevice> discoverDevices(Context context, int timeoutMs) {
        int scanMs = Math.max(1500, Math.min(timeoutMs, 6000));
        WifiManager.MulticastLock multicastLock = null;
        try {
            WifiManager wm = (WifiManager) context.getApplicationContext()
                    .getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                multicastLock = wm.createMulticastLock("StreamVaultSsdpLock");
                multicastLock.setReferenceCounted(false);
                multicastLock.acquire();
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not acquire MulticastLock: " + e.getMessage());
        }

        Set<String> locations = new HashSet<>();
        Map<String, String> locationStMap = new LinkedHashMap<>();
        DatagramSocket socket = null;
        try {
            socket = new DatagramSocket(null);
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(0));
            socket.setBroadcast(true);
            socket.setSoTimeout(350);

            InetAddress group = InetAddress.getByName(SSDP_ADDR);
            String[] searchTargets = new String[]{
                    "urn:schemas-upnp-org:service:AVTransport:1",
                    "urn:schemas-upnp-org:device:MediaRenderer:1",
                    "urn:dial-multiscreen-org:service:dial:1"
            };

            for (String st : searchTargets) {
                sendMSearch(socket, group, st);
            }

            long deadline = System.currentTimeMillis() + scanMs;
            boolean resent = false;
            byte[] buf = new byte[4096];

            while (System.currentTimeMillis() < deadline) {
                if (!resent && System.currentTimeMillis() > deadline - (scanMs / 2)) {
                    resent = true;
                    sendMSearch(socket, group, "urn:schemas-upnp-org:service:AVTransport:1");
                    sendMSearch(socket, group, "urn:schemas-upnp-org:device:MediaRenderer:1");
                }
                DatagramPacket packet = new DatagramPacket(buf, buf.length);
                try {
                    socket.receive(packet);
                    String resp = new String(packet.getData(), 0, packet.getLength(), StandardCharsets.UTF_8);
                    String loc = extractHeader(resp, "location");
                    String st = extractHeader(resp, "st");
                    if (loc != null && loc.startsWith("http")) {
                        if (locations.add(loc)) {
                            locationStMap.put(loc, st != null ? st : "");
                        } else if (st != null && st.contains("AVTransport")) {
                            locationStMap.put(loc, st);
                        }
                    }
                } catch (SocketTimeoutException ignored) {
                    // Continue waiting until scan deadline
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "SSDP scan error: " + e.getMessage());
        } finally {
            if (socket != null) {
                try {
                    socket.close();
                } catch (Exception ignored) {
                }
            }
            if (multicastLock != null && multicastLock.isHeld()) {
                try {
                    multicastLock.release();
                } catch (Exception ignored) {
                }
            }
        }

        if (locationStMap.isEmpty()) {
            return new ArrayList<>();
        }

        ExecutorService pool = Executors.newFixedThreadPool(Math.min(6, locationStMap.size()));
        List<Future<TvDevice>> futures = new ArrayList<>();
        for (Map.Entry<String, String> entry : locationStMap.entrySet()) {
            final String loc = entry.getKey();
            final String st = entry.getValue();
            futures.add(pool.submit(() -> fetchDeviceDescription(loc, st)));
        }

        Map<String, TvDevice> deduped = new LinkedHashMap<>();
        for (Future<TvDevice> f : futures) {
            try {
                TvDevice dev = f.get(4, TimeUnit.SECONDS);
                if (dev == null) continue;
                String key = dev.name.toLowerCase(Locale.ROOT) + "|" + hostOf(dev.location);
                TvDevice prev = deduped.get(key);
                if (prev == null || (!prev.canDirectCast && dev.canDirectCast)) {
                    deduped.put(key, dev);
                }
            } catch (Exception ignored) {
            }
        }
        pool.shutdownNow();

        // Direct-cast DLNA TVs first, then DIAL-only TVs
        List<TvDevice> directList = new ArrayList<>();
        List<TvDevice> otherList = new ArrayList<>();
        for (TvDevice d : deduped.values()) {
            if (d.canDirectCast) {
                directList.add(d);
            } else {
                otherList.add(d);
            }
        }
        directList.addAll(otherList);
        return directList;
    }

    private void sendMSearch(DatagramSocket socket, InetAddress group, String searchTarget) {
        String msg = "M-SEARCH * HTTP/1.1\r\n"
                + "HOST: " + SSDP_ADDR + ":" + SSDP_PORT + "\r\n"
                + "MAN: \"ssdp:discover\"\r\n"
                + "MX: 2\r\n"
                + "ST: " + searchTarget + "\r\n"
                + "USER-AGENT: StreamVault/1.1 Android UPnP/1.1\r\n\r\n";
        try {
            byte[] data = msg.getBytes(StandardCharsets.US_ASCII);
            socket.send(new DatagramPacket(data, data.length, group, SSDP_PORT));
        } catch (Exception e) {
            Log.d(TAG, "M-SEARCH failed for " + searchTarget + ": " + e.getMessage());
        }
    }

    private TvDevice fetchDeviceDescription(String location, String stHint) {
        Request req = new Request.Builder()
                .url(location)
                .header("Accept", "application/xml, text/xml, */*")
                .build();
        try (Response res = client.newCall(req).execute()) {
            if (!res.isSuccessful() || res.body() == null) return null;
            String xml = res.body().string();
            return parseDeviceXml(location, xml, stHint);
        } catch (Exception e) {
            Log.d(TAG, "Failed to inspect TV at " + location + ": " + e.getMessage());
            return null;
        }
    }

    private TvDevice parseDeviceXml(String location, String xml, String stHint) {
        String friendlyName = "";
        String manufacturer = "";
        String modelName = "";
        String avControlUrl = null;
        String currentServiceType = "";
        String currentControlUrl = "";
        boolean inService = false;

        try {
            XmlPullParser parser = Xml.newPullParser();
            parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false);
            parser.setInput(new StringReader(xml));

            String currentTag = "";
            int event = parser.getEventType();
            while (event != XmlPullParser.END_DOCUMENT) {
                if (event == XmlPullParser.START_TAG) {
                    currentTag = localName(parser.getName());
                    if ("service".equals(currentTag)) {
                        inService = true;
                        currentServiceType = "";
                        currentControlUrl = "";
                    }
                } else if (event == XmlPullParser.TEXT) {
                    String text = parser.getText();
                    if (text != null) {
                        text = text.trim();
                        if (!text.isEmpty()) {
                            if (inService) {
                                if ("serviceType".equals(currentTag)) {
                                    currentServiceType = text;
                                } else if ("controlURL".equals(currentTag)) {
                                    currentControlUrl = text;
                                }
                            } else {
                                if ("friendlyName".equals(currentTag) && friendlyName.isEmpty()) {
                                    friendlyName = text;
                                } else if ("manufacturer".equals(currentTag) && manufacturer.isEmpty()) {
                                    manufacturer = text;
                                } else if ("modelName".equals(currentTag) && modelName.isEmpty()) {
                                    modelName = text;
                                }
                            }
                        }
                    }
                } else if (event == XmlPullParser.END_TAG) {
                    String endTag = localName(parser.getName());
                    if ("service".equals(endTag) && inService) {
                        if (currentServiceType.contains("AVTransport") && !currentControlUrl.isEmpty()) {
                            avControlUrl = resolveUrl(location, currentControlUrl);
                        }
                        inService = false;
                        currentServiceType = "";
                        currentControlUrl = "";
                    }
                    currentTag = "";
                }
                event = parser.next();
            }
        } catch (Exception e) {
            Log.d(TAG, "XML parse error for " + location + ": " + e.getMessage());
            return null;
        }

        if (friendlyName.isEmpty()) {
            friendlyName = !modelName.isEmpty() ? modelName : hostOf(location);
        }

        boolean canDirect = avControlUrl != null && !avControlUrl.isEmpty();
        boolean isDial = stHint != null && stHint.toLowerCase(Locale.ROOT).contains("dial");
        // Ignore unrelated routers/gateways that have neither AVTransport nor DIAL
        if (!canDirect && !isDial) {
            return null;
        }

        String protocol = canDirect ? "DLNA / Wi-Fi Direct Cast" : "Cast / DIAL Device";
        return new TvDevice(
                location,
                friendlyName,
                manufacturer,
                modelName,
                location,
                avControlUrl != null ? avControlUrl : "",
                canDirect,
                protocol
        );
    }

    public String castStreamToTv(String controlUrl, String streamUrl, String title, String mimeType) throws Exception {
        if (controlUrl == null || controlUrl.trim().isEmpty()) {
            throw new IllegalArgumentException("This TV does not support direct Wi-Fi push.");
        }
        if (streamUrl == null || streamUrl.trim().isEmpty()) {
            throw new IllegalArgumentException("Missing Wi-Fi stream URL.");
        }

        String safeTitle = xmlEscape(title != null && !title.trim().isEmpty() ? title.trim() : "StreamVault");
        String safeUrl = xmlEscape(streamUrl.trim());
        String resolvedMime = (mimeType != null && !mimeType.trim().isEmpty())
                ? mimeType.trim()
                : (streamUrl.toLowerCase(Locale.ROOT).contains(".m3u8")
                ? "application/x-mpegurl"
                : "video/mp4");

        String didl = "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" "
                + "xmlns:dc=\"http://purl.org/dc/elements/1.1/\" "
                + "xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">"
                + "<item id=\"0\" parentID=\"-1\" restricted=\"1\">"
                + "<dc:title>" + safeTitle + "</dc:title>"
                + "<upnp:class>object.item.videoItem.movie</upnp:class>"
                + "<res protocolInfo=\"http-get:*:" + xmlEscape(resolvedMime) + ":*\">" + safeUrl + "</res>"
                + "</item></DIDL-Lite>";

        // Best-effort Stop so TV switches cleanly from any previous item
        try {
            sendSoapAction(controlUrl, "Stop", "<InstanceID>0</InstanceID>");
        } catch (Exception ignored) {
        }

        String setUriArgs = "<InstanceID>0</InstanceID>"
                + "<CurrentURI>" + safeUrl + "</CurrentURI>"
                + "<CurrentURIMetaData>" + xmlEscape(didl) + "</CurrentURIMetaData>";
        sendSoapAction(controlUrl, "SetAVTransportURI", setUriArgs);

        // Give the TV a brief moment to register the URI before Play
        try {
            Thread.sleep(250);
        } catch (InterruptedException ignored) {
        }

        String playArgs = "<InstanceID>0</InstanceID><Speed>1</Speed>";
        sendSoapAction(controlUrl, "Play", playArgs);
        return "Playing on TV over Wi-Fi.";
    }

    public void sendTransportCommand(String controlUrl, String action) throws Exception {
        if (controlUrl == null || controlUrl.trim().isEmpty()) {
            throw new IllegalArgumentException("Missing TV control URL.");
        }
        String normalized = action != null ? action.trim().toLowerCase(Locale.ROOT) : "";
        switch (normalized) {
            case "play":
                sendSoapAction(controlUrl, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>");
                break;
            case "pause":
                sendSoapAction(controlUrl, "Pause", "<InstanceID>0</InstanceID>");
                break;
            case "stop":
                sendSoapAction(controlUrl, "Stop", "<InstanceID>0</InstanceID>");
                break;
            default:
                throw new IllegalArgumentException("Unsupported TV action.");
        }
    }

    private void sendSoapAction(String controlUrl, String action, String innerArgs) throws Exception {
        String envelope = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
                + "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" "
                + "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">"
                + "<s:Body>"
                + "<u:" + action + " xmlns:u=\"" + AV_TRANSPORT_SERVICE + "\">"
                + innerArgs
                + "</u:" + action + ">"
                + "</s:Body></s:Envelope>";

        RequestBody body = RequestBody.create(envelope, XML_MEDIA_TYPE);
        Request req = new Request.Builder()
                .url(controlUrl)
                .header("SOAPAction", "\"" + AV_TRANSPORT_SERVICE + "#" + action + "\"")
                .header("Content-Type", "text/xml; charset=utf-8")
                .post(body)
                .build();

        try (Response res = client.newCall(req).execute()) {
            if (!res.isSuccessful()) {
                throw new IllegalStateException("TV rejected " + action + " (HTTP " + res.code() + ").");
            }
        }
    }

    private static String extractHeader(String response, String headerLower) {
        String[] lines = response.split("\\r?\\n");
        for (String line : lines) {
            int colon = line.indexOf(':');
            if (colon <= 0) continue;
            String name = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
            if (headerLower.equals(name)) {
                return line.substring(colon + 1).trim();
            }
        }
        return null;
    }

    private static String localName(String tag) {
        if (tag == null) return "";
        int colon = tag.indexOf(':');
        return colon >= 0 ? tag.substring(colon + 1) : tag;
    }

    private static String resolveUrl(String baseUrl, String path) {
        try {
            return URI.create(baseUrl).resolve(path.trim()).toString();
        } catch (Exception e) {
            return path;
        }
    }

    private static String hostOf(String url) {
        try {
            String h = URI.create(url).getHost();
            return h != null ? h : url;
        } catch (Exception e) {
            return url;
        }
    }

    private static String xmlEscape(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&apos;");
    }
}
