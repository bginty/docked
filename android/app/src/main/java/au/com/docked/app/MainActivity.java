package au.com.docked.app;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DockedBillingPlugin.class);
        registerPlugin(DockedPullImagePlugin.class);
        // Keep the one-time link out of Capacitor's cached launch URL. It is
        // handled once inside the production WebView on cold and warm starts.
        String emailPage = emailDestination(getIntent());
        if (emailPage != null) setIntent(new Intent(Intent.ACTION_MAIN));
        super.onCreate(savedInstanceState);
        if (emailPage != null) showEmailPage(emailPage);
    }

    private String emailDestination(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())
            || !"docked.fantasy".equals(getPackageName())) return null;
        return EmailVerificationLink.destination(intent.getDataString());
    }

    private void showEmailPage(String page) {
        if (getBridge() == null || getBridge().getServerUrl() == null) return;
        Uri site = Uri.parse(getBridge().getServerUrl());
        if ("https".equals(site.getScheme()) && "docked.com.au".equals(site.getEncodedAuthority())) {
            getBridge().getWebView().loadUrl(page);
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        String emailPage = emailDestination(intent);
        if (emailPage == null) {
            super.onNewIntent(intent);
            return;
        }
        Intent cleared = new Intent(Intent.ACTION_MAIN);
        setIntent(cleared);
        super.onNewIntent(cleared);
        showEmailPage(emailPage);
    }
}
