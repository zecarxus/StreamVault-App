import type { CapacitorConfig } from '@capacitor/cli';

const DEFAULT_SERVER_URL = 'https://stream-vault-app-six.vercel.app';

function resolveServerUrl(raw?: string): { url: string; host: string } {
  const candidate = (raw || '').trim() || DEFAULT_SERVER_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Unsupported protocol: ${parsed.protocol}`);
    }
    return {
      url: parsed.toString().replace(/\/+$/, ''),
      host: parsed.hostname,
    };
  } catch {
    const fallback = new URL(DEFAULT_SERVER_URL);
    return {
      url: DEFAULT_SERVER_URL,
      host: fallback.hostname,
    };
  }
}

const { url: serverUrl, host: serverHost } = resolveServerUrl(process.env.CAPACITOR_SERVER_URL);

const config: CapacitorConfig = {
  appId: 'com.zecarxus.streamvault',
  appName: 'StreamVault',
  webDir: 'dist',
  android: {
    // Needed so WebView loaded over HTTPS can fetch media segments from the local 127.0.0.1 OkHttp relay.
    // android/app/src/main/res/xml/network_security_config.xml keeps cleartext blocked for all external hosts.
    allowMixedContent: true,
    backgroundColor: '#000000',
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
  },
  server: {
    // Lightweight UI & JSON APIs load from Render so catalog, matches, and source fixes update live.
    // Video playlists and segments bypass Render entirely via the native 127.0.0.1 OkHttp relay.
    url: serverUrl,
    cleartext: false,
    allowNavigation: [serverHost],
  },
};

export default config;
