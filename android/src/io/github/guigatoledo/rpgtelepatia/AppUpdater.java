package io.github.guigatoledo.rpgtelepatia;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/** Baixa o APK novo, confere e pede ao Android para instalar por cima. */
final class AppUpdater {
    private static final String ALLOWED = "https://github.com/GuigaToledo/rpg-telepatia/releases/download/";
    private static final String ACTION = "io.github.guigatoledo.rpgtelepatia.INSTALL";
    private static volatile boolean busy;

    private AppUpdater() {
    }

    static boolean start(final Activity activity, final String url, final String sha256) {
        if (!url.startsWith(ALLOWED) || !sha256.matches("[a-f0-9]{64}")) return false;
        // O Android exige que a pessoa libere a instalação por este aplicativo (uma vez).
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION));
            toast(activity, "Permita a instalação e toque em Atualizar de novo.");
            return true;
        }
        if (busy) return true;
        busy = true;
        new Thread("telepatia-atualiza") {
            @Override
            public void run() {
                try {
                    install(activity, url, sha256);
                } catch (Exception e) {
                    toast(activity, "Não consegui atualizar: " + e.getMessage());
                    progress(activity, -1);
                } finally {
                    busy = false;
                }
            }
        }.start();
        return true;
    }

    private static void install(final Activity activity, String url, String sha256) throws Exception {
        PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(activity.getPackageName());
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
            long got = 0;
            int shown = -1;
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = connection.getInputStream(); OutputStream out = session.openWrite("app", 0, -1)) {
                byte[] buffer = new byte[65536];
                for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
                    digest.update(buffer, 0, n);
                    out.write(buffer, 0, n);
                    got += n;
                    long total = connection.getContentLength();
                    int percent = total > 0 ? (int) (got * 100 / total) : 0;
                    if (percent != shown) {
                        shown = percent;
                        progress(activity, percent);
                    }
                }
                session.fsync(out);
            }
            StringBuilder found = new StringBuilder();
            for (byte b : digest.digest()) found.append(String.format("%02x", b));
            if (!found.toString().equals(sha256)) {
                session.abandon();
                throw new SecurityException("o arquivo baixado não confere");
            }
            Context app = activity.getApplicationContext();
            BroadcastReceiver receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                        Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                        context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        return;
                    }
                    if (status != PackageInstaller.STATUS_SUCCESS) {
                        toast(activity, "A instalação não foi concluída.");
                    }
                    context.unregisterReceiver(this);
                }
            };
            if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(receiver, new IntentFilter(ACTION), Context.RECEIVER_NOT_EXPORTED);
            else app.registerReceiver(receiver, new IntentFilter(ACTION));
            PendingIntent result = PendingIntent.getBroadcast(app, id, new Intent(ACTION).setPackage(app.getPackageName()),
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
            session.commit(result.getIntentSender());
        }
    }

    /** Mostra o andamento na página (-1 = falhou). */
    private static void progress(Activity activity, int percent) {
        if (activity instanceof MainActivity) ((MainActivity) activity).runScript("window.__tpUpdate&&window.__tpUpdate(" + percent + ")");
    }

    private static void toast(final Activity activity, final String text) {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(activity, text, Toast.LENGTH_LONG).show();
            }
        });
    }
}