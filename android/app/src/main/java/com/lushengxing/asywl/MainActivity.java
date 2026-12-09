package com.lushengxing.asywl;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 必须在 super.onCreate 之前注册：BridgeActivity.onCreate 会立即创建 Bridge。
        registerPlugin(MobileUpdaterPlugin.class);
        registerPlugin(MobileSpeechPlugin.class);
        registerPlugin(MobileSpeechRecognizerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
