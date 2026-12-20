import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = process.env.CAPACITOR_SERVER_URL || 'https://stream-vault.onrender.com';
const serverHost = new URL(serverUrl).hostname;

const config: CapacitorConfig = {
  appId: 'com.zecarxus.streamvault',
  appName: 'StreamVault',
  webDir: 'dist',
  android: {
    // Needed so WebView loaded over HTTPS can fetch media segments from the local 127.0.0.1 OkHttp relay.
    // android/app/src/main/res/xml/network_security_config.xml keeps cleartext blocked for all external hosts.
    allowMixedContent: true,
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
