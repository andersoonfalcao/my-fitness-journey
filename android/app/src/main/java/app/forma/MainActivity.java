package app.forma;

import android.os.Bundle;
import androidx.browser.customtabs.CustomTabsCallback;
import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.TwaLauncher;

/** Opens the site full screen, and brings the band's data up to date on the way. */
public class MainActivity extends LauncherActivity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        SyncJob.schedule(this);
        SyncJob.now(this);
    }

    @Override protected TwaLauncher createTwaLauncher() {
        TwaLauncher launcher = super.createTwaLauncher();
        Bridge.of(this).follow(launcher);
        return launcher;
    }

    @Override protected CustomTabsCallback getCustomTabsCallback() { return Bridge.of(this).callback(); }
}
