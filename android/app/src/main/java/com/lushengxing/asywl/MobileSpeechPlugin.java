package com.lushengxing.asywl;

import android.media.AudioAttributes;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;

/**
 * Android 原生文字转语音插件。
 *
 * WebView 不实现 Web Speech API（window.speechSynthesis 不可用），
 * 这里用系统 TextToSpeech 为生词本、学习页等提供单词朗读。
 */
@CapacitorPlugin(name = "MobileSpeech")
public class MobileSpeechPlugin extends Plugin {

    private static final long INIT_TIMEOUT_MS = 5000L;
    private static final int MAX_TEXT_LENGTH = 1000;

    private final Handler main = new Handler(Looper.getMainLooper());

    private TextToSpeech tts;
    private boolean initializing;
    private boolean ready;
    private boolean destroyed;
    private int initToken;
    private String initErrorCode;
    private String initErrorMessage;
    private PendingSpeak pending;

    private static final class PendingSpeak {
        final PluginCall call;
        final String text;
        final String accent;
        final float rate;
        boolean settled;

        PendingSpeak(PluginCall call, String text, String accent, float rate) {
            this.call = call;
            this.text = text;
            this.accent = accent;
            this.rate = rate;
        }

        void resolve(JSObject result) {
            if (settled) return;
            settled = true;
            call.resolve(result);
        }

        void reject(String code, String message) {
            if (settled) return;
            settled = true;
            call.reject(message, code);
        }
    }

    // ---------------------------------------------------------------- 插件方法

    @PluginMethod
    public void speak(PluginCall call) {
        String raw = call.getString("text", "");
        String text = raw == null ? "" : raw.trim();
        if (text.isEmpty()) {
            call.reject("朗读内容为空", "TTS_INVALID_TEXT");
            return;
        }
        if (text.length() > MAX_TEXT_LENGTH) {
            call.reject("朗读文本过长", "TTS_INVALID_TEXT");
            return;
        }

        String accent = call.getString("accent", "US");
        if (accent == null) accent = "US";
        Float rateOption = call.getFloat("rate", 0.9f);
        float rate = rateOption == null ? 0.9f : rateOption;
        rate = Math.max(0.5f, Math.min(1.5f, rate));

        final String finalAccent = accent;
        final float finalRate = rate;
        main.post(() -> handleSpeak(call, text, finalAccent, finalRate));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            PendingSpeak current = pending;
            pending = null;
            if (current != null) {
                JSObject result = new JSObject();
                result.put("started", false);
                result.put("stopped", true);
                current.resolve(result);
            }
            if (tts != null) {
                try {
                    tts.stop();
                } catch (Throwable ignored) {
                }
            }
            JSObject result = new JSObject();
            result.put("stopped", true);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        main.post(() -> {
            JSObject status = new JSObject();
            status.put("ready", ready);
            status.put("initializing", initializing);
            status.put("engine", tts == null ? null : tts.getDefaultEngine());
            status.put("errorCode", initErrorCode);
            status.put("errorMessage", initErrorMessage);
            call.resolve(status);
        });
    }

