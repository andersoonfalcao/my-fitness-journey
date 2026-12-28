package app.forma;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.security.SecureRandom;

/** What the app keeps on the phone: the key that lets it send health data to one account, and the last send. */
final class Store {
    private static final String KEY = "key", LAST_AT = "lastAt", LAST_TEXT = "lastText", LINKED = "linked", VERSION = "version";
    private final SharedPreferences p;

    Store(Context c) { p = c.getSharedPreferences("forma", Context.MODE_PRIVATE); }

    /** Made here and registered by the site under the signed-in account; no other app or page ever hands one in. */
    String newKey() {
        byte[] b = new byte[24];
        new SecureRandom().nextBytes(b);
        String key = Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        p.edit().putString(KEY, key).putBoolean(LINKED, false).apply();
        return key;
    }

    String key() { return p.getString(KEY, null); }
    /** The server has accepted the key at least once and has not refused it since. */
    boolean linked() { return p.getBoolean(LINKED, false); }
    long lastAt() { return p.getLong(LAST_AT, 0); }
    String lastText() { return p.getString(LAST_TEXT, ""); }

    /** Which version of the app made the last send: a new one may read days already sent in a better way. */
    int lastVersion() { return p.getInt(VERSION, 0); }

    void sent(String text) { p.edit().putBoolean(LINKED, true).putLong(LAST_AT, System.currentTimeMillis()).putString(LAST_TEXT, text).putInt(VERSION, BuildConfig.VERSION_CODE).apply(); }
    void refused() { p.edit().putBoolean(LINKED, false).apply(); }
}
