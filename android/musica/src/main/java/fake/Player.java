package fake;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Bundle;
import android.util.Log;

/** A player with three songs; "aceita" says whether it lets other apps connect to it, which YouTube Music may refuse. */
public class Player extends Activity {
    static MediaSession session;
    static boolean accepts;
    private int song;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        accepts = getIntent().getBooleanExtra("aceita", false);
        session = new MediaSession(this, "fake");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { state(true); }
            @Override public void onPause() { state(false); }
            @Override public void onSkipToNext() { play(song + 1); }
            @Override public void onSkipToPrevious() { play(song + 2); }
        });
        play(0);
        session.setActive(true);
    }

    @Override protected void onNewIntent(Intent i) { accepts = i.getBooleanExtra("aceita", false); }

    private void play(int n) {
        song = n % 3;
        Bitmap art = Bitmap.createBitmap(600, 600, Bitmap.Config.ARGB_8888);
        new Canvas(art).drawColor(new int[] {0xff7a4cff, 0xffff7a4c, 0xff1fa87a}[song]);
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, "Música " + song).putString(MediaMetadata.METADATA_KEY_ARTIST, "Artista de teste")
            .putLong(MediaMetadata.METADATA_KEY_DURATION, 214000).putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art).build());
        state(true);
    }

    private void state(boolean on) {
        session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .setState(on ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, 61000, on ? 1 : 0).build());
        Log.i("MusicaFalsa", "música " + song + (on ? " tocando" : " pausada"));
    }
}
