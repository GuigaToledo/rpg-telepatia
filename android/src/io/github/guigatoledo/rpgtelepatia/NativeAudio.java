package io.github.guigatoledo.rpgtelepatia;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.AudioEffect;
import android.media.audiofx.AutomaticGainControl;
import android.media.audiofx.NoiseSuppressor;
import android.os.Build;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Grava e toca o áudio direto pelo Android, escolhendo o microfone e a saída separadamente.
 * No modo de chamada comum o sistema trata os dois como um par (ex.: viva-voz derruba o microfone OTG).
 */
class NativeAudio {
    /** Recebe os blocos de 20 ms captados pelo microfone (PCM de 16 bits em base64). */
    interface Sink {
        void onMicChunk(String base64);
    }

    private final AudioManager manager;
    private final Sink sink;
    private final List<AudioEffect> effects = new ArrayList<>();
    private AudioRecord record;
    private AudioTrack track;
    private Thread reader;
    private volatile boolean running;
    private boolean changedMode;

    NativeAudio(Context context, Sink sink) {
        this.manager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        this.sink = sink;
    }

    // ---------- lista de aparelhos ----------
    private static String name(AudioDeviceInfo d, boolean input) {
        String product = String.valueOf(d.getProductName());
        switch (d.getType()) {
            case AudioDeviceInfo.TYPE_BUILTIN_MIC: return "Microfone do celular";
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE: return "Auricular (no ouvido)";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER: return "Viva-voz";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET: return input ? "Microfone do fone com fio" : "Fone com fio";
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES: return "Fone com fio";
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_USB_ACCESSORY: return "USB / OTG: " + product;
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO: return "Bluetooth (chamada): " + product;
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP: return "Bluetooth (música): " + product;
            case 26: /* BLE_HEADSET */
            case 27: /* BLE_SPEAKER */ return "Bluetooth LE: " + product;
            case AudioDeviceInfo.TYPE_LINE_ANALOG:
            case AudioDeviceInfo.TYPE_LINE_DIGITAL: return "Linha: " + product;
            case AudioDeviceInfo.TYPE_HDMI: return "HDMI";
            default: return null; // aparelhos internos do sistema
        }
    }

    private JSONArray list(int flag) throws JSONException {
        boolean input = flag == AudioManager.GET_DEVICES_INPUTS;
        JSONArray out = new JSONArray();
        Set<String> seen = new HashSet<>();
        for (AudioDeviceInfo d : manager.getDevices(flag)) {
            String n = name(d, input);
            if (n != null && seen.add(n)) out.put(new JSONObject().put("id", d.getId()).put("name", n));
        }
        return out;
    }

    String devices() {
        try {
            return new JSONObject()
                    .put("inputs", list(AudioManager.GET_DEVICES_INPUTS))
                    .put("outputs", list(AudioManager.GET_DEVICES_OUTPUTS))
                    .toString();
        } catch (JSONException e) {
            return "{\"inputs\":[],\"outputs\":[]}";
        }
    }

    private AudioDeviceInfo find(int flag, int id) {
        for (AudioDeviceInfo d : manager.getDevices(flag)) {
            if (d.getId() == id) return d;
        }
        return null;
    }

