package fake;

import android.app.Activity;
import android.content.Intent;
import android.graphics.*;
import android.media.MediaMetadata;
import android.media.session.*;
import android.net.Uri;
import android.os.*;
import android.widget.TextView;

public class Player extends Activity {
    private static final String[] SONGS = {"Música de teste um", "Música de teste dois", "Uma música de teste com um nome bem comprido para caber na linha"};
    private MediaSession session;
    private TextView view;
    private int song;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        view = new TextView(this);
        setContentView(view);
        session = new MediaSession(this, "fake");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { state(true); }
            @Override public void onPause() { state(false); }
            @Override public void onSkipToNext() { play(song + 1); }
            @Override public void onSkipToPrevious() { play(song + 2); }
            @Override public void onPlayFromUri(Uri u, Bundle x) { play(2); }
        }, new Handler(Looper.getMainLooper()));
        play(0);
        session.setActive(true);
        onNewIntent(getIntent());
    }

    @Override protected void onNewIntent(Intent i) { view.setText("Aberto com " + i.getData()); }

    private void play(int n) {
        song = n % 3;
        Bitmap art = Bitmap.createBitmap(300, 300, Bitmap.Config.ARGB_8888);
        new Canvas(art).drawColor(new int[] {0xff7a4cff, 0xffff7a4c, 0xff1fa87a}[song]);
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, SONGS[song]).putString(MediaMetadata.METADATA_KEY_ARTIST, "Artista de teste")
            .putLong(MediaMetadata.METADATA_KEY_DURATION, 214000).putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art).build());
        state(true);
    }

    private void state(boolean on) {
        session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_PLAY_FROM_URI)
            .setState(on ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, 61000, on ? 1 : 0).build());
    }
}
