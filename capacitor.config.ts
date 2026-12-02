import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lushengxing.asywl',
  appName: 'AsyWL',
  webDir: 'dist-android',
  android: {
    // 移动端 API 为 HTTP 服务，需要允许 WebView 加载明文内容
    allowMixedContent: true,
  },
};

export default config;