    // ---------- gravação e reprodução ----------
    @SuppressLint("MissingPermission") // quem chama confere a permissão
    synchronized boolean start(int inputId, int outputId, int rate, boolean echo, boolean noise, boolean gain) {
        stop();
        try {
            AudioDeviceInfo input = find(AudioManager.GET_DEVICES_INPUTS, inputId);
            AudioDeviceInfo output = find(AudioManager.GET_DEVICES_OUTPUTS, outputId);

            // Auricular e Bluetooth de chamada só funcionam no modo de comunicação.
            AudioDeviceInfo call = null;
            if (output != null && (output.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                    || output.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO)) call = output;
            else if (input != null && input.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) call = input;
            if (call != null) {
                manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                if (Build.VERSION.SDK_INT >= 31) {
                    for (AudioDeviceInfo d : manager.getAvailableCommunicationDevices()) {
                        if (d.getType() == call.getType()) {
                            manager.setCommunicationDevice(d);
                            break;
                        }
                    }
                } else if (call.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) {
                    manager.startBluetoothSco();
                    manager.setBluetoothScoOn(true);
                }
                changedMode = true;
            } else {
                manager.setMode(AudioManager.MODE_NORMAL);
            }

            final int samples = rate / 25; // blocos de 40 ms: menos trabalho para o celular
            int inMin = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            record = new AudioRecord(MediaRecorder.AudioSource.MIC, rate, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, Math.max(inMin, samples * 8));
            if (record.getState() != AudioRecord.STATE_INITIALIZED) throw new IllegalStateException("microfone");
            if (input != null) record.setPreferredDevice(input);

            int outMin = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            track = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(call != null ? AudioAttributes.USAGE_VOICE_COMMUNICATION : AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build())
                    .setAudioFormat(new AudioFormat.Builder()
                            .setSampleRate(rate)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build())
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .setBufferSizeInBytes(Math.max(outMin, samples * 8))
                    .build();
            if (output != null) track.setPreferredDevice(output);

            int session = record.getAudioSessionId();
            if (echo && AcousticEchoCanceler.isAvailable()) enable(AcousticEchoCanceler.create(session));
            if (noise && NoiseSuppressor.isAvailable()) enable(NoiseSuppressor.create(session));
            if (gain && AutomaticGainControl.isAvailable()) enable(AutomaticGainControl.create(session));

            record.startRecording();
            track.play();
            // Começa com 60 ms de silêncio de folga, para pequenos atrasos não estalarem.
            byte[] cushion = new byte[samples * 3];
            track.write(cushion, 0, cushion.length, AudioTrack.WRITE_NON_BLOCKING);
            running = true;
            final AudioRecord source = record;
            reader = new Thread("telepatia-mic") {
                @Override
                public void run() {
                    byte[] chunk = new byte[samples * 2];
                    while (running) {
                        int got = 0;
                        while (running && got < chunk.length) {
                            int n = source.read(chunk, got, chunk.length - got);
                            if (n <= 0) return;
                            got += n;
                        }
                        if (running) sink.onMicChunk(Base64.encodeToString(chunk, Base64.NO_WRAP));
                    }
                }
            };
            reader.start();
            return true;
        } catch (Exception e) {
            stop();
            return false;
        }
    }

    private void enable(AudioEffect effect) {
        if (effect == null) return;
        effect.setEnabled(true);
        effects.add(effect);
    }

    synchronized void play(String base64) {
        if (track == null) return;
        byte[] data = Base64.decode(base64, Base64.DEFAULT);
        // Sem esperar: se a fila estiver cheia, o excesso é descartado e o atraso não cresce.
        track.write(data, 0, data.length, AudioTrack.WRITE_NON_BLOCKING);
    }

    /** Nomes dos aparelhos que o Android está usando de verdade neste momento. */
    synchronized String routed() {
        try {
            JSONObject out = new JSONObject();
            if (record != null && record.getRoutedDevice() != null) out.put("input", name(record.getRoutedDevice(), true));
            if (track != null && track.getRoutedDevice() != null) out.put("output", name(track.getRoutedDevice(), false));
            return out.toString();
        } catch (JSONException e) {
            return "{}";
        }
    }

    synchronized void stop() {
        running = false;
        if (record != null) {
            try {
                record.stop(); // destrava a leitura em andamento
            } catch (Exception ignored) {
                // Já estava parado.
            }
        }
        if (reader != null) {
            try {
                reader.join(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            reader = null;
        }
        for (AudioEffect e : effects) e.release();
        effects.clear();
        if (record != null) record.release();
        if (track != null) track.release();
        record = null;
        track = null;
        if (changedMode) {
            if (Build.VERSION.SDK_INT >= 31) manager.clearCommunicationDevice();
            else {
                manager.setBluetoothScoOn(false);
                manager.stopBluetoothSco();
            }
            manager.setMode(AudioManager.MODE_NORMAL);
            changedMode = false;
        }
    }
}
