package au.com.docked.app;

import static org.junit.Assert.*;
import org.junit.Test;

public class EmailVerificationLinkTest {
    private static final String PAGE = "https://docked.com.au/auth/verify";
    private static final String QUERY = "type=signup&token_hash=aaaaaaaaaaaaaaaaaaaa";

    @Test public void acceptsOnlyTheCanonicalSignupLink() {
        assertEquals(PAGE + "?" + QUERY, EmailVerificationLink.destination(PAGE + "?" + QUERY));
        assertNull(EmailVerificationLink.destination("https://example.org/auth/verify?" + QUERY));
        assertNull(EmailVerificationLink.destination("docked://auth/verify?" + QUERY));
        assertNull(EmailVerificationLink.destination(PAGE + "?" + QUERY + "#fragment"));
        assertNull(EmailVerificationLink.destination("https://docked.com.au:8443/auth/verify?" + QUERY));
        assertEquals(PAGE, EmailVerificationLink.destination(PAGE + "?" + QUERY + "&type=recovery"));
        assertEquals(PAGE, EmailVerificationLink.destination(PAGE + "?token_hash=short&type=signup"));
    }
}
