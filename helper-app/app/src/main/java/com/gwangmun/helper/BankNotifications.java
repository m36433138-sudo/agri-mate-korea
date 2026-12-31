package com.gwangmun.helper;

import android.app.Notification;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** 채팅+(RCS)·긴 문자(MMS)는 일반 문자로 안 들어와서 메시지 앱의 알림에서 읽는다. 다른 앱의 알림은 보지 않는다 */
public class BankNotifications extends NotificationListenerService {
    private static final List<String> APPS = Arrays.asList("com.samsung.android.messaging", "com.google.android.apps.messaging");

    @Override public void onNotificationPosted(StatusBarNotification n) {
        if (n == null || !APPS.contains(n.getPackageName())) return;
        boolean any = false;
        for (String t : texts(n.getNotification())) any |= Bank.caught(this, t);
        if (any) new Thread(() -> Bank.flush(this)).start();
    }

    /** 농협에서 온 것만, 온전한 글로 */
    static List<String> texts(Notification n) {
        List<String> out = new ArrayList<>();
        if (n == null || n.extras == null || !Rules.isBankTitle(str(n.extras, Notification.EXTRA_TITLE))) return out;
        Parcelable[] ms = n.extras.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (ms != null) for (Parcelable m : ms) if (m instanceof Bundle) { String t = str((Bundle) m, "text"); if (!t.isEmpty()) out.add(t); }
        if (!out.isEmpty()) return out;
        String big = str(n.extras, Notification.EXTRA_BIG_TEXT), small = str(n.extras, Notification.EXTRA_TEXT);
        if (!(big.isEmpty() ? small : big).isEmpty()) out.add(big.isEmpty() ? small : big);
        return out;
    }

    private static String str(Bundle b, String k) { CharSequence s = b.getCharSequence(k); return s == null ? "" : s.toString(); }
}
