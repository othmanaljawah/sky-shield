import type { CapacitorConfig } from '@capacitor/cli';

// appId and appName are placeholders until the game name passes the trademark
// search (NTR-17). Change appId BEFORE the first store upload: it can't change later.
const config: CapacitorConfig = {
  appId: 'com.example.skyshield',
  appName: 'Sky Shield',
  webDir: 'dist',
  android: {
    // No mixed content or web debugging in release builds.
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'never',
  },
};

export default config;
