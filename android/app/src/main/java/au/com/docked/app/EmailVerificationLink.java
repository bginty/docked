package au.com.docked.app;

import java.net.URI;
import java.net.URISyntaxException;

final class EmailVerificationLink {
    static final String PAGE = "https://docked.com.au/auth/verify";
    private EmailVerificationLink() {}

    static String destination(String value) {
        if (value == null || value.length() > 2048) return null;
        try {
            URI uri = new URI(value);
            if (!"https".equals(uri.getScheme()) || !"docked.com.au".equals(uri.getRawAuthority())
                || !"/auth/verify".equals(uri.getRawPath()) || uri.getRawFragment() != null) return null;
            String query = uri.getRawQuery();
            if (query == null || !query.matches("(?:type=signup&token_hash=[A-Za-z0-9_-]{20,256}|token_hash=[A-Za-z0-9_-]{20,256}&type=signup)")) {
                return PAGE;
            }
            return PAGE + "?" + query;
        } catch (URISyntaxException ignored) {
            return null;
        }
    }
}
