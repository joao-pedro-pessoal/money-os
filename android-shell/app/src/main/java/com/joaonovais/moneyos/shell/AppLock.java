package com.joaonovais.moneyos.shell;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.view.WindowManager;
import android.widget.Toast;

/** Device-local lock. Only Android authentication can reveal the content or change this preference. */
final class AppLock {
    static final int CONFIRM_CREDENTIAL = 3;
    private static final String ENABLED = "app-lock-enabled";

    private enum Request { UNLOCK, ENABLE, DISABLE }

    private final Activity activity;
    private final SharedPreferences preferences;
    private final Runnable render;
    private boolean enabled;
    private boolean locked;
    private boolean resumed;
    private boolean autoPrompt = true;
    private Request request;
    private AlertDialog settings;
    private int challenge;
    private boolean waitingForCredential;
    private CancellationSignal biometricCancellation;

    AppLock(Activity activity, SharedPreferences preferences, Runnable render) {
        this.activity = activity;
        this.preferences = preferences;
        this.render = render;
        enabled = preferences.getBoolean(ENABLED, false);
        locked = enabled;
        protectWindow();
    }

    boolean hidesContent() {
        return enabled && (locked || !resumed);
    }

    void resume() {
        resumed = true;
        render.run();
        if (autoPrompt && hidesContent() && request == null) {
            activity.getWindow().getDecorView().post(() -> {
                if (autoPrompt && resumed && hidesContent()) unlock();
            });
        }
    }

    void pause() {
        resumed = false;
        if (settings != null) settings.dismiss();
        autoPrompt = request == null;
        if (enabled) locked = true;
        render.run();
    }

    void stop() {
        // A system PIN entry owns a separate activity. Its result is delivered
        // before onResume. A biometric dialog left behind must never unlock later.
        if (biometricCancellation != null && !waitingForCredential) cancelBiometric();
    }

    void destroy() {
        challenge++;
        if (biometricCancellation != null) biometricCancellation.cancel();
    }

    void unlock() {
        if (!resumed || !hidesContent()) return;
        autoPrompt = false;
        authenticate(Request.UNLOCK);
    }

    void showSettings() {
        if (!resumed || hidesContent() || request != null) return;
        Request change = enabled ? Request.DISABLE : Request.ENABLE;
        String label = text(enabled ? "Turn off app lock" : "Turn on app lock");
        if (settings != null && settings.isShowing()) return;
        settings = new AlertDialog.Builder(activity)
                .setTitle(text("App lock"))

                .setPositiveButton(label, (dialog, button) -> authenticate(change))
                .setNegativeButton(android.R.string.cancel, null)
                .show();
    }

    private void authenticate(Request next) {
        if (!resumed || request != null || activity.isFinishing()) return;
        KeyguardManager keyguard = activity.getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isDeviceSecure()) {
            if (enabled) {
                // The phone's screen lock was removed after this lock was turned on.
                // Nothing can be checked any more, and removing it already took the
                // phone's own PIN, so the lock steps aside instead of shutting the
                // owner out of the app for good.
                enabled = false;
                locked = false;
                preferences.edit().putBoolean(ENABLED, false).apply();
                protectWindow();
                render.run();
                toast("App lock is off because this phone no longer has a screen lock.");
            } else {
                toast("Set up a screen lock in Android settings first.");
            }
            return;
        }
        request = next;
        int token = ++challenge;
        if (canUseBiometrics()) showBiometric(token);
        else showDeviceCredential(keyguard);
    }

    @SuppressWarnings("deprecation")
    private boolean canUseBiometrics() {
        BiometricManager manager = activity.getSystemService(BiometricManager.class);
        if (manager == null) return false;
        return (Build.VERSION.SDK_INT >= 30
                ? manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                : manager.canAuthenticate()) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private void showBiometric(int token) {
        try {
            BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity)
                    .setTitle(promptTitle())
                    .setNegativeButton(text("Use screen lock"), activity.getMainExecutor(), (dialog, choice) -> {
                        if (token != challenge || request == null) return;
                        showDeviceCredential(activity.getSystemService(KeyguardManager.class));
                    });
            if (Build.VERSION.SDK_INT >= 30) {
                builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
            }
            biometricCancellation = new CancellationSignal();
            builder.build().authenticate(biometricCancellation, activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    if (token == challenge) finish(true);
                }

                @Override public void onAuthenticationError(int code, CharSequence message) {
                    if (token != challenge) return;
                    if (code != BiometricPrompt.BIOMETRIC_ERROR_CANCELED
                            && code != BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED) {
                        showDeviceCredential(activity.getSystemService(KeyguardManager.class));
                    } else {
                        finish(false);
                    }
                }
            });
        } catch (RuntimeException unavailable) {
            showDeviceCredential(activity.getSystemService(KeyguardManager.class));
        }
    }

    @SuppressWarnings("deprecation") // Credential fallback for Android 10 and unavailable biometrics.
    private void showDeviceCredential(KeyguardManager keyguard) {
        if (!resumed) {
            finish(false);
            return;
        }
        challenge++;
        biometricCancellation = null;
        try {
            Intent intent = keyguard == null ? null : keyguard.createConfirmDeviceCredentialIntent(promptTitle(), null);
            if (intent == null) {
                finish(false);
                toast("Set up a screen lock in Android settings first.");
                return;
            }
            waitingForCredential = true;
            activity.startActivityForResult(intent, CONFIRM_CREDENTIAL);
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            finish(false);
            toast("Try again");
        }
    }

    void credentialResult(int result) {
        if (waitingForCredential && request != null) finish(result == Activity.RESULT_OK);
    }

    private void finish(boolean authenticated) {
        Request completed = request;
        request = null;
        waitingForCredential = false;
        biometricCancellation = null;
        challenge++;
        if (authenticated && completed != null) {
            if (completed != Request.UNLOCK) {
                enabled = completed == Request.ENABLE;
                preferences.edit().putBoolean(ENABLED, enabled).apply();
                protectWindow();
            }
            locked = false;
        }
        render.run();
    }

    private void cancelBiometric() {
        CancellationSignal signal = biometricCancellation;
        if (signal == null) return;
        finish(false);
        signal.cancel();
    }

    private void protectWindow() {
        // The flag also prevents an old foreground frame entering Recents on
        // Android 10–12. Apply it before attaching the WebView on a cold start.
        if (enabled) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 33) activity.setRecentsScreenshotEnabled(!enabled);
    }

    private String promptTitle() {
        if (request == Request.ENABLE) return text("Turn on app lock");
        if (request == Request.DISABLE) return text("Turn off app lock");
        return text("Unlock Money OS");
    }

    private String text(String source) {
        return LocalText.text(activity, source);
    }

    private void toast(String source) {
        Toast.makeText(activity, text(source), Toast.LENGTH_LONG).show();
    }
}
