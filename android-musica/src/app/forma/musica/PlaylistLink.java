package app.forma.musica;

import java.net.URI;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Finds a YouTube Music link in what was pasted or shared; null when there is none. */
final class PlaylistLink {
    private static final Pattern URL = Pattern.compile("https://\\S+");

    static String find(String text) {
        if (text == null) return null;
        Matcher m = URL.matcher(text);
        while (m.find()) {
            try {
                URI u = new URI(m.group());
                String host = u.getHost();
                if (host == null) continue;
                String path = u.getRawPath() == null ? "" : u.getRawPath();
                String query = u.getRawQuery() == null ? "" : "?" + u.getRawQuery();
                if (host.equals("music.youtube.com") || host.equals("www.youtube.com") || host.equals("youtube.com")) return "https://music.youtube.com" + path + query;
            } catch (Exception ignored) {
                // not a valid address: try the next one
            }
        }
        return null;
    }

    private PlaylistLink() {}
}
