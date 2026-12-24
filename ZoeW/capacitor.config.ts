import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
    appId: 'com.zoesystem.zoew',
    appName: 'ZoeW',
    webDir: 'dist',
    android: {
        backgroundColor: '#00000000',
        allowMixedContent: false,
        webContentsDebuggingEnabled: false
    },
    plugins: {
        SystemBars: {
            insetsHandling: 'native',
            initialViewportFitValueHint: 'cover',
            style: 'LIGHT'
        },
        SplashScreen: {
            launchShowDuration: 400,
            launchAutoHide: true,
            launchFadeOutDuration: 200,
            backgroundColor: '#f8fafc',
            showSpinner: false,
            androidScaleType: 'CENTER_INSIDE'
        }
    }
};

export default config;
