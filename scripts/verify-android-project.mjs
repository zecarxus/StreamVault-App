import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const requiredFiles = [
  'android/settings.gradle',
  'android/build.gradle',
  'android/variables.gradle',
  'android/gradle.properties',
  'android/app/build.gradle',
  'android/app/src/main/AndroidManifest.xml',
  'android/app/src/main/res/xml/network_security_config.xml',
  'android/app/src/main/res/drawable/ic_stat_streamvault.xml',
  'android/app/src/main/java/com/zecarxus/streamvault/MainActivity.java',
  'android/app/src/main/java/com/zecarxus/streamvault/LocalStreamRelayServer.java',
  'android/app/src/main/java/com/zecarxus/streamvault/NotificationReceiver.java',
  'android/app/src/main/java/com/zecarxus/streamvault/StreamVaultNativePlugin.java',
];

const missing = requiredFiles.filter((rel) => {
  const full = path.join(root, rel);
  return !fs.existsSync(full) || fs.statSync(full).size === 0;
});

if (missing.length > 0) {
  console.error('Missing required Android project files:');
  for (const rel of missing) {
    console.error(`  - ${rel}`);
  }
  process.exit(1);
}

const appGradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
if (!appGradle.includes('com.squareup.okhttp3:okhttp:')) {
  console.error('android/app/build.gradle is missing the com.squareup.okhttp3:okhttp dependency.');
  process.exit(1);
}

const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
if (!manifest.includes('network_security_config')) {
  console.error('AndroidManifest.xml is missing android:networkSecurityConfig="@xml/network_security_config".');
  process.exit(1);
}
if (!manifest.includes('POST_NOTIFICATIONS')) {
  console.error('AndroidManifest.xml is missing android.permission.POST_NOTIFICATIONS.');
  process.exit(1);
}
if (!manifest.includes('NotificationReceiver')) {
  console.error('AndroidManifest.xml is missing the NotificationReceiver declaration.');
  process.exit(1);
}

// Normalize CRLF line endings on gradlew if a sync/editor introduced them on Windows
const gradlewPath = path.join(root, 'android/gradlew');
if (fs.existsSync(gradlewPath)) {
  const raw = fs.readFileSync(gradlewPath, 'utf8');
  if (raw.includes('\r\n')) {
    fs.writeFileSync(gradlewPath, raw.replace(/\r\n/g, '\n'), 'utf8');
    console.log('Normalized LF line endings on android/gradlew.');
  }
  try {
    fs.chmodSync(gradlewPath, 0o755);
  } catch {
    // Ignore chmod failures on non-POSIX filesystems
  }
}

console.log('Android project integrity check passed.');
