package app.forma;

import android.content.Context;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Reads Health Connect and sends it to the person's account. Blocks: never on the main thread. */
final class HealthSync {
    enum Outcome { SENT, REFUSED, FAILED, SKIPPED }
    static final class Result {
        final Outcome outcome;
        final String text;
        Result(Outcome o, String t) { outcome = o; text = t; }
    }

    /** One send at a time: opening the app and the scheduled job may meet. */
    static synchronized Result run(Context c) {
        Store store = new Store(c);
        HealthReader reader = new HealthReader(c);
        String key = store.key();
        if (key == null || !reader.mayAny()) return new Result(Outcome.SKIPPED, "");
        try {
            // The first send, and the first after an update, brings the month Health Connect allows; after that, enough for a phone left off for two days.
            long away = System.currentTimeMillis() - store.lastAt();
            int days = store.lastAt() == 0 || store.lastVersion() != BuildConfig.VERSION_CODE ? 30 : (int) Math.min(30, 3 + away / 86_400_000L);
            return send(store, key, reader.read(days).toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            return new Result(Outcome.FAILED, "Não deu para enviar agora (" + e.getClass().getSimpleName() + "). O forma tenta de novo sozinho.");
        }
    }

    private static Result send(Store store, String key, byte[] body) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(BuildConfig.INGEST).openConnection();
        try {
            h.setConnectTimeout(20_000);
            h.setReadTimeout(60_000);
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", "application/json");
            h.setRequestProperty("Authorization", "Bearer " + key);
            h.setFixedLengthStreamingMode(body.length);
            h.getOutputStream().write(body);
            int code = h.getResponseCode();
            InputStream in = code < 400 ? h.getInputStream() : h.getErrorStream();
            String text = in == null ? "" : new String(in.readAllBytes(), StandardCharsets.UTF_8);
            if (code == 200) { store.sent(text); return new Result(Outcome.SENT, text); }
            if (code == 401) { store.refused(); return new Result(Outcome.REFUSED, text); }
            return new Result(Outcome.FAILED, "O servidor respondeu " + code + ". O forma tenta de novo sozinho.");
        } finally {
            h.disconnect();
        }
    }

    private HealthSync() {}
}