    // ---------------------------------------------------------------- 生命周期

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        initToken++;
        PendingSpeak current = pending;
        pending = null;
        if (current != null) {
            current.reject("TTS_DESTROYED", "语音服务已关闭");
        }
        releaseTts();
        super.handleOnDestroy();
    }

    // ---------------------------------------------------------------- 内部实现

    private void handleSpeak(PluginCall call, String text, String accent, float rate) {
        if (destroyed) {
            call.reject("语音服务已关闭", "TTS_DESTROYED");
            return;
        }

        if (ready && tts != null) {
            doSpeak(call, text, accent, rate);
            return;
        }

        // 上一次初始化失败后，允许用户重试（例如刚安装完英语语音包）。
        if (initErrorCode != null) {
            initErrorCode = null;
            initErrorMessage = null;
        }
        if (!initializing) {
            initializeIfNeeded();
        }
        if (ready && tts != null) {
            doSpeak(call, text, accent, rate);
            return;
        }
        if (initErrorCode != null) {
            call.reject(initErrorMessage, initErrorCode);
            return;
        }

        // 同一时间只保留最新一次请求：连续点不同单词时只读最后一个。
        PendingSpeak current = pending;
        if (current != null) {
            JSObject result = new JSObject();
            result.put("started", false);
            result.put("superseded", true);
            current.resolve(result);
        }
        pending = new PendingSpeak(call, text, accent, rate);
    }

    private void initializeIfNeeded() {
        if (initializing || ready || destroyed) return;
        initializing = true;
        final int token = ++initToken;

        try {
            tts = new TextToSpeech(getContext().getApplicationContext(), status ->
                    // onInit 可能来自 Binder 线程，统一回主线程修改状态。
                    main.post(() -> onInitResult(token, status)));
        } catch (Throwable error) {
            failInit(token, "TTS_UNAVAILABLE", "无法启动系统语音引擎");
            return;
        }

        main.postDelayed(() -> {
            if (token == initToken && initializing) {
                failInit(token, "TTS_UNAVAILABLE", "语音引擎初始化超时");
            }
        }, INIT_TIMEOUT_MS);
    }

    private void onInitResult(int token, int status) {
        if (token != initToken || !initializing) return;
        initializing = false;
        if (status != TextToSpeech.SUCCESS || tts == null) {
            failInit(token, "TTS_UNAVAILABLE", "系统文字转语音引擎不可用");
            return;
        }
        try {
            tts.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
            tts.setPitch(1.0f);
            ready = true;
            flushPending();
        } catch (Throwable error) {
            failInit(token, "TTS_SPEAK_FAILED", "语音引擎配置失败");
        }
    }

    private void failInit(int token, String code, String message) {
        initToken++;
        initializing = false;
        ready = false;
        initErrorCode = code;
        initErrorMessage = message;
        releaseTts();
        PendingSpeak current = pending;
        pending = null;
        if (current != null) current.reject(code, message);
    }

    private void flushPending() {
        PendingSpeak current = pending;
        pending = null;
        if (current != null) {
            doSpeak(current.call, current.text, current.accent, current.rate);
        }
    }

    private void doSpeak(PluginCall call, String text, String accent, float rate) {
        if (tts == null || !ready) {
            call.reject("系统文字转语音引擎不可用", "TTS_UNAVAILABLE");
            return;
        }

        Locale requested = "UK".equalsIgnoreCase(accent) ? Locale.UK : Locale.US;
        Locale actual = requested;
        boolean fellBack = false;
        try {
            if (!supports(requested)) {
                Locale other = "UK".equalsIgnoreCase(accent) ? Locale.US : Locale.UK;
                if (supports(other)) {
                    actual = other;
                    fellBack = true;
                } else if (supports(Locale.ENGLISH)) {
                    actual = Locale.ENGLISH;
                    fellBack = true;
                } else {
                    call.reject("系统未安装英语语音包，请到系统设置的「文字转语音」中安装英语语音",
                            "TTS_LANG_NOT_SUPPORTED");
                    return;
                }
            }

            if (tts.setLanguage(actual) < TextToSpeech.LANG_AVAILABLE) {
                call.reject("系统未安装英语语音包，请到系统设置的「文字转语音」中安装英语语音",
                        "TTS_LANG_NOT_SUPPORTED");
                return;
            }

            tts.setSpeechRate(rate);
            String utteranceId = "asywl-" + System.nanoTime();
            int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
            if (result != TextToSpeech.SUCCESS) {
                call.reject("语音播放启动失败，请检查媒体音量后重试", "TTS_SPEAK_FAILED");
                return;
            }

            JSObject output = new JSObject();
            output.put("started", true);
            output.put("language", actual.toLanguageTag());
            output.put("requestedLanguage", requested.toLanguageTag());
            output.put("fellBack", fellBack);
            call.resolve(output);
        } catch (Throwable error) {
            call.reject("语音播放失败，请检查媒体音量后重试", "TTS_SPEAK_FAILED");
        }
    }

    private boolean supports(Locale locale) {
        try {
            return tts != null && tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE;
        } catch (Throwable error) {
            return false;
        }
    }

    private void releaseTts() {
        ready = false;
        if (tts == null) return;
        try {
            tts.stop();
        } catch (Throwable ignored) {
        }
        try {
            tts.shutdown();
        } catch (Throwable ignored) {
        }
        tts = null;
    }
}
