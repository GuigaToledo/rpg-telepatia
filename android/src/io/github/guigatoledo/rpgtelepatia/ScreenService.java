package io.github.guigatoledo.rpgtelepatia;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Display;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * Captura do sistema: a tela (imagens JPEG) e/ou o som dos outros aplicativos.
 * As duas usam a mesma autorização, pedida pelo Android.
 */
public class ScreenService extends Service {
    interface Listener {
        void onFrame(String base64);

        void onScreenEnd();

        void onSound(String base64);

        void onSoundEnd();
    }

    static Listener listener;
    static volatile ScreenService running;

    private static final String CHANNEL = "tela";
    private static final int INTERVAL_MS = 125;
    private static final int MAX_SIDE = 1280;

    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private HandlerThread thread;
    private Handler handler;
    private int width;
    private int height;
    private boolean screenOn;
    private boolean displayUsed; // o Android só permite criar a captura de tela uma vez por autorização
    private AudioRecord sound;
    private Thread soundThread;
    private volatile boolean soundOn;

    /** Dá para ligar sem pedir autorização de novo? */
    boolean canAdd(boolean screen) {
        return projection != null && (!screen || !displayUsed);
    }

    boolean hasScreen() {
        return screenOn;
    }

    boolean hasSound() {
        return soundOn;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        boolean screen = intent.getBooleanExtra("screen", false);
        boolean audio = intent.getBooleanExtra("audio", false);
        try {
            if (projection == null) open(intent);
            if (screen) startScreen();
            if (audio) startSound();
        } catch (Exception e) {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void open(Intent intent) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Compartilhamento", NotificationManager.IMPORTANCE_LOW));
        PendingIntent back = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, CHANNEL)
                .setContentTitle("Rpg Telepatia")
                .setContentText("Compartilhando com a mesa. Toque para voltar.")
                .setSmallIcon(android.R.drawable.ic_menu_share)
                .setContentIntent(back)
                .setOngoing(true)
                .build();
        // O Android exige o aviso fixo antes de começar a capturar.
        if (Build.VERSION.SDK_INT >= 29) startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(2, n);
        MediaProjectionManager manager = getSystemService(MediaProjectionManager.class);
        projection = manager.getMediaProjection(intent.getIntExtra("code", Activity.RESULT_CANCELED),
                (Intent) intent.getParcelableExtra("data"));
        thread = new HandlerThread("telepatia-tela");
        thread.start();
        handler = new Handler(thread.getLooper());
        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                stopSelf();
            }
        }, handler);
        running = this;
    }

    // ---------- tela ----------
    private void startScreen() {
        if (screenOn) return;
        screenOn = true;
        displayUsed = true;
        resize();
        handler.post(capture);
    }

    void stopScreen() {
        if (!screenOn) return;
        screenOn = false;
        handler.removeCallbacks(capture);
        if (display != null) display.release();
        display = null;
        if (listener != null) listener.onScreenEnd();
        if (!soundOn) stopSelf();
    }

    /** Cria ou ajusta a área de captura (muda quando o celular é girado). */
    private void resize() {
        DisplayMetrics metrics = new DisplayMetrics();
        getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealMetrics(metrics);
        float scale = Math.min(1f, (float) MAX_SIDE / Math.max(metrics.widthPixels, metrics.heightPixels));
        int w = Math.round(metrics.widthPixels * scale) & ~1;
        int h = Math.round(metrics.heightPixels * scale) & ~1;
        if (display != null && w == width && h == height) return;
        width = w;
        height = h;
        ImageReader old = reader;
        reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2);
        if (display == null) {
            display = projection.createVirtualDisplay("telepatia", w, h, metrics.densityDpi,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, handler);
        } else {
            display.resize(w, h, metrics.densityDpi);
            display.setSurface(reader.getSurface());
        }
        if (old != null) old.close();
    }

    private final Runnable capture = new Runnable() {
        @Override
        public void run() {
            if (projection == null || !screenOn) return;
            try {
                resize();
                try (Image image = reader.acquireLatestImage()) {
                    if (image != null) send(image);
                }
            } catch (Exception ignored) {
                // Quadro perdido; tenta o próximo.
            }
            handler.postDelayed(this, INTERVAL_MS);
        }
    };

    private void send(Image image) {
        Image.Plane plane = image.getPlanes()[0];
        ByteBuffer buffer = plane.getBuffer();
        int padded = plane.getRowStride() / plane.getPixelStride();
        Bitmap full = Bitmap.createBitmap(padded, image.getHeight(), Bitmap.Config.ARGB_8888);
        full.copyPixelsFromBuffer(buffer);
        Bitmap frame = padded == image.getWidth() ? full : Bitmap.createBitmap(full, 0, 0, image.getWidth(), image.getHeight());
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        frame.compress(Bitmap.CompressFormat.JPEG, 65, out);
        if (frame != full) frame.recycle();
        full.recycle();
        Listener current = listener;
        if (current != null) current.onFrame(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
    }

    // ---------- som dos outros aplicativos (Android 10 ou mais novo) ----------
    @SuppressLint("MissingPermission") // a permissão de microfone já foi dada ao entrar na mesa
    private void startSound() {
        if (soundOn) return;
        if (Build.VERSION.SDK_INT < 29) {
            if (listener != null) listener.onSoundEnd();
            if (!screenOn) stopSelf();
            return;
        }
        AudioPlaybackCaptureConfiguration config = new AudioPlaybackCaptureConfiguration.Builder(projection)
                .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                .addMatchingUsage(AudioAttributes.USAGE_GAME)
                .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                .excludeUid(android.os.Process.myUid()) // nunca o som da própria mesa
                .build();
        sound = new AudioRecord.Builder()
                .setAudioFormat(new AudioFormat.Builder()
                        .setSampleRate(48000)
                        .setChannelMask(AudioFormat.CHANNEL_IN_STEREO)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .build())
                .setBufferSizeInBytes(3840 * 12)
                .setAudioPlaybackCaptureConfig(config)
                .build();
        sound.startRecording();
        soundOn = true;
        final AudioRecord source = sound;
        soundThread = new Thread("telepatia-som") {
            @Override
            public void run() {
                byte[] chunk = new byte[3840 * 2]; // 40 ms
                while (soundOn) {
                    int got = 0;
                    while (soundOn && got < chunk.length) {
                        int n = source.read(chunk, got, chunk.length - got);
                        if (n <= 0) return;
                        got += n;
                    }
                    Listener current = listener;
                    if (soundOn && current != null) current.onSound(Base64.encodeToString(chunk, Base64.NO_WRAP));
                }
            }
        };
        soundThread.start();
    }

    void stopSound() {
        if (!soundOn) return;
        releaseSound();
        if (listener != null) listener.onSoundEnd();
        if (!screenOn) stopSelf();
    }

    private void releaseSound() {
        soundOn = false;
        if (sound == null) return;
        try {
            sound.stop();
        } catch (Exception ignored) {
            // Já estava parado.
        }
        if (soundThread != null) {
            try {
                soundThread.join(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        sound.release();
        sound = null;
    }

    @Override
    public void onDestroy() {
        running = null;
        MediaProjection active = projection;
        projection = null;
        boolean hadScreen = screenOn;
        boolean hadSound = soundOn;
        screenOn = false;
        releaseSound();
        if (handler != null) handler.removeCallbacksAndMessages(null);
        if (thread != null) {
            thread.quitSafely();
            try {
                thread.join(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        if (display != null) display.release();
        if (active != null) active.stop();
        if (reader != null) reader.close();
        if (listener != null) {
            if (hadScreen) listener.onScreenEnd();
            if (hadSound) listener.onSoundEnd();
        }
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
