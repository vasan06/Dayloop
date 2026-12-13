import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.dayloop.app",
  appName: "DayLoop",
  webDir: "../frontend/dist",
  android: { allowMixedContent: false, zoomEnabled: false },
  plugins: {
    LocalNotifications: { smallIcon: "ic_dayloop_notification" },
    SystemBars: { insetsHandling: "css", initialViewportFitValueHint: "cover" },
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ["google.com"],
    },
  },
};

export default config;
