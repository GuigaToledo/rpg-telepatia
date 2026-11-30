package io.github.guigatoledo.rpgtelepatia;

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

/** Captura a tela do celular e entrega imagens JPEG à página, cerca de 8 por segundo. */
public class ScreenService extends Service {
    interface Listener {
        void onFrame(String base64);

        void onEnd();
    }

    static Listener listener;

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

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || projection != null) return START_NOT_STICKY;
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Compartilhamento de tela", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, CHANNEL)
                .setContentTitle("Rpg Telepatia")
                .setContentText("Sua tela está sendo compartilhada. Toque para voltar.")
                .setSmallIcon(android.R.drawable.ic_menu_share)
                .setContentIntent(open)
                .setOngoing(true)
                .build();
        try {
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
            resize();
            handler.post(capture);
        } catch (Exception e) {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    /** Cria ou ajusta a área de captura (muda quando o celular é girado). */
    private void resize() {
        DisplayMetrics metrics = new DisplayMetrics();
        getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealMetrics(metrics);
        float scale = Math.min(1f, (float) MAX_SIDE / Math.max(metrics.widthPixels, metrics.heightPixels));
        int w = Math.round(metrics.widthPixels * scale) & ~1;
        int h = Math.round(metrics.heightPixels * scale) & ~1;
        if (w == width && h == height) return;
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
            if (projection == null) return;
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

    @Override
    public void onDestroy() {
        MediaProjection active = projection;
        projection = null;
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
        if (listener != null) listener.onEnd();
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
