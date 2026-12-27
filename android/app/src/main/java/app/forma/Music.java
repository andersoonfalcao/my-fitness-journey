package app.forma;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.browse.MediaBrowser;
import android.media.session.MediaController;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.Base64;
import android.util.Log;
import android.view.KeyEvent;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * YouTube Music in the workout. The buttons work like a headset's, which needs no permission. The song's name comes
 * from YouTube Music itself when it accepts the connection. "Acesso às notificações" would always give the name, but
 * Play Protect refuses to install APKs from outside the store that ask for it, and then no update of forma would go in.
 */
final class Music {
    static final String YTM = "com.google.android.apps.youtube.music";
    private static final long RETRY_MS = 30_000;
    private static final int COVER_PX = 160;

    private final Context context;
    private final Consumer<JSONObject> out;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final AudioManager audio;
    private MediaBrowser browser;
    private MediaController player;
    private long triedAt = -RETRY_MS;
    private String sentCover;

    private final MediaController.Callback onPlayer = new MediaController.Callback() {
        @Override public void onMetadataChanged(MediaMetadata m) { tell(); }
        @Override public void onPlaybackStateChanged(PlaybackState s) { tell(); }
        @Override public void onSessionDestroyed() { drop(); tell(); }
    };

    Music(Context c, Consumer<JSONObject> out) { context = c; this.out = out; audio = c.getSystemService(AudioManager.class); }

    /** "start" (the player came on screen), "state", "play", "pause", "next" or "previous". */
    void act(String what) {
        connect();
        switch (what) {
            case "start": sentCover = null; tell(); return;
            case "state": tell(); return;
            case "play": if (player != null) player.getTransportControls().play(); else key(KeyEvent.KEYCODE_MEDIA_PLAY); break;
            case "pause": if (player != null) player.getTransportControls().pause(); else key(KeyEvent.KEYCODE_MEDIA_PAUSE); break;
            case "next": if (player != null) player.getTransportControls().skipToNext(); else key(KeyEvent.KEYCODE_MEDIA_NEXT); break;
            case "previous": if (player != null) player.getTransportControls().skipToPrevious(); else key(KeyEvent.KEYCODE_MEDIA_PREVIOUS); break;
            default: return;
        }
        // Without the player's own notice, the sound itself tells whether it started or stopped.
        ui.postDelayed(this::tell, 900);
    }

    private void key(int code) {
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
    }

    private void connect() {
        if (player != null || SystemClock.elapsedRealtime() - triedAt < RETRY_MS) return;
        triedAt = SystemClock.elapsedRealtime();
        drop();
        List<ResolveInfo> found = context.getPackageManager().queryIntentServices(new Intent("android.media.browse.MediaBrowserService").setPackage(YTM), 0);
        if (found.isEmpty()) return;
        ComponentName service = new ComponentName(YTM, found.get(0).serviceInfo.name);
        browser = new MediaBrowser(context, service, new MediaBrowser.ConnectionCallback() {
            @Override public void onConnected() {
                player = new MediaController(context, browser.getSessionToken());
                player.registerCallback(onPlayer, ui);
                tell();
            }
            @Override public void onConnectionFailed() { Log.i("Forma", "o YouTube Music não aceitou a conexão"); drop(); }
            @Override public void onConnectionSuspended() { drop(); tell(); }
        }, null);
        try { browser.connect(); } catch (RuntimeException e) { Log.i("Forma", "sem conexão com o YouTube Music", e); drop(); }
    }

    private void drop() {
        if (player != null) player.unregisterCallback(onPlayer);
        player = null;
        MediaBrowser b = browser;
        browser = null;
        if (b != null) b.disconnect();
    }

    private void tell() {
        try {
            MediaMetadata m = player == null ? null : player.getMetadata();
            PlaybackState s = player == null ? null : player.getPlaybackState();
            String title = m == null ? null : first(m, MediaMetadata.METADATA_KEY_TITLE, MediaMetadata.METADATA_KEY_DISPLAY_TITLE);
            JSONObject o = new JSONObject().put("type", "music").put("installed", context.getPackageManager().getLaunchIntentForPackage(YTM) != null);
            if (title == null) { out.accept(o.put("playing", audio.isMusicActive())); return; }
            String artist = first(m, MediaMetadata.METADATA_KEY_ARTIST, MediaMetadata.METADATA_KEY_ALBUM_ARTIST, MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE);
            boolean playing = s != null && (s.getState() == PlaybackState.STATE_PLAYING || s.getState() == PlaybackState.STATE_BUFFERING);
            long at = s == null ? 0 : Math.max(0, s.getPosition());
            if (playing && s.getLastPositionUpdateTime() > 0) at += (long) ((SystemClock.elapsedRealtime() - s.getLastPositionUpdateTime()) * s.getPlaybackSpeed());
            o.put("playing", playing).put("title", title).put("artist", artist == null ? "" : artist).put("progressMs", at).put("durationMs", Math.max(0, m.getLong(MediaMetadata.METADATA_KEY_DURATION)));
            Bitmap art = art(m);
            // The cover is the heavy part: it goes once per song (the bitmap may come after the name).
            String cover = title + "|" + artist + "|" + (art != null);
            if (!cover.equals(sentCover)) { o.put("image", art == null ? JSONObject.NULL : small(art)); sentCover = cover; }
            out.accept(o);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String first(MediaMetadata m, String... keys) {
        for (String k : keys) { CharSequence v = m.getText(k); if (!TextUtils.isEmpty(v)) return v.toString(); }
        return null;
    }

    private static Bitmap art(MediaMetadata m) {
        for (String k : new String[] {MediaMetadata.METADATA_KEY_ALBUM_ART, MediaMetadata.METADATA_KEY_ART, MediaMetadata.METADATA_KEY_DISPLAY_ICON}) {
            Bitmap b = m.getBitmap(k);
            if (b != null) return b;
        }
        return null;
    }

    private static String small(Bitmap art) {
        // Covers from other apps may live in graphics memory, which can't be compressed directly.
        Bitmap b = art.getConfig() == Bitmap.Config.HARDWARE ? art.copy(Bitmap.Config.ARGB_8888, false) : art;
        double scale = Math.min(1, (double) COVER_PX / Math.max(b.getWidth(), b.getHeight()));
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        Bitmap.createScaledBitmap(b, Math.max(1, (int) (b.getWidth() * scale)), Math.max(1, (int) (b.getHeight() * scale)), true).compress(Bitmap.CompressFormat.JPEG, 85, bytes);
        return "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
    }
}
