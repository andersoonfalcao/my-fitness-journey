package fake;

import android.media.browse.MediaBrowser;
import android.os.Bundle;
import android.service.media.MediaBrowserService;
import java.util.List;

public class Browse extends MediaBrowserService {
    @Override public BrowserRoot onGetRoot(String who, int uid, Bundle hints) {
        if (!Player.accepts) return null;
        if (getSessionToken() == null) setSessionToken(Player.session.getSessionToken());
        return new BrowserRoot("vazio", null);
    }

    @Override public void onLoadChildren(String id, Result<List<MediaBrowser.MediaItem>> result) { result.sendResult(List.of()); }
}
