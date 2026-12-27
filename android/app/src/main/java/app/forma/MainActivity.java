package app.forma;

import android.os.Bundle;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Opens the site full screen, and brings the band's data up to date on the way. */
public class MainActivity extends LauncherActivity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        SyncJob.schedule(this);
        SyncJob.now(this);
    }
}
