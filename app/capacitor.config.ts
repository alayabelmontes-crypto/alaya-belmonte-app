import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.alayabelmonte.app',
  appName: 'Alaya Belmonte',
  webDir: 'dist/app/browser',
  android: {
    // Never allow plain HTTP; the API is HTTPS only.
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
