package app.forma;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsSession;
import com.google.androidbrowserhelper.trusted.QualityEnforcer;
import com.google.androidbrowserhelper.trusted.TwaLauncher;
import java.lang.reflect.Field;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Messages between the site and the app (the site's side is src/lib/android-bridge.ts). Chrome only opens the channel
 * to the site named here, which names this app back in its assetlinks.json, so no other page can use it.
 */
final class Bridge {
    private static final Object RETRY = new Object();
    private static Bridge one;
    private final Context context;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Music music;
    private TwaLauncher launcher;
    private boolean ready;

    static synchronized Bridge of(Context c) { return one == null ? one = new Bridge(c.getApplicationContext()) : one; }

    private Bridge(Context c) { context = c; music = new Music(c, this::send); }

    void follow(TwaLauncher l) { launcher = l; ready = false; }

    CustomTabsCallback callback() {
        return new QualityEnforcer() {
            @Override public void onNavigationEvent(int event, Bundle extras) {
                super.onNavigationEvent(event, extras);
                // Each page load drops the channel of the one before.
                if (event == NAVIGATION_FINISHED) ui.post(() -> open(0));
            }
            @Override public void onMessageChannelReady(Bundle extras) { ui.post(() -> { ready = true; Log.i("Forma", "canal com o site aberto"); hello(); }); }
            @Override public void onPostMessage(String message, Bundle extras) { ui.post(() -> receive(message)); }
        };
    }

    /** Chrome refuses the channel until someone asks it to warm up, which the library skips; it is then asked again, for up to 20 seconds. */
    private void open(int tries) {
        ui.removeCallbacksAndMessages(RETRY);
        CustomTabsSession s = session();
        Uri site = Uri.parse(BuildConfig.SITE);
        boolean asked = s != null && s.requestPostMessageChannel(site, site, new Bundle());
        Log.i("Forma", "canal com o site " + (asked ? "pedido" : s == null ? "sem sessão" : "recusado"));
        if (asked || launcher == null || tries >= 20) return;
        if (tries == 0 && launcher.getProviderPackage() != null) CustomTabsClient.connectAndInitialize(context, launcher.getProviderPackage());
        ui.postDelayed(() -> open(tries + 1), RETRY, 1000);
    }

    private void hello() {
        try { send(new JSONObject().put("type", "app").put("version", BuildConfig.VERSION_NAME)); } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    private void receive(String message) {
        try {
            JSONObject m = new JSONObject(message);
            if ("hello".equals(m.optString("type"))) hello();
            else if ("music".equals(m.optString("type"))) music.act(m.optString("do"));
        } catch (JSONException e) {
            Log.w("Forma", "mensagem do site não entendida");
        }
    }

    private void send(JSONObject m) {
        CustomTabsSession s = session();
        if (ready && s != null) s.postMessage(m.toString(), null);
    }

    /** The library (2.5.0, fixed in build.gradle) opens the session but doesn't hand it over. */
    private CustomTabsSession session() {
        if (launcher == null) return null;
        try {
            Field f = TwaLauncher.class.getDeclaredField("mSession");
            f.setAccessible(true);
            return (CustomTabsSession) f.get(launcher);
        } catch (ReflectiveOperationException e) {
            Log.w("Forma", "sem canal com o site", e);
            return null;
        }
    }
}
