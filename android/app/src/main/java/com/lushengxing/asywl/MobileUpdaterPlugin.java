package com.lushengxing.asywl;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Iterator;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Android 独立更新通道。
 *
 * 更新设置、跳过/静默版本只保存在本机 SharedPreferences（设备级隔离），
 * 不写入服务端、不上传任何设备标识；清单与安装包请求也不携带 X-Client-Id。
 */
@CapacitorPlugin(name = "MobileUpdater")
public class MobileUpdaterPlugin extends Plugin {

    private static final String MANIFEST_URL = "https://gitee.com/LikQ0317/asy-wl-update/raw/main/mobile-latest.json";
    private static final String PREFS_NAME = "asywl_update";
    private static final String APK_DIR = "updates";
    private static final String USER_AGENT = "AsyWL-Android-Updater/1.0";
    private static final int MAX_MANIFEST_BYTES = 1024 * 1024;
    private static final long FOREGROUND_CHECK_INTERVAL_MS = 10 * 60 * 1000L;
    private static final Pattern SEMVER = Pattern.compile("^(\\d+)\\.(\\d+)\\.(\\d+)(?:\\.(\\d+))?$");
    private static final Pattern SHA256_PATTERN = Pattern.compile("^[0-9a-f]{64}$");

    private final Object lock = new Object();
    private JSObject snapshot;
    private JSObject latestManifest;
    /** 本次检查选中的安装包（主包或当天修复包）。 */
    private ManifestInfo activeTarget;
    private volatile boolean cancelRequested = false;
    private volatile boolean destroyRequested = false;
    private volatile boolean checkRunning = false;
    private volatile HttpURLConnection activeConnection;
    private boolean resumedOnce = false;
    private long lastForegroundCheckAt = 0;
    /** 当前安装包 SHA-256，用于识别「同版本号重新打包」。 */
    private String cachedCurrentApkSha;

    // ---------------------------------------------------------------- 生命周期

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        ensureLoaded();
        long now = System.currentTimeMillis();
        boolean firstResume = !resumedOnce;
        resumedOnce = true;

        synchronized (lock) {
            if ("installing".equals(snapshot.optString("status", ""))) {
                int code = snapshot.optInt("latestVersionCode", 0);
                put(snapshot, "status", apkFile(code).exists() ? "downloaded" : "available");
            }
            if ("INSTALL_PERMISSION".equals(snapshot.optString("errorCode", "")) && canInstallPackages()) {
                put(snapshot, "error", null);
                put(snapshot, "errorCode", null);
            }
        }
        persist();
        broadcast();

