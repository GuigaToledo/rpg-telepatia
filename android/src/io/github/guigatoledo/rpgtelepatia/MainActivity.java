package io.github.guigatoledo.rpgtelepatia;

import android.Manifest;
import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.projection.MediaProjectionConfig;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Rational;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/** A tela é carregada do site, então correções chegam sem precisar instalar de novo. */
public class MainActivity extends Activity {
    private static final String APP_URL = "https://guigatoledo.github.io/rpg-telepatia/";
    private static final String HOST = "guigatoledo.github.io";
    private static final int ASK_MEDIA = 1;
    private static final int ASK_SCREEN = 3;
    private static final int ASK_FILE = 4;
    private ValueCallback<Uri[]> fileCallback;
    private OutputStream saving;
    private Uri savingUri;
    private boolean wantScreen;
    private boolean wantSound;

    private WebView web;
    /** Endereço da página principal; a ponte com o Android só atende quando é o próprio app. */
    private volatile String mainUrl = "";
    private PermissionRequest pending;
    private boolean inCall;
    private boolean pageReady;
    private String loginToken;
    private NativeAudio audio;
    private AudioDeviceCallback deviceCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(30, 26, 36));
        getWindow().setNavigationBarColor(Color.rgb(21, 18, 26));

        // Depurador do WebView só no APK de teste.
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(39, 34, 47));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " RpgTelepatiaAndroid/1.11");
        web.addJavascriptInterface(new Bridge(), "TelepatiaNative");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false; // players incorporados na página
                Uri url = request.getUrl();
                if (isApp(url)) return false;
                openExternal(url);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                mainUrl = url == null ? "" : url;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                mainUrl = url == null ? "" : url;
                pageReady = url.startsWith(APP_URL);
                deliverLogin();
                if (pageReady && isInPictureInPictureMode()) {
                    view.evaluateJavascript("window.Telepatia&&window.Telepatia.setMini&&window.Telepatia.setMini(true)", null);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }
        });

        web.getSettings().setSupportMultipleWindows(false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        .addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION);
                try {
                    startActivityForResult(pick, ASK_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        askMedia(request);
                    }
                });
            }
        });

        setContentView(web);
        audio = new NativeAudio(this, new NativeAudio.Sink() {
            @Override
            public void onMicChunk(final String base64) {
                web.post(new Runnable() {
                    @Override
                    public void run() {
                        web.evaluateJavascript("window.__tpMic&&window.__tpMic('" + base64 + "')", null);
                    }
                });
            }
        });
        ScreenService.listener = new ScreenService.Listener() {
            @Override
            public void onFrame(final String base64) {
                runScript("window.__tpScreen&&window.__tpScreen('" + base64 + "')");
            }

            @Override
            public void onScreenEnd() {
                runScript("window.__tpScreenEnd&&window.__tpScreenEnd()");
            }

            @Override
            public void onSound(String base64) {
                runScript("window.__tpApp&&window.__tpApp('" + base64 + "')");
            }

            @Override
            public void onSoundEnd() {
                runScript("window.__tpAppEnd&&window.__tpAppEnd()");
            }
        };
        // Avisa a página quando um microfone ou fone é conectado ou retirado.
        deviceCallback = new AudioDeviceCallback() {
            @Override
            public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
                devicesChanged();
            }

            @Override
            public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
                devicesChanged();
            }
        };
        ((AudioManager) getSystemService(Context.AUDIO_SERVICE)).registerAudioDeviceCallback(deviceCallback, null);
        readLogin(getIntent());
        web.loadUrl(APP_URL);
    }

    void runScript(final String code) {
        web.post(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(code, null);
            }
        });
    }

    // ---------- compartilhar tela e som ----------
    private void capture(boolean screen, boolean sound) {
        ScreenService service = ScreenService.running;
        if (service != null && service.canAdd(screen)) {
            startForegroundService(new Intent(this, ScreenService.class).putExtra("screen", screen).putExtra("audio", sound));
            return;
        }
        // Precisa de uma autorização nova: guarda o que já estava ligado para religar junto.
        wantScreen = screen || (service != null && service.hasScreen());
        wantSound = sound || (service != null && service.hasSound());
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        Intent ask = Build.VERSION.SDK_INT >= 34
                ? manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
                : manager.createScreenCaptureIntent();
        startActivityForResult(ask.addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION), ASK_SCREEN);
    }

    private void captureAnswered(int result, Intent data) {
        if (result == RESULT_OK && data != null && inCall) {
            final Intent start = new Intent(this, ScreenService.class).putExtra("code", result).putExtra("data", data)
                    .putExtra("screen", wantScreen).putExtra("audio", wantSound);
            if (ScreenService.running != null) {
                // Troca a autorização antiga sem avisar a página de que algo parou.
                final ScreenService.Listener keep = ScreenService.listener;
                ScreenService.listener = null;
                stopService(new Intent(this, ScreenService.class));
                web.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        ScreenService.listener = keep;
                        startForegroundService(start);
                    }
                }, 600);
            } else {
                startForegroundService(start);
            }
        } else {
            ScreenService service = ScreenService.running;
            if (wantScreen && (service == null || !service.hasScreen())) runScript("window.__tpScreenEnd&&window.__tpScreenEnd()");
            if (wantSound && (service == null || !service.hasSound())) runScript("window.__tpAppEnd&&window.__tpAppEnd()");
        }
    }
    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == ASK_SCREEN) captureAnswered(result, data);
        if (request == ASK_FILE && fileCallback != null) {
            List<Uri> chosen = new ArrayList<>();
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    for (int i = 0; i < clip.getItemCount(); i++) chosen.add(clip.getItemAt(i).getUri());
                } else if (data.getData() != null) {
                    chosen.add(data.getData());
                }
            }
            fileCallback.onReceiveValue(chosen.toArray(new Uri[0]));
            fileCallback = null;
        }
    }

    private void devicesChanged() {
        if (pageReady) web.evaluateJavascript("window.Telepatia&&window.Telepatia.audioChanged&&window.Telepatia.audioChanged()", null);
    }

    private boolean isApp(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getHost())
                && url.getPath() != null && url.getPath().startsWith("/rpg-telepatia/");
    }

    private void openExternal(Uri url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION));
        } catch (Exception ignored) {
            // Nenhum navegador disponível.
        }
    }

    private void showOffline() {
        pageReady = false;
        String html = "<meta name=viewport content='width=device-width'>"
                + "<body style='background:#27222f;color:#ece8f1;font-family:sans-serif;text-align:center;padding:30% 20px'>"
                + "<h2>Sem conex&atilde;o</h2><p>Verifique sua internet.</p>"
                + "<p><a style='color:#e8a33d' href='" + APP_URL + "'>Tentar de novo</a></p>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    // ---------- permissões de microfone e câmera ----------
    private static String androidPermission(String resource) {
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) return Manifest.permission.CAMERA;
        return null;
    }

    private void askMedia(PermissionRequest request) {
        if (!HOST.equals(request.getOrigin().getHost())) {
            request.deny();
            return;
        }
        List<String> missing = new ArrayList<>();
        for (String r : request.getResources()) {
            String p = androidPermission(r);
            if (p != null && checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
        }
        // Opcional: sem ela o fone Bluetooth não aparece como microfone.
        if (!missing.isEmpty() && Build.VERSION.SDK_INT >= 31
                && checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.BLUETOOTH_CONNECT);
        }
        if (missing.isEmpty()) {
            grant(request);
        } else {
            if (pending != null) pending.deny();
            pending = request;
            requestPermissions(missing.toArray(new String[0]), ASK_MEDIA);
        }
    }

    private void grant(PermissionRequest request) {
        List<String> allowed = new ArrayList<>();
        for (String r : request.getResources()) {
            String p = androidPermission(r);
            if (p != null && checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED) allowed.add(r);
        }
        if (allowed.isEmpty()) request.deny();
        else request.grant(allowed.toArray(new String[0]));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code == ASK_MEDIA && pending != null) {
            grant(pending);
            pending = null;
        }
    }

    // ---------- login ----------
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        readLogin(intent);
        deliverLogin();
    }

    private void readLogin(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !"rpgtelepatia".equals(data.getScheme())) return;
        loginToken = data.getEncodedFragment();
        intent.setData(null);
    }

    private void deliverLogin() {
        if (!pageReady || loginToken == null) return;
        web.evaluateJavascript("window.Telepatia&&window.Telepatia.receiveLogin&&window.Telepatia.receiveLogin("
                + JSONObject.quote(loginToken) + ")", null);
        loginToken = null;
    }

    // ---------- ciclo de vida ----------
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.Telepatia&&window.Telepatia.back&&window.Telepatia.back())", new android.webkit.ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if ("true".equals(handled)) return;
                if (!inCall) finish();
                else if (!enterMini()) moveTaskToBack(true);
            }
        });
    }

    // ---------- janela pequena ----------
    private PictureInPictureParams miniParams(boolean automatic) {
        PictureInPictureParams.Builder params = new PictureInPictureParams.Builder().setAspectRatio(new Rational(3, 4));
        if (Build.VERSION.SDK_INT >= 31) params.setAutoEnterEnabled(automatic);
        return params.build();
    }

    private boolean enterMini() {
        if (!inCall || !getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return false;
        try {
            return enterPictureInPictureMode(miniParams(true));
        } catch (Exception e) {
            return false;
        }
    }

    /** Botão início ou troca de aplicativo durante a chamada. No Android 12 ou mais novo é automático. */
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT < 31) enterMini();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean mini, Configuration config) {
        super.onPictureInPictureModeChanged(mini, config);
        web.evaluateJavascript("window.Telepatia&&window.Telepatia.setMini&&window.Telepatia.setMini(" + mini + ")", null);
    }

    @Override
    protected void onDestroy() {
        ((AudioManager) getSystemService(Context.AUDIO_SERVICE)).unregisterAudioDeviceCallback(deviceCallback);
        ScreenService.listener = null;
        stopService(new Intent(this, ScreenService.class));
        audio.stop();
        setCall(false);
        web.destroy();
        super.onDestroy();
    }

    private void setCall(boolean on) {
        if (on == inCall) return;
        inCall = on;
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                setPictureInPictureParams(miniParams(on));
            } catch (Exception ignored) {
                // Aparelho sem janela pequena.
            }
        }
        Intent service = new Intent(this, CallService.class);
        if (on) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 2);
            }
            // O serviço mantém o microfone funcionando com o app em segundo plano.
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                try {
                    startForegroundService(service);
                } catch (Exception ignored) {
                    // Sem o serviço a chamada funciona só com o app aberto.
                }
            }
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            stopService(service);
            stopService(new Intent(this, ScreenService.class));
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice();
            else am.setSpeakerphoneOn(false);
            am.setMode(AudioManager.MODE_NORMAL);
        }
    }

    // ---------- funções que a página pode chamar ----------
    private static String deviceName(AudioDeviceInfo d) {
        String product = String.valueOf(d.getProductName());
        switch (d.getType()) {
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE: return "Auricular (no ouvido)";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER: return "Viva-voz";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET: return "Fone com fio (com microfone)";
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES: return "Fone com fio";
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_HEADSET: return "USB / OTG: " + product;
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
            case 26: /* BLE_HEADSET */ return "Bluetooth: " + product;
            default: return product;
        }
    }

    private class Bridge {
        /** Página principal é o app? (o site carregado em outro endereço não usa a ponte) */
        private boolean ok() {
            return isApp(Uri.parse(mainUrl));
        }

        @JavascriptInterface
        public String audioDevices() {
            if (!ok()) return "[]";
            JSONArray list = new JSONArray();
            try {
                if (Build.VERSION.SDK_INT >= 31) {
                    AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                    for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                        list.put(new JSONObject().put("id", d.getId()).put("name", deviceName(d)));
                    }
                } else {
                    list.put(new JSONObject().put("id", -1).put("name", "Fone / auricular"));
                    list.put(new JSONObject().put("id", -2).put("name", "Viva-voz"));
                }
            } catch (JSONException ignored) {
                // Lista incompleta.
            }
            return list.toString();
        }

        @JavascriptInterface
        public boolean setAudioDevice(int id) {
            if (!ok()) return false;
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            if (Build.VERSION.SDK_INT >= 31) {
                for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                    if (d.getId() == id) return am.setCommunicationDevice(d);
                }
                am.clearCommunicationDevice();
                return false;
            }
            am.setSpeakerphoneOn(id == -2);
            return true;
        }

        // Microfone e saída escolhidos separadamente (ver NativeAudio).
        @JavascriptInterface
        public String deviceList() {
            if (!ok()) return "[]";
            return audio.devices();
        }

        @JavascriptInterface
        public boolean startAudio(int input, int output, int rate, boolean echo, boolean noise, boolean gain) {
            if (!ok()) return false;
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false;
            return audio.start(input, output, rate, echo, noise, gain);
        }

        @JavascriptInterface
        public void playAudio(String base64) {
            if (!ok()) return;
            audio.play(base64);
        }

        @JavascriptInterface
        public String audioRoute() {
            if (!ok()) return "";
            return audio.routed();
        }

        @JavascriptInterface
        public void stopAudio() {
            if (!ok()) return;
            audio.stop();
        }

        @JavascriptInterface
        public void startScreen() {
            if (!ok()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    capture(true, false);
                }
            });
        }

        @JavascriptInterface
        public void stopScreen() {
            if (!ok()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (ScreenService.running != null) ScreenService.running.stopScreen();
                }
            });
        }

        // Tela cheia dos vídeos: esconde as barras do Android.
        @JavascriptInterface
        public void setImmersive(final boolean on) {
            if (!ok()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    getWindow().getDecorView().setSystemUiVisibility(!on ? 0 : View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
                }
            });
        }

        // Qualidade da tela escolhida nas configurações.
        @JavascriptInterface
        public void setScreenQuality(int side, int fps) {
            if (!ok()) return;
            ScreenService.maxSide = Math.max(480, Math.min(1920, side));
            ScreenService.intervalMs = 1000 / Math.max(4, Math.min(15, fps));
        }

        // Som de outros aplicativos (participante "Música").
        @JavascriptInterface
        public void startAppAudio() {
            if (!ok()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    capture(false, true);
                }
            });
        }

        @JavascriptInterface
        public void stopAppAudio() {
            if (!ok()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (ScreenService.running != null) ScreenService.running.stopSound();
                }
            });
        }

        // Salvar um arquivo recebido no chat, em pedaços, na pasta Downloads.
        @JavascriptInterface
        public boolean saveBegin(String name, String mime) {
            if (!ok()) return false;
            try {
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    savingUri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    saving = getContentResolver().openOutputStream(savingUri);
                } else {
                    saving = new FileOutputStream(new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), safe));
                }
                return saving != null;
            } catch (Exception e) {
                saving = null;
                return false;
            }
        }

        @JavascriptInterface
        public void saveChunk(String base64) {
            if (!ok()) return;
            if (saving == null) return;
            try {
                saving.write(Base64.decode(base64, Base64.DEFAULT));
            } catch (Exception e) {
                saving = null;
                if (savingUri != null) getContentResolver().delete(savingUri, null, null);
            }
        }

        @JavascriptInterface
        public boolean saveEnd() {
            if (!ok()) return false;
            if (saving == null) return false;
            try {
                saving.close();
                return true;
            } catch (Exception e) {
                return false;
            } finally {
                saving = null;
                savingUri = null;
            }
        }

        // Atualização do aplicativo.
        @JavascriptInterface
        public int appVersion() {
            if (!ok()) return 0;
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            } catch (PackageManager.NameNotFoundException e) {
                return 0;
            }
        }

        // Chamado pelo botão "Atualizar".
        @JavascriptInterface
        public boolean installUpdate(String url, String sha256) {
            if (!ok()) return false;
            return AppUpdater.start(MainActivity.this, url, sha256);
        }

        @JavascriptInterface
        public void setInCall(final boolean on) {
            if (!ok()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    setCall(on);
                }
            });
        }

        @JavascriptInterface
        public void share(String text) {
            if (!ok()) return;
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            startActivity(Intent.createChooser(send, "Convidar para a mesa").addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION));
        }

        @JavascriptInterface
        public void openLogin(String url) {
            if (!ok()) return;
            Uri uri = Uri.parse(url);
            if ("https".equals(uri.getScheme()) && "accounts.google.com".equals(uri.getHost())) openExternal(uri);
        }
    }
}
