import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tally.store',
  appName: 'Tally',
  webDir: 'dist/client',
  android: {
    // A transparent WebView lets the splash window show until the app paints.
    // Without it the WebView shows white for a moment after the splash.
    backgroundColor: '#00000000'
  }
};

export default config;
