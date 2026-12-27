package app.forma.musica;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.InputStream;
import java.util.List;

/** Test screen: shows and controls what YouTube Music is playing, the way the workout's player bar would. */
public class MainActivity extends Activity {
    static final String YTM = "com.google.android.apps.youtube.music";
    private static final String LINK = "playlist";

    private final Handler ui = new Handler(Looper.getMainLooper());
    private MediaSessionManager sessions;
    private ComponentName access;
    private SharedPreferences prefs;
    private MediaController player;
    private boolean listening;

    private int bg, surface, surface2, text, muted, accent, onAccent;
    private LinearLayout accessCard, playerCard, controls;
    private ImageView cover;
    private TextView title, artist, elapsed, total, report, playResult;
    private ProgressBar progress;
    private ImageButton playButton;
    private EditText link;
    private Object shownTrack;

    private final MediaSessionManager.OnActiveSessionsChangedListener onSessions = this::pick;
    private final MediaController.Callback onPlayer = new MediaController.Callback() {
        @Override public void onMetadataChanged(MediaMetadata m) { render(); }
        @Override public void onPlaybackStateChanged(PlaybackState s) { render(); }
        @Override public void onSessionDestroyed() { reload(); }
    };
    private final Runnable tick = new Runnable() {
        @Override public void run() { renderProgress(); ui.postDelayed(this, 1000); }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        sessions = (MediaSessionManager) getSystemService(Context.MEDIA_SESSION_SERVICE);
        access = new ComponentName(this, MusicAccess.class);
        prefs = getSharedPreferences("forma", MODE_PRIVATE);
        build();
        if (state == null) receive(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receive(intent);
    }

    /** A playlist shared from YouTube Music. */
    private void receive(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String found = PlaylistLink.find(intent.getStringExtra(Intent.EXTRA_TEXT));
        if (found == null) { toast("Isso não é um link do YouTube Music"); return; }
        link.setText(found);
        prefs.edit().putString(LINK, found).apply();
        toast("Playlist salva");
    }

    @Override protected void onStart() {
        super.onStart();
        reload();
        ui.post(tick);
    }

    @Override protected void onStop() {
        super.onStop();
        ui.removeCallbacksAndMessages(null);
        if (listening) sessions.removeOnActiveSessionsChangedListener(onSessions);
        listening = false;
        follow(null);
    }

    private boolean hasAccess() {
        String on = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        if (on == null) return false;
        for (String name : on.split(":")) if (access.equals(ComponentName.unflattenFromString(name))) return true;
        return false;
    }

    private void reload() {
        if (!hasAccess()) { follow(null); return; }
        try {
            if (!listening) { sessions.addOnActiveSessionsChangedListener(onSessions, access, ui); listening = true; }
            pick(sessions.getActiveSessions(access));
        } catch (SecurityException e) {
            follow(null); // the permission was just given and Android has not applied it yet
        }
    }

    private void pick(List<MediaController> list) {
        MediaController found = null;
        if (list != null) for (MediaController c : list) if (YTM.equals(c.getPackageName())) { found = c; break; }
        follow(found);
    }

    private void follow(MediaController next) {
        if (player != null) player.unregisterCallback(onPlayer);
        player = next;
        if (player != null) player.registerCallback(onPlayer, ui);
        render();
    }

    // ---- what is on screen

    private void render() {
        boolean allowed = hasAccess();
        accessCard.setVisibility(allowed ? View.GONE : View.VISIBLE);
        playerCard.setVisibility(allowed ? View.VISIBLE : View.GONE);
        MediaMetadata m = player == null ? null : player.getMetadata();
        String name = m == null ? null : first(m, MediaMetadata.METADATA_KEY_TITLE, MediaMetadata.METADATA_KEY_DISPLAY_TITLE);
        controls.setVisibility(player == null ? View.GONE : View.VISIBLE);
        title.setText(name != null ? name : player == null ? "YouTube Music" : "Nada tocando");
        String by = m == null ? null : first(m, MediaMetadata.METADATA_KEY_ARTIST, MediaMetadata.METADATA_KEY_ALBUM_ARTIST, MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE);
        artist.setText(by != null ? by : player == null ? "Toque aqui, comece uma música e volte" : "YouTube Music");
        boolean playing = isPlaying();
        playButton.setImageResource(playing ? R.drawable.ic_pause : R.drawable.ic_play);
        playButton.setContentDescription(playing ? "Pausar" : "Tocar");
        Bitmap art = m == null ? null : art(m);
        if (art != null) { cover.setImageBitmap(art); cover.setImageTintList(null); cover.setPadding(0, 0, 0, 0); cover.setScaleType(ImageView.ScaleType.CENTER_CROP); }
        else { cover.setImageResource(R.drawable.ic_note); cover.setImageTintList(ColorStateList.valueOf(muted)); int p = dp(18); cover.setPadding(p, p, p, p); }
        renderProgress();
        report.setText(reportText(allowed, m, art));
    }

    private void renderProgress() {
        MediaMetadata m = player == null ? null : player.getMetadata();
        PlaybackState s = player == null ? null : player.getPlaybackState();
        long duration = m == null ? 0 : m.getLong(MediaMetadata.METADATA_KEY_DURATION);
        long at = s == null ? 0 : Math.max(0, s.getPosition());
        if (s != null && s.getState() == PlaybackState.STATE_PLAYING && s.getLastPositionUpdateTime() > 0)
            at += (long) ((SystemClock.elapsedRealtime() - s.getLastPositionUpdateTime()) * s.getPlaybackSpeed());
        if (duration > 0) at = Math.min(at, duration);
        progress.setProgress(duration > 0 ? (int) (at * 1000 / duration) : 0);
        elapsed.setText(clock(at));
        total.setText(duration > 0 ? clock(duration) : "");
    }

    private boolean isPlaying() {
        PlaybackState s = player == null ? null : player.getPlaybackState();
        return s != null && (s.getState() == PlaybackState.STATE_PLAYING || s.getState() == PlaybackState.STATE_BUFFERING);
    }

    private static String first(MediaMetadata m, String... keys) {
        for (String k : keys) { CharSequence v = m.getText(k); if (!TextUtils.isEmpty(v)) return v.toString(); }
        return null;
    }

    private Bitmap art(MediaMetadata m) {
        for (String k : new String[] {MediaMetadata.METADATA_KEY_ALBUM_ART, MediaMetadata.METADATA_KEY_ART, MediaMetadata.METADATA_KEY_DISPLAY_ICON}) {
            Bitmap b = m.getBitmap(k);
            if (b != null) return b;
        }
        for (String k : new String[] {MediaMetadata.METADATA_KEY_ALBUM_ART_URI, MediaMetadata.METADATA_KEY_ART_URI, MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI}) {
            String uri = m.getString(k);
            if (uri == null || !uri.startsWith("content:")) continue;
            try (InputStream in = getContentResolver().openInputStream(Uri.parse(uri))) {
                Bitmap b = BitmapFactory.decodeStream(in);
                if (b != null) return b;
            } catch (Exception ignored) {
                // the cover is not shared with other apps
            }
        }
        return null;
    }

    /** What the test needs to answer; nothing here leaves the phone unless it is copied. */
    private String reportText(boolean allowed, MediaMetadata m, Bitmap art) {
        PlaybackState s = player == null ? null : player.getPlaybackState();
        long a = s == null ? 0 : s.getActions();
        return "Acesso às notificações: " + yes(allowed)
            + "\nYouTube Music encontrado: " + yes(player != null)
            + "\nNome da música: " + yes(m != null && first(m, MediaMetadata.METADATA_KEY_TITLE, MediaMetadata.METADATA_KEY_DISPLAY_TITLE) != null)
            + "\nCapa: " + yes(art != null)
            + "\nDuração: " + yes(m != null && m.getLong(MediaMetadata.METADATA_KEY_DURATION) > 0)
            + "\nAceita tocar e pausar: " + yes((a & (PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE)) != 0)
            + "\nAceita próxima: " + yes((a & PlaybackState.ACTION_SKIP_TO_NEXT) != 0)
            + "\nAceita anterior: " + yes((a & PlaybackState.ACTION_SKIP_TO_PREVIOUS) != 0)
            + "\nDiz aceitar playlist por link: " + yes((a & PlaybackState.ACTION_PLAY_FROM_URI) != 0)
            + "\nAndroid " + Build.VERSION.RELEASE + ", " + Build.MODEL;
    }

    private static String yes(boolean b) { return b ? "sim" : "não"; }

    static String clock(long ms) { long s = ms / 1000; return s / 60 + ":" + (s % 60 < 10 ? "0" : "") + s % 60; }

    // ---- actions

    private void control(int which) {
        if (player == null) return;
        MediaController.TransportControls c = player.getTransportControls();
        if (which < 0) c.skipToPrevious(); else if (which > 0) c.skipToNext(); else if (isPlaying()) c.pause(); else c.play();
    }

    private String savedLink() {
        String found = PlaylistLink.find(link.getText().toString().trim());
        if (found == null) { toast("Cole o link de uma playlist do YouTube Music"); return null; }
        prefs.edit().putString(LINK, found).apply();
        return found;
    }

    private void openPlaylist() {
        String url = savedLink();
        if (url != null) start(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(YTM), "Não consegui abrir o YouTube Music");
    }

    /** Experiment: asks the player to switch to the playlist without leaving this screen, then says whether the song changed. */
    private void playHere() {
        String url = savedLink();
        if (url == null) return;
        if (player == null) { playResult.setText("Primeiro comece uma música no YouTube Music e volte."); playResult.setVisibility(View.VISIBLE); return; }
        shownTrack = trackId();
        playResult.setVisibility(View.VISIBLE);
        playResult.setText("Pedindo ao YouTube Music…");
        player.getTransportControls().playFromUri(Uri.parse(url), null);
        ui.postDelayed(() -> playResult.setText(!String.valueOf(shownTrack).equals(trackId())
            ? "A música mudou sem sair daqui." : "A música não mudou. Por este caminho o YouTube Music não aceitou o link."), 6000);
    }

    private String trackId() {
        MediaMetadata m = player == null ? null : player.getMetadata();
        return m == null ? "" : first(m, MediaMetadata.METADATA_KEY_TITLE) + "|" + first(m, MediaMetadata.METADATA_KEY_ARTIST);
    }

    private void openMusic() {
        Intent i = getPackageManager().getLaunchIntentForPackage(YTM);
        if (i == null) toast("O YouTube Music não está instalado"); else start(i, "Não consegui abrir o YouTube Music");
    }

    private void openAccess() {
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, access.flattenToString()));
                return;
            } catch (Exception ignored) {
                // some phones do not have the per-app screen: open the list
            }
        }
        start(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS), "Abra Configurações e procure por acesso às notificações");
    }

    private void openAppInfo() {
        start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)), "Abra Configurações → Apps → Forma Música");
    }

    private void start(Intent i, String failed) {
        try { startActivity(i); } catch (Exception e) { toast(failed); }
    }

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

    // ---- layout (Forma's "grafite e lima" colours, light and dark)

    private void build() {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        bg = Color.parseColor(dark ? "#0c0e10" : "#f5f6f7");
        surface = Color.parseColor(dark ? "#171a1d" : "#ffffff");
        surface2 = Color.parseColor(dark ? "#212529" : "#edeff1");
        text = Color.parseColor(dark ? "#f4f5f6" : "#161616");
        muted = Color.parseColor(dark ? "#a5adb5" : "#5a626a");
        accent = Color.parseColor(dark ? "#d8ff3e" : "#161616");
        onAccent = Color.parseColor(dark ? "#0c0c0c" : "#d8ff3e");

        LinearLayout page = column();
        page.addView(label("Forma Música", 28, text, true));
        page.addView(gap(label("Teste do player do YouTube Music", 15, muted, false), 2));

        accessCard = card(page);
        accessCard.addView(label("Libere o acesso à música", 18, text, true));
        accessCard.addView(gap(label("O Android só mostra a música de outro app para quem tem acesso às notificações. Este app não lê suas notificações e não tem acesso à internet.", 15, muted, false), 6));
        accessCard.addView(gap(button("1. Liberar acesso às notificações", true, v -> openAccess()), 14));
        accessCard.addView(gap(label("Se aparecer “Configuração restrita”, toque no botão abaixo, abra o menu ⋮ e escolha “Permitir configurações restritas”. Depois repita o passo 1.", 14, muted, false), 14));
        accessCard.addView(gap(button("Abrir as informações do app", false, v -> openAppInfo()), 10));

        playerCard = card(page);
        LinearLayout song = row();
        song.setOnClickListener(v -> openMusic());
        cover = new ImageView(this);
        cover.setBackground(shape(surface2, 12));
        cover.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, Outline o) { o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), dp(12)); }
        });
        cover.setClipToOutline(true);
        song.addView(cover, new LinearLayout.LayoutParams(dp(68), dp(68)));
        LinearLayout names = column();
        names.setPadding(dp(14), 0, 0, 0);
        title = oneLine(label("", 18, text, true));
        artist = oneLine(label("", 15, muted, false));
        names.addView(title);
        names.addView(gap(artist, 2));
        song.addView(names, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        playerCard.addView(song);

        controls = column();
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(1000);
        progress.setProgressTintList(ColorStateList.valueOf(accent));
        progress.setProgressBackgroundTintList(ColorStateList.valueOf(muted));
        controls.addView(gap(progress, 12));
        LinearLayout times = row();
        elapsed = label("0:00", 13, muted, false);
        total = label("", 13, muted, false);
        total.setGravity(Gravity.END);
        times.addView(elapsed, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        times.addView(total, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        controls.addView(times);
        LinearLayout buttons = row();
        buttons.setGravity(Gravity.CENTER);
        buttons.addView(round(R.drawable.ic_prev, "Música anterior", false, v -> control(-1)));
        playButton = round(R.drawable.ic_play, "Tocar", true, v -> control(0));
        buttons.addView(playButton);
        buttons.addView(round(R.drawable.ic_next, "Próxima música", false, v -> control(1)));
        controls.addView(gap(buttons, 6));
        playerCard.addView(controls);

        LinearLayout list = card(page);
        list.addView(label("Playlist do treino", 18, text, true));
        list.addView(gap(label("No YouTube Music, abra a playlist, toque em Compartilhar e escolha Forma Música. Ou cole o link aqui.", 15, muted, false), 6));
        link = new EditText(this);
        link.setSingleLine(true);
        link.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        link.setTextSize(15);
        link.setTextColor(text);
        link.setHint("https://music.youtube.com/playlist?list=…");
        link.setHintTextColor(muted);
        link.setBackground(shape(surface2, 12));
        link.setPadding(dp(14), dp(14), dp(14), dp(14));
        link.setText(prefs.getString(LINK, ""));
        list.addView(gap(link, 12));
        list.addView(gap(button("Abrir no YouTube Music", true, v -> openPlaylist()), 12));
        list.addView(gap(button("Tentar tocar sem sair daqui", false, v -> playHere()), 10));
        playResult = label("", 15, text, false);
        playResult.setVisibility(View.GONE);
        list.addView(gap(playResult, 10));

        LinearLayout result = card(page);
        result.addView(label("Resultado do teste", 18, text, true));
        report = label("", 15, muted, false);
        report.setLineSpacing(dp(4), 1);
        result.addView(gap(report, 8));
        result.addView(gap(button("Copiar resultado", false, v -> {
            String extra = playResult.getVisibility() == View.VISIBLE ? "\nTocar sem sair: " + playResult.getText() : "";
            ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Teste", report.getText() + extra));
            toast("Copiado");
        }), 12));

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(bg);
        scroll.setClipToPadding(false);
        scroll.addView(page);
        int side = dp(16);
        scroll.setPadding(side, dp(20), side, dp(24));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            scroll.setOnApplyWindowInsetsListener((v, in) -> {
                android.graphics.Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(side + b.left, dp(20) + b.top, side + b.right, dp(24) + b.bottom);
                return in;
            });
        }
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(bg);
        setContentView(scroll);
        if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
        }
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private GradientDrawable shape(int color, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(radius));
        return d;
    }

    private RippleDrawable pressable(int color, int radius) {
        return new RippleDrawable(ColorStateList.valueOf(0x33888888), shape(color, radius), null);
    }

    private LinearLayout column() { LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); return l; }

    private LinearLayout row() { LinearLayout l = new LinearLayout(this); l.setGravity(Gravity.CENTER_VERTICAL); return l; }

    private LinearLayout card(LinearLayout page) {
        LinearLayout c = column();
        c.setBackground(shape(surface, 16));
        c.setPadding(dp(16), dp(16), dp(16), dp(16));
        page.addView(gap(c, 16));
        return c;
    }

    private <T extends View> T gap(T v, int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(top);
        v.setLayoutParams(p);
        return v;
    }

    private TextView label(String s, int size, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        return t;
    }

    private TextView oneLine(TextView t) { t.setSingleLine(true); t.setEllipsize(TextUtils.TruncateAt.END); return t; }

    private TextView button(String s, boolean filled, View.OnClickListener on) {
        TextView b = label(s, 16, filled ? onAccent : text, true);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(50));
        b.setPadding(dp(14), dp(10), dp(14), dp(10));
        b.setBackground(pressable(filled ? accent : surface2, 14));
        b.setOnClickListener(on);
        b.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View v, android.view.accessibility.AccessibilityNodeInfo i) {
                super.onInitializeAccessibilityNodeInfo(v, i);
                i.setClassName("android.widget.Button");
            }
        });
        return b;
    }

    private ImageButton round(int icon, String name, boolean filled, View.OnClickListener on) {
        ImageButton b = new ImageButton(this);
        int size = dp(filled ? 60 : 52);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(size, size);
        p.leftMargin = p.rightMargin = dp(10);
        b.setLayoutParams(p);
        b.setImageResource(icon);
        b.setImageTintList(ColorStateList.valueOf(filled ? onAccent : text));
        b.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int pad = dp(14);
        b.setPadding(pad, pad, pad, pad);
        b.setBackground(pressable(filled ? accent : Color.TRANSPARENT, 30));
        b.setContentDescription(name);
        b.setOnClickListener(on);
        return b;
    }
}
