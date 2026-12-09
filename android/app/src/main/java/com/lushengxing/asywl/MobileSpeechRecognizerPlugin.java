package com.lushengxing.asywl;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;

/**
 * Android 原生语音识别插件（跟读评分）。
 *
 * WebView 不实现 Web Speech API，这里用系统 SpeechRecognizer 识别用户朗读，
 * 把候选文本交给前端统一评分函数（0–100）。
 *
 * 未识别到任何发音（NO_MATCH / SPEECH_TIMEOUT）时返回空 matches，由前端记 0 分；
 * 识别服务不可用、无网络、权限不足等错误则 reject，前端保留「—」而不是误判 0 分。
 */
@CapacitorPlugin(name = "MobileSpeechRecognizer")
public class MobileSpeechRecognizerPlugin extends Plugin {

    private static final long TIMEOUT_MS = 7000L;

    private final Handler main = new Handler(Looper.getMainLooper());

    private SpeechRecognizer recognizer;
    private PluginCall pending;
    private ArrayList<String> latestPartial;
    private long token;

    @PluginMethod
    public void recognize(PluginCall call) {
        String accent = call.getString("accent", "US");
        final String localeTag = "UK".equalsIgnoreCase(accent) ? "en-GB" : "en-US";
        main.post(() -> start(call, localeTag));
    }

    private void start(PluginCall call, String localeTag) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.reject("设备未安装可用的语音识别服务", "RECOGNITION_UNAVAILABLE");
            return;
        }

        // 新请求优先：旧的挂起请求按「未识别」结算，避免前端 Promise 悬挂。
        settlePendingEmpty();
        destroyRecognizer();

        final long current = ++token;
        pending = call;
        latestPartial = null;
        recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override
            public void onReadyForSpeech(Bundle params) {
            }

            @Override
            public void onBeginningOfSpeech() {
            }

            @Override
            public void onRmsChanged(float rmsdB) {
            }

            @Override
            public void onBufferReceived(byte[] buffer) {
            }

            @Override
            public void onEndOfSpeech() {
            }

            @Override
            public void onPartialResults(Bundle partialResults) {
                if (current != token) return;
                ArrayList<String> partial =
                        partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (partial != null && !partial.isEmpty()) {
                    latestPartial = partial;
                }
            }

            @Override
            public void onEvent(int eventType, Bundle params) {
            }

            @Override
            public void onResults(Bundle results) {
                if (current != token) return;
                ArrayList<String> matches =
                        results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                float[] confidences =
                        results.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
                resolveMatches(matches, confidences);
            }

            @Override
            public void onError(int error) {
                if (current != token) return;
                if (error == SpeechRecognizer.ERROR_NO_MATCH
                        || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                    // 没有最终结果时优先用部分结果评分；实在没有才返回空（前端记 0 分）。
                    resolveMatches(latestPartial, null);
                    return;
                }
                rejectWithError(error);
            }
        });

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(
                RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, localeTag);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        // 读完单词后尽快结束，避免引擎持续监听环境音导致「长时间无结果」。
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1000L);
        intent.putExtra(
                RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 1000L);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());

        try {
            recognizer.startListening(intent);
        } catch (Throwable error) {
            rejectWith("启动语音识别失败", "RECOGNITION_START_FAILED");
            return;
        }

        main.postDelayed(() -> {
            if (current != token) return;
            // 超时优先用已收到的部分结果评分；没有部分结果才按「未识别」结算。
            resolveMatches(latestPartial, null);
        }, TIMEOUT_MS);
    }

    private void resolveMatches(ArrayList<String> matches, float[] confidences) {
        PluginCall call = takePending();
        if (call == null) return;

        JSObject result = new JSObject();
        JSArray list = new JSArray();
        if (matches != null) {
            for (String item : matches) {
                if (item != null && !item.trim().isEmpty()) {
                    list.put(item.trim());
                }
            }
        }
        result.put("matches", list);
        if (confidences != null && confidences.length > 0) {
            try {
                JSArray scores = new JSArray();
                for (float value : confidences) {
                    scores.put(value);
                }
                result.put("confidences", scores);
            } catch (Exception ignored) {
                // 置信度只是辅助信息，序列化失败不影响评分。
            }
        }
        call.resolve(result);
    }

    private void rejectWithError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                rejectWith("麦克风权限不足", "RECOGNITION_PERMISSION_DENIED");
                break;
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                rejectWith("语音识别网络错误", "RECOGNITION_NETWORK");
                break;
            case SpeechRecognizer.ERROR_SERVER:
                rejectWith("语音识别服务错误", "RECOGNITION_SERVER");
                break;
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                rejectWith("系统未安装英语语音识别服务", "RECOGNITION_LANGUAGE_NOT_SUPPORTED");
                break;
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                rejectWith("语音识别忙，请稍后重试", "RECOGNITION_BUSY");
                break;
            case SpeechRecognizer.ERROR_CLIENT:
                rejectWith("语音识别客户端错误", "RECOGNITION_CLIENT");
                break;
            case SpeechRecognizer.ERROR_AUDIO:
                rejectWith("麦克风被占用，请稍后重试", "RECOGNITION_AUDIO");
                break;
            default:
                rejectWith("语音识别失败", "RECOGNITION_FAILED");
                break;
        }
    }

    private void rejectWith(String message, String code) {
        PluginCall call = takePending();
        if (call != null) {
            call.reject(message, code);
        }
    }

    private PluginCall takePending() {
        PluginCall call = pending;
        pending = null;
        token++;
        main.removeCallbacksAndMessages(null);
        destroyRecognizer();
        return call;
    }

    private void settlePendingEmpty() {
        PluginCall call = pending;
        pending = null;
        if (call != null) {
            JSObject result = new JSObject();
            result.put("matches", new JSArray());
            call.resolve(result);
        }
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            try {
                recognizer.destroy();
            } catch (Throwable ignored) {
            }
            recognizer = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        main.post(() -> {
            token++;
            settlePendingEmpty();
            destroyRecognizer();
        });
    }
}
