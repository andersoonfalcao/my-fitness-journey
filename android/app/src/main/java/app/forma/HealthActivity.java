package app.forma;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

/**
 * The band without HC Webhook, in three steps: let the app read Health Connect, let it read in the background, and
 * confirm in the site which account gets the data. After that this screen only shows the last send.
 */
public class HealthActivity extends Activity {
    private static final int READ = 1, BACKGROUND = 2;
    private HealthReader reader;
    private Store store;
    private TextView title, text, log;
    private Button main, second;
    private boolean busy, asked;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        reader = new HealthReader(this);
        store = new Store(this);
        build();
    }

    @Override protected void onResume() {
        super.onResume();
        // Back from confirming in the site: the first send tells whether it worked.
        if (store.key() != null && !store.linked() && !busy) sync(); else render();
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        asked = true;
        if (code == READ && reader.mayAny() && !mayBackground()) requestPermissions(new String[] {HealthReader.BACKGROUND}, BACKGROUND);
        else render();
    }

    private boolean mayBackground() { return checkSelfPermission(HealthReader.BACKGROUND) == PackageManager.PERMISSION_GRANTED; }

    private List<String> missing() {
        List<String> out = new ArrayList<>();
        for (String t : HealthReader.PERMISSIONS) if (!reader.may(t)) out.add(HealthReader.permission(t));
        return out;
    }

    private void render() {
        second.setVisibility(View.GONE);
        main.setEnabled(!busy);
        log.setText(store.lastText());
        log.setVisibility(store.lastText().isEmpty() ? View.GONE : View.VISIBLE);
        if (busy) { title.setText("Lendo o Saúde Connect…"); text.setText("A primeira vez traz o último mês e pode demorar um pouco."); return; }
        if (!reader.mayAny()) {
            title.setText("Ligar a Mi Band");
            text.setText("O forma lê direto do Saúde Connect os passos, o sono, os batimentos, as calorias e os treinos que o Mi Fitness grava. Ele só lê, e envia apenas para a sua conta.");
            action(main, "Permitir a leitura", this::askRead);
            if (asked) { second.setVisibility(View.VISIBLE); action(second, "Abrir as permissões", this::openSettings); }
        } else if (!store.linked()) {
            title.setText("Confirmar a sua conta");
            text.setText("Falta dizer em qual conta os dados entram. O forma vai abrir: toque em Confirmar e volte para cá. A partir daí o HC Webhook para de enviar e você pode desinstalar.");
            action(main, "Abrir o forma e confirmar", this::link);
        } else {
            int off = missing().size();
            title.setText("Mi Band ligada");
            text.setText("Último envio " + ago(store.lastAt()) + "."
                + (mayBackground() ? " O forma envia sozinho durante o dia." : " Sem a leitura em segundo plano, só envia quando você abre o forma.")
                + (off > 0 ? " " + (off == 1 ? "1 tipo de dado está" : off + " tipos de dados estão") + " sem permissão." : ""));
            action(main, "Enviar agora", this::sync);
            if (off > 0 || !mayBackground()) { second.setVisibility(View.VISIBLE); action(second, "Rever permissões", asked ? this::openSettings : this::askRead); }
        }
    }

    private void askRead() {
        List<String> off = missing();
        if (off.isEmpty()) requestPermissions(new String[] {HealthReader.BACKGROUND}, BACKGROUND);
        else requestPermissions(off.toArray(new String[0]), READ);
    }

    private void openSettings() {
        startActivity(new Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS").putExtra(Intent.EXTRA_PACKAGE_NAME, getPackageName()));
    }

    /** The key goes in the part of the address after #, which stays on the phone. */
    private void link() {
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://apptreino.web.app/configuracoes?app=android#ligar=" + store.newKey()), this, MainActivity.class));
    }

    private void sync() {
        busy = true;
        render();
        new Thread(() -> {
            HealthSync.Result r = HealthSync.run(getApplicationContext());
            runOnUiThread(() -> {
                busy = false;
                SyncJob.schedule(this);
                render();
                if (r.outcome == HealthSync.Outcome.FAILED) { log.setText(r.text); log.setVisibility(View.VISIBLE); }
            });
        }).start();
    }

    // ---- the look, in the site's colours

    private void build() {
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(20), dp(24), dp(20), dp(24));
        title = label(28, R.color.ink, true);
        text = label(16, R.color.muted, false);
        main = button(R.color.action, R.color.on_action);
        second = button(R.color.card, R.color.ink);
        log = label(14, R.color.ink, false);
        log.setPadding(dp(16), dp(14), dp(16), dp(14));
        log.setBackground(round(R.color.card));
        for (View v : new View[] {title, text, main, second, log}) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, v instanceof Button ? dp(54) : -2);
            lp.bottomMargin = dp(14);
            page.addView(v, lp);
        }
        ScrollView scroll = new ScrollView(this);
        scroll.addView(page);
        scroll.setOnApplyWindowInsetsListener((v, i) -> {
            var bars = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return i;
        });
        setContentView(scroll);
    }

    private TextView label(int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setTextSize(sp);
        t.setTextColor(getColor(color));
        t.setLineSpacing(0, 1.15f);
        if (bold) t.setTypeface(Typeface.create(Typeface.SANS_SERIF, 800, false));
        return t;
    }

    private Button button(int fill, int ink) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setGravity(Gravity.CENTER);
        b.setTypeface(Typeface.create(Typeface.SANS_SERIF, 700, false));
        b.setTextColor(getColor(ink));
        b.setBackground(round(fill));
        b.setStateListAnimator(null);
        return b;
    }

    private GradientDrawable round(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(getColor(color));
        g.setCornerRadius(dp(16));
        return g;
    }

    private void action(Button b, String label, Runnable r) { b.setText(label); b.setOnClickListener(v -> r.run()); }

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private static String ago(long at) {
        long now = System.currentTimeMillis();
        return now - at < DateUtils.MINUTE_IN_MILLIS ? "agora mesmo" : DateUtils.getRelativeTimeSpanString(at, now, DateUtils.MINUTE_IN_MILLIS).toString().toLowerCase();
    }
}
