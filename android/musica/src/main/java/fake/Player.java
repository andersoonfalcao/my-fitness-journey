package fake;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Bundle;
import android.util.Log;

/** A player with three songs; "aceita" says whether it lets other apps connect to it, which YouTube Music may refuse. */
public class Player extends Activity {
    static MediaSession session;
    static boolean accepts;
    private static AudioTrack sound;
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

    /** Android hands the media keys to the app whose sound is playing, so this one plays silence. */
    private static void sound(boolean on) {
        if (sound == null) {
            int rate = 44100;
            sound = new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(rate * 2).build();
            sound.write(new byte[rate * 2], 0, rate * 2);
            sound.setLoopPoints(0, rate, -1);
        }
        if (on) sound.play(); else sound.pause();
    }

    private void state(boolean on) {
        sound(on);
        session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .setState(on ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, 61000, on ? 1 : 0).build());
        Log.i("MusicaFalsa", "música " + song + (on ? " tocando" : " pausada"));
    }
}