        // 冷启动检查由 JS 挂载后主动触发；这里只处理之后的回前台检查。
        if (firstResume) return;
        if (now - lastForegroundCheckAt < FOREGROUND_CHECK_INTERVAL_MS) return;
        String status;
        synchronized (lock) {
            status = snapshot.optString("status", "idle");
        }
        if ("checking".equals(status) || "downloading".equals(status) || "installing".equals(status)) {
            return;
        }
        lastForegroundCheckAt = now;
        new Thread(() -> {
            boolean auto = runCheckInternal(false, "foreground");
            broadcast();
            if (auto) startDownload();
        }, "asywl-update-foreground").start();
    }

    @Override
    protected void handleOnDestroy() {
        destroyRequested = true;
        HttpURLConnection connection = activeConnection;
        if (connection != null) {
            try {
                connection.disconnect();
            } catch (Exception ignored) {
            }
        }
        super.handleOnDestroy();
    }

    // ---------------------------------------------------------------- 插件方法

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        JSObject info = new JSObject();
        info.put("name", "AsyWL");
        info.put("identifier", getContext().getPackageName());
        info.put("version", currentVersionName());
        info.put("versionCode", currentVersionCode());
        info.put("copyright", "Copyright © 2026 卢盛兴");
        info.put("author", "卢盛兴");
        info.put("electron", "—");
        info.put("chrome", "—");
        info.put("node", "—");
        info.put("platform", "Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
        info.put("dataDir", getContext().getFilesDir().getAbsolutePath());
        info.put("repoUrl", "https://gitee.com/LikQ0317/the-word");
        info.put("updatesRepoUrl", "https://gitee.com/LikQ0317/asy-wl-update");
        info.put("manifestUrl", MANIFEST_URL);
        info.put("updateSupported", true);
        call.resolve(info);
    }

    @PluginMethod
    public void getState(PluginCall call) {
        ensureLoaded();
        call.resolve(stateObject());
    }

    @PluginMethod
    public void getSettings(PluginCall call) {
        ensureLoaded();
        call.resolve(settingsObject());
    }

    @PluginMethod
    public void check(final PluginCall call) {
        ensureLoaded();
        final boolean manual = Boolean.TRUE.equals(call.getBoolean("manual", false));
        synchronized (lock) {
            if (checkRunning) {
                call.resolve(stateObject());
                return;
            }
            checkRunning = true;
            put(snapshot, "status", "checking");
            put(snapshot, "error", null);
            put(snapshot, "errorCode", null);
        }
        persist();
        broadcast();

        new Thread(() -> {
            boolean auto = false;
            try {
                auto = runCheckInternal(manual, "startup");
            } finally {
                checkRunning = false;
            }
            try {
                call.resolve(stateObject());
            } catch (Exception ignored) {
            }
            if (auto) startDownload();
        }, "asywl-update-check").start();
    }

    @PluginMethod
    public void download(PluginCall call) {
        ensureLoaded();
        startDownload();
        call.resolve(stateObject());
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        ensureLoaded();
        boolean cancelled = false;
        synchronized (lock) {
            if ("downloading".equals(snapshot.optString("status", ""))) {
                cancelRequested = true;
                cancelled = true;
            }
        }
        HttpURLConnection connection = activeConnection;
        if (connection != null) {
            try {
                connection.disconnect();
            } catch (Exception ignored) {
            }
        }
        JSObject result = new JSObject();
        result.put("cancelled", cancelled);
        call.resolve(result);
    }

    @PluginMethod
    public void install(PluginCall call) {
        ensureLoaded();
        int versionCode;
        synchronized (lock) {
            versionCode = snapshot.optInt("latestVersionCode", 0);
        }
        File apk = apkFile(versionCode);
        if (versionCode <= 0 || !apk.exists()) {
            synchronized (lock) {
                put(snapshot, "status", "available");
                put(snapshot, "error", "安装包不存在，请重新下载");
                put(snapshot, "errorCode", "APK_MISSING");
            }
            persist();
            broadcast();
            call.resolve(stateObject());
            return;
        }
        if (!canInstallPackages()) {
            synchronized (lock) {
                put(snapshot, "status", "downloaded");
                put(snapshot, "error", "请先允许 AsyWL 安装未知来源应用，然后重新点「立即安装」");
                put(snapshot, "errorCode", "INSTALL_PERMISSION");
            }
            persist();
            broadcast();
            call.resolve(stateObject());
            openInstallPermissionSettings();
            return;
        }
        try {
            final Uri uri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    apk
            );
            final Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            intent.setClipData(ClipData.newRawUri("AsyWL update", uri));
            Activity activity = getActivity();
            if (activity != null) {
                activity.runOnUiThread(() -> {
                    try {
                        getContext().startActivity(intent);
                    } catch (Exception ignored) {
                    }
                });
            } else {
                getContext().startActivity(intent);
            }
            synchronized (lock) {
                put(snapshot, "status", "installing");
                put(snapshot, "prompt", false);
                put(snapshot, "error", null);
                put(snapshot, "errorCode", null);
            }
            persist();
            broadcast();
            call.resolve(stateObject());
        } catch (Exception e) {
            synchronized (lock) {
                put(snapshot, "status", "downloaded");
                put(snapshot, "error", "无法打开安装界面：" + friendlyError(e));
            }
            persist();
            broadcast();
            call.resolve(stateObject());
        }
    }

    @PluginMethod
    public void skip(PluginCall call) {
        ensureLoaded();
        synchronized (lock) {
            int latest = snapshot.optInt("latestVersionCode", 0);
            boolean force = snapshot.optBoolean("force", false);
            if (latest > 0 && !force) {
                prefs().edit().putLong("skipped_version_code", latest).apply();
                put(snapshot, "suppressed", true);
                put(snapshot, "prompt", false);
                if ("downloading".equals(snapshot.optString("status", ""))) {
                    cancelRequested = true;
                    put(snapshot, "status", "available");
                    put(snapshot, "progress", 0);
                }
            }
        }
        persist();
        broadcast();
        call.resolve(stateObject());
    }

    @PluginMethod
    public void mute(PluginCall call) {
        ensureLoaded();
        synchronized (lock) {
            int latest = snapshot.optInt("latestVersionCode", 0);
            boolean force = snapshot.optBoolean("force", false);
            if (latest > 0 && !force) {
                prefs().edit().putLong("muted_version_code", latest).apply();
                put(snapshot, "suppressed", true);
                put(snapshot, "prompt", false);
                if ("downloading".equals(snapshot.optString("status", ""))) {
                    cancelRequested = true;
                    put(snapshot, "status", "available");
                    put(snapshot, "progress", 0);
                }
            }
        }
        persist();
        broadcast();
        call.resolve(stateObject());
    }

    @PluginMethod
    public void remindLater(PluginCall call) {
        ensureLoaded();
        synchronized (lock) {
            put(snapshot, "prompt", false);
        }
        persist();
        broadcast();
        call.resolve(stateObject());
    }

    @PluginMethod
    public void setAutoDownload(PluginCall call) {
        ensureLoaded();
        boolean value = Boolean.TRUE.equals(call.getBoolean("value", false));
        prefs().edit().putBoolean("auto_download", value).apply();
        synchronized (lock) {
            put(snapshot, "autoDownload", value);
        }
        persist();
        broadcast();
        call.resolve(settingsObject());
        if (value) maybeAutoStartAfterSetting();
    }

    @PluginMethod
    public void setSilentUpdate(PluginCall call) {
        ensureLoaded();
        boolean value = Boolean.TRUE.equals(call.getBoolean("value", false));
        SharedPreferences.Editor editor = prefs().edit().putBoolean("silent_update", value);
        if (value) editor.putBoolean("auto_download", true);
        editor.apply();
        synchronized (lock) {
            put(snapshot, "silentUpdate", value);
            if (value) put(snapshot, "autoDownload", true);
        }
        persist();
        broadcast();
        call.resolve(settingsObject());
        if (value) maybeAutoStartAfterSetting();
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        boolean opened = false;
        if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                opened = true;
            } catch (Exception ignored) {
            }
        }
        JSObject result = new JSObject();
        result.put("opened", opened);
        call.resolve(result);
    }

    @PluginMethod
    public void quitApp(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(activity::finishAndRemoveTask);
        }
        call.resolve();
    }

    @PluginMethod
    public void hasInstallPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", canInstallPackages());
        call.resolve(result);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        openInstallPermissionSettings();
        call.resolve();
    }

    // ---------------------------------------------------------------- 检查与清单

    private boolean runCheckInternal(boolean manual, String origin) {
        ensureLoaded();
        try {
            JSObject manifest = fetchManifest();
            ManifestInfo info = validateManifest(manifest);
            int currentCode = currentVersionCode();
            boolean autoDownload;

            synchronized (lock) {
                ManifestInfo target = chooseTarget(info, currentCode);
                activeTarget = target;
                put(snapshot, "currentVersion", currentVersionName());
                put(snapshot, "currentVersionCode", currentCode);
                put(snapshot, "history", info.history);
                put(snapshot, "origin", origin);
                put(snapshot, "error", null);
                put(snapshot, "errorCode", null);
                latestManifest = manifest;
                prefs().edit().putString("manifest_json", manifest.toString()).apply();

                if (target == null) {
                    put(snapshot, "status", "up-to-date");
                    put(snapshot, "latestVersion", info.versionName);
                    put(snapshot, "latestVersionCode", info.versionCode);
                    put(snapshot, "releasedAt", info.releasedAt);
                    put(snapshot, "force", false);
                    put(snapshot, "notes", new JSONArray());
                    put(snapshot, "size", info.size);
                    put(snapshot, "downloadUrl", null);
                    put(snapshot, "prompt", false);
                    put(snapshot, "suppressed", false);
                    put(snapshot, "progress", 0);
                    autoDownload = false;
                } else {
                    boolean suppressed = !target.force && isSuppressed(target.versionCode);
                    boolean silent = prefs().getBoolean("silent_update", false);
                    put(snapshot, "latestVersion", target.versionName);
                    put(snapshot, "latestVersionCode", target.versionCode);
                    put(snapshot, "releasedAt", target.releasedAt);
                    put(snapshot, "force", target.force);
                    put(snapshot, "notes", target.notes);
                    put(snapshot, "size", target.size);
                    put(snapshot, "downloadUrl", target.url);
                    put(snapshot, "status", "available");
                    put(snapshot, "suppressed", suppressed);
                    put(snapshot, "progress", 0);
                    // 手动检查总是展示结果；force 必须提醒；静默更新不弹启动提示。
                    put(snapshot, "prompt", manual || target.force || (!suppressed && !silent));
                    boolean autoSetting = prefs().getBoolean("auto_download", false) || silent;
                    autoDownload = autoSetting && (target.force || !suppressed);
                }
            }
            persist();
            broadcast();
            return autoDownload;
        } catch (Exception e) {
            synchronized (lock) {
                put(snapshot, "status", "error");
                put(snapshot, "error", friendlyError(e));
                put(snapshot, "errorCode", null);
                put(snapshot, "prompt", false);
                put(snapshot, "progress", 0);
                put(snapshot, "origin", origin);
            }
            persist();
            broadcast();
            return false;
        }
    }

    private JSObject fetchManifest() throws Exception {
        HttpURLConnection connection = openConnection(MANIFEST_URL);
        try {
            InputStream in = new BufferedInputStream(connection.getInputStream());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            int total = 0;
            while ((read = in.read(buffer)) > 0) {
                total += read;
                if (total > MAX_MANIFEST_BYTES) {
                    throw new Exception("更新清单过大");
                }
                out.write(buffer, 0, read);
            }
            in.close();
            return new JSObject(out.toString("UTF-8"));
        } finally {
            connection.disconnect();
        }
    }

    private HttpURLConnection openConnection(String urlText) throws Exception {
        String current = urlText;
        for (int redirect = 0; redirect < 8; redirect++) {
            URL url = new URL(current);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new Exception("更新地址必须使用 HTTPS");
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(20000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("User-Agent", USER_AGENT);
            connection.setRequestProperty("Referer", "https://gitee.com/");
            connection.setRequestProperty("Cache-Control", "no-cache");
            connection.setRequestProperty("Pragma", "no-cache");
            int code = connection.getResponseCode();
            if (code >= 300 && code < 400) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null) {
                    throw new Exception("更新服务器重定向缺少地址");
                }
                current = new URL(url, location).toString();
                continue;
            }
            if (code != 200) {
                connection.disconnect();
                throw new Exception("更新服务器返回 HTTP " + code);
            }
            return connection;
        }
        throw new Exception("更新地址重定向次数过多");
    }

    private static final class ManifestInfo {
        int versionCode;
        String versionName;
        String releasedAt;
        boolean force;
        JSONArray notes;
        JSONArray history;
        long size;
        String url;
        String sha256;
        /** 当天的修复包（可选）；功能与主包一致，仅版本号更高。 */
        ManifestInfo repair;
    }

    private ManifestInfo validateManifest(JSObject manifest) throws Exception {
        ManifestInfo info = parsePackageInfo(manifest);
        info.history = limitArray(manifest.optJSONArray("history"), 50);

        JSONObject repairJson = manifest.optJSONObject("repair");
        if (repairJson != null) {
            ManifestInfo repair = parsePackageInfo(repairJson);
            if (repair.versionCode <= info.versionCode) {
                throw new Exception("修复版 versionCode 必须大于主版本");
            }
            info.repair = repair;
        }
        return info;
    }

    private ManifestInfo parsePackageInfo(JSONObject manifest) throws Exception {
        int versionCode = manifest.optInt("versionCode", 0);
        String versionName = manifest.optString("versionName", "");
        validateVersionCode(versionName, versionCode);

        JSONObject apk = manifest.optJSONObject("apk");
        if (apk == null) {
            throw new Exception("更新清单缺少安装包信息");
        }
        String url = apk.optString("url", "");
        URL parsed = new URL(url);
        if (!"https".equalsIgnoreCase(parsed.getProtocol())) {
            throw new Exception("安装包地址必须使用 HTTPS");
        }
        String sha256 = apk.optString("sha256", "").toLowerCase(Locale.ROOT);
        if (!SHA256_PATTERN.matcher(sha256).matches()) {
            throw new Exception("更新清单的 SHA-256 无效");
        }
        long size = apk.optLong("size", 0);
        if (size <= 0) {
            throw new Exception("更新清单的安装包大小无效");
        }

        ManifestInfo info = new ManifestInfo();
        info.versionCode = versionCode;
        info.versionName = versionName;
        info.releasedAt = manifest.optString("releasedAt", "");
        info.force = manifest.optBoolean("force", false);
        info.notes = limitArray(manifest.optJSONArray("notes"), 30);
        info.size = size;
        info.url = url;
        info.sha256 = sha256;
        return info;
    }

    private void validateVersionCode(String versionName, int versionCode) throws Exception {
        Matcher matcher = SEMVER.matcher(versionName);
        if (!matcher.matches()) {
            throw new Exception("更新清单的版本号格式无效");
        }
        int major = Integer.parseInt(matcher.group(1));
        int minor = Integer.parseInt(matcher.group(2));
        int patch = Integer.parseInt(matcher.group(3));
        Integer repair = matcher.group(4) == null ? null : Integer.parseInt(matcher.group(4));
        int base = major * 10000 + minor * 100 + patch;
        boolean codeOk = repair == null
                ? (versionCode == base || versionCode == base * 100)
                : versionCode == base * 100 + repair;
        if (!codeOk || versionCode <= 0) {
            throw new Exception("更新清单 versionCode 与 versionName 不一致");
        }
    }

    /**
     * 选择本次要安装的包：
     * - 低于主版本的用户装主包（如 1.3.5 -> 1.3.6）；
     * - 已装主版本的用户装当天修复包（如 1.3.6 -> 1.3.6.1）；
     * - 已装修复包的用户不再提示。
     */
    private ManifestInfo chooseTarget(ManifestInfo info, int currentCode) {
        ManifestInfo best = null;
        if (info.versionCode > currentCode) {
            best = info;
        }
        if (info.repair != null
                && info.repair.versionCode > currentCode
                && (best == null || info.repair.versionCode < best.versionCode)) {
            best = info.repair;
        }
        if (best == null
                && info.versionCode == currentCode
                && info.sha256 != null
                && !info.sha256.isEmpty()
                && !info.sha256.equalsIgnoreCase(currentApkSha256())) {
            best = info;
        }
        return best;
    }

    private static JSONArray limitArray(JSONArray source, int limit) {
        JSONArray result = new JSONArray();
        if (source == null) return result;
        for (int i = 0; i < source.length() && i < limit; i++) {
            result.put(source.opt(i));
        }
        return result;
    }

    // ---------------------------------------------------------------- 下载

    private void startDownload() {
        ensureLoaded();
        boolean missingVersion = false;
        synchronized (lock) {
            String status = snapshot.optString("status", "idle");
            if ("downloading".equals(status) || "installing".equals(status)) return;
            if (snapshot.optInt("latestVersionCode", 0) <= 0) {
                put(snapshot, "status", "error");
                put(snapshot, "error", "没有可下载的版本");
                missingVersion = true;
            } else {
                cancelRequested = false;
                put(snapshot, "status", "downloading");
                put(snapshot, "progress", 0);
                put(snapshot, "error", null);
                put(snapshot, "errorCode", null);
            }
        }
        persist();
        broadcast();
        if (missingVersion) return;
        new Thread(this::performDownload, "asywl-apk-download").start();
    }

    private void performDownload() {
        ManifestInfo selected;
        synchronized (lock) {
            selected = activeTarget;
            if (selected == null && latestManifest != null) {
                // 进程被回收后恢复：从已缓存的清单重新选择目标包
                try {
                    selected = chooseTarget(validateManifest(latestManifest), currentVersionCode());
                    activeTarget = selected;
                } catch (Exception ignored) {
                }
            }
        }
        if (selected == null || selected.versionCode <= 0) {
            markDownloadError("没有可下载的版本");
            return;
        }
        int versionCode = selected.versionCode;
        String url = selected.url;
        String expectedSha = selected.sha256;
        long expectedSize = selected.size;

        File dir = new File(getContext().getFilesDir(), APK_DIR);
        if (!dir.exists() && !dir.mkdirs()) {
            markDownloadError("无法创建下载目录");
            return;
        }
        File target = new File(dir, "asywl-" + versionCode + ".apk");
        File part = new File(dir, "asywl-" + versionCode + ".apk.part");

        try {
            if (target.exists() && expectedSha.equalsIgnoreCase(sha256(target))) {
                markDownloaded(versionCode);
                return;
            }
            if (target.exists()) target.delete();
            if (part.exists()) part.delete();

            HttpURLConnection connection = openConnection(url);
            activeConnection = connection;
            try {
                long contentLength = connection.getContentLengthLong();
                long totalSize = expectedSize > 0 ? expectedSize : contentLength;
                try (
                        InputStream in = new BufferedInputStream(connection.getInputStream());
                        FileOutputStream out = new FileOutputStream(part)
                ) {
                    MessageDigest digest = MessageDigest.getInstance("SHA-256");
                    byte[] buffer = new byte[64 * 1024];
                    long total = 0;
                    long lastNotify = 0;
                    int read;
                    while ((read = in.read(buffer)) > 0) {
                        if (cancelRequested || destroyRequested) {
                            throw new InterruptedException("cancelled");
                        }
                        out.write(buffer, 0, read);
                        digest.update(buffer, 0, read);
                        total += read;
                        long now = System.currentTimeMillis();
                        if (now - lastNotify >= 250) {
                            updateProgress(totalSize > 0 ? Math.min(0.99, (double) total / totalSize) : 0);
                            lastNotify = now;
                        }
                    }
                    out.flush();
                    String actualSha = hex(digest.digest());
                    if (!actualSha.equalsIgnoreCase(expectedSha)) {
                        throw new Exception("安装包校验失败（SHA-256 不匹配）");
                    }
                }
            } finally {
                activeConnection = null;
                connection.disconnect();
            }

            verifyApk(part, versionCode);
            if (target.exists()) target.delete();
            if (!part.renameTo(target)) {
                throw new Exception("无法保存安装包");
            }
            markDownloaded(versionCode);
        } catch (InterruptedException cancelled) {
            part.delete();
            resetToAvailable();
        } catch (Exception e) {
            part.delete();
            if (cancelRequested || destroyRequested) {
                resetToAvailable();
            } else {
                markDownloadError(friendlyError(e));
            }
        }
    }

    private void updateProgress(double progress) {
        synchronized (lock) {
            put(snapshot, "progress", progress);
        }
        broadcast();
    }

    private void markDownloaded(int versionCode) {
        synchronized (lock) {
            put(snapshot, "status", "downloaded");
            put(snapshot, "progress", 1.0);
            put(snapshot, "error", null);
            put(snapshot, "errorCode", null);
            put(snapshot, "latestVersionCode", versionCode);
        }
        persist();
        broadcast();
    }

    private void markDownloadError(String message) {
        synchronized (lock) {
            put(snapshot, "status", "error");
            put(snapshot, "error", message);
            put(snapshot, "progress", 0);
        }
        persist();
        broadcast();
    }

    private void resetToAvailable() {
        synchronized (lock) {
            put(snapshot, "status", "available");
            put(snapshot, "progress", 0);
            put(snapshot, "error", null);
        }
        persist();
        broadcast();
    }

    private void verifyApk(File apk, int expectedVersionCode) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
        PackageInfo info = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (info == null) {
            throw new Exception("无法读取下载的安装包");
        }
        if (!getContext().getPackageName().equals(info.packageName)) {
            throw new Exception("安装包包名与当前应用不一致");
        }
        long code = Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
        if (code != expectedVersionCode) {
            throw new Exception("安装包版本与更新清单不一致");
        }
        byte[] expected = certSha256(selfSignatures());
        byte[] actual = certSha256(apkSignatures(info));
        if (!Arrays.equals(expected, actual)) {
            throw new Exception("安装包签名与当前应用不一致，已拒绝安装");
        }
    }

    private Signature[] selfSignatures() throws Exception {
        PackageManager pm = getContext().getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
        PackageInfo info = pm.getPackageInfo(getContext().getPackageName(), flags);
        return apkSignatures(info);
    }

    private static Signature[] apkSignatures(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= 28) {
            SigningInfo signingInfo = info.signingInfo;
            if (signingInfo == null) return new Signature[0];
            Signature[] signers = signingInfo.getApkContentsSigners();
            if (signers != null && signers.length > 0) return signers;
            Signature[] history = signingInfo.getSigningCertificateHistory();
            return history == null ? new Signature[0] : history;
        }
        return info.signatures == null ? new Signature[0] : info.signatures;
    }

    private static byte[] certSha256(Signature[] signatures) throws Exception {
        if (signatures == null || signatures.length == 0) {
            throw new Exception("无法读取安装包签名");
        }
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        return digest.digest(signatures[0].toByteArray());
    }

    private String currentApkSha256() {
        if (cachedCurrentApkSha != null) return cachedCurrentApkSha;
        try {
            cachedCurrentApkSha = sha256(new File(getContext().getPackageCodePath()));
        } catch (Exception error) {
            cachedCurrentApkSha = "";
        }
        return cachedCurrentApkSha;
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) > 0) {
                digest.update(buffer, 0, read);
            }
        }
        return hex(digest.digest());
    }

    // ---------------------------------------------------------------- 权限与工具

    private boolean canInstallPackages() {
        if (Build.VERSION.SDK_INT >= 26) {
            return getContext().getPackageManager().canRequestPackageInstalls();
        }
        return Settings.Secure.getInt(
                getContext().getContentResolver(),
                Settings.Secure.INSTALL_NON_MARKET_APPS,
                0
        ) == 1;
    }

    private void openInstallPermissionSettings() {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= 26) {
                intent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())
                );
            } else {
                intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity activity = getActivity();
            if (activity != null) {
                activity.runOnUiThread(() -> {
                    try {
                        getContext().startActivity(intent);
                    } catch (Exception ignored) {
                    }
                });
            } else {
                getContext().startActivity(intent);
            }
        } catch (Exception ignored) {
        }
    }

    private void maybeAutoStartAfterSetting() {
        synchronized (lock) {
            if (!"available".equals(snapshot.optString("status", ""))) return;
            if (snapshot.optBoolean("suppressed", false) && !snapshot.optBoolean("force", false)) return;
        }
        startDownload();
    }

    private boolean isSuppressed(int versionCode) {
        SharedPreferences p = prefs();
        long skipped = p.getLong("skipped_version_code", 0);
        long muted = p.getLong("muted_version_code", 0);
        return versionCode == skipped || versionCode == muted;
    }

    private File apkFile(int versionCode) {
        return new File(new File(getContext().getFilesDir(), APK_DIR), "asywl-" + versionCode + ".apk");
    }

    private String currentVersionName() {
        try {
            return getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "—";
        }
    }

    private int currentVersionCode() {
        try {
            PackageInfo info = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? (int) info.getLongVersionCode() : info.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private void ensureLoaded() {
        synchronized (lock) {
            if (snapshot != null) return;
            SharedPreferences p = prefs();
            JSObject restored = null;
            String raw = p.getString("state_json", null);
            if (raw != null) {
                try {
                    restored = new JSObject(raw);
                } catch (Exception ignored) {
                }
            }
            if (restored == null) restored = createInitialState(p);

            String status = restored.optString("status", "idle");
            if ("downloading".equals(status) || "checking".equals(status)) {
                put(restored, "status", restored.optInt("latestVersionCode", 0) > 0 ? "available" : "idle");
                put(restored, "progress", 0);
            }
            if ("installing".equals(status)) {
                int code = restored.optInt("latestVersionCode", 0);
                put(restored, "status", apkFile(code).exists() ? "downloaded" : "available");
            }
            // 安装成功后重启：清单版本不再高于当前版本，清理残留的「已下载」状态。
            int restoredLatestCode = restored.optInt("latestVersionCode", 0);
            if (restoredLatestCode > 0 && restoredLatestCode <= currentVersionCode()) {
                put(restored, "status", "idle");
                put(restored, "latestVersion", null);
                put(restored, "latestVersionCode", 0);
                put(restored, "progress", 0);
                put(restored, "prompt", false);
                put(restored, "suppressed", false);
                put(restored, "error", null);
                put(restored, "errorCode", null);
            }
            put(restored, "currentVersion", currentVersionName());
            put(restored, "currentVersionCode", currentVersionCode());
            put(restored, "autoDownload", p.getBoolean("auto_download", false));
            put(restored, "silentUpdate", p.getBoolean("silent_update", false));
            put(restored, "manifestUrl", MANIFEST_URL);
            put(restored, "prompt", false);
            snapshot = restored;

            String manifestRaw = p.getString("manifest_json", null);
            if (manifestRaw != null) {
                try {
                    latestManifest = new JSObject(manifestRaw);
                } catch (Exception ignored) {
                }
            }
        }
    }

    private JSObject createInitialState(SharedPreferences p) {
        JSObject state = new JSObject();
        put(state, "status", "idle");
        put(state, "currentVersion", currentVersionName());
        put(state, "latestVersion", null);
        put(state, "releasedAt", "");
        put(state, "force", false);
        put(state, "notes", new JSONArray());
        put(state, "history", new JSONArray());
        put(state, "size", null);
        put(state, "progress", 0);
        put(state, "error", null);
        put(state, "suppressed", false);
        put(state, "prompt", false);
        put(state, "origin", "startup");
        put(state, "autoDownload", p.getBoolean("auto_download", false));
        put(state, "silentUpdate", p.getBoolean("silent_update", false));
        put(state, "downloadUrl", null);
        put(state, "manifestUrl", MANIFEST_URL);
        put(state, "currentVersionCode", currentVersionCode());
        put(state, "latestVersionCode", 0);
        put(state, "errorCode", null);
        return state;
    }

    private JSObject settingsObject() {
        SharedPreferences p = prefs();
        JSObject settings = new JSObject();
        settings.put("autoDownload", p.getBoolean("auto_download", false));
        settings.put("silentUpdate", p.getBoolean("silent_update", false));
        settings.put("skippedVersionCode", p.getLong("skipped_version_code", 0));
        settings.put("mutedVersionCode", p.getLong("muted_version_code", 0));
        return settings;
    }

    private JSObject stateObject() {
        synchronized (lock) {
            JSObject result = new JSObject();
            if (snapshot == null) return result;
            try {
                JSONObject copy = new JSONObject(snapshot.toString());
                Iterator<String> keys = copy.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    result.put(key, copy.opt(key));
                }
            } catch (Exception ignored) {
            }
            return result;
        }
    }

    private void broadcast() {
        try {
            notifyListeners("updateStatus", new JSObject().put("state", stateObject()));
        } catch (Exception ignored) {
        }
    }

    private void persist() {
        synchronized (lock) {
            if (snapshot == null) return;
            prefs().edit().putString("state_json", snapshot.toString()).apply();
        }
    }

    private static void put(JSObject target, String key, Object value) {
        target.put(key, value == null ? JSONObject.NULL : value);
    }

    private static String hex(byte[] bytes) {
        StringBuilder builder = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            builder.append(String.format(Locale.ROOT, "%02x", b));
        }
        return builder.toString();
    }

    private static String friendlyError(Exception error) {
        String message = error.getMessage();
        if (message == null || message.trim().isEmpty()) {
            return "网络连接失败，请稍后重试";
        }
        return message.length() > 200 ? message.substring(0, 200) : message;
    }
}
