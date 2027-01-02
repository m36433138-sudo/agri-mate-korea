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
        boolean caught = any;
        // 알림에 글이 다 없을 수 있어 보관함도 본다. 메시지 앱이 적어 넣을 틈을 준다
        new Thread(() -> {
            if (caught) Bank.flush(this);
            for (long wait : new long[]{1500, 6000}) {
                try { Thread.sleep(wait); } catch (InterruptedException e) { return; }
                if (Inbox.scan(this, System.currentTimeMillis())) Bank.flush(this);
            }
        }).start();
    }

    /** 농협에서 온 것만, 온전한 글로 */
    static List<String> texts(Notification n) {
        List<String> out = new ArrayList<>();
        if (n == null || n.extras == null || !Rules.isBankTitle(str(n.extras, Notification.EXTRA_TITLE))) return out;
        Parcelable[] ms = n.extras.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (ms != null) for (Parcelable m : ms) if (m instanceof Bundle) { String t = str((Bundle) m, "text"); if (!t.isEmpty()) out.add(t); }
        // 카드는 말풍선 글이 제목(「알림」)뿐일 수 있다. 돈 글이 없으면 다른 칸도 본다
        for (String t : out) if (Rules.isMoneyText(t)) return out;
        out.clear();
        CharSequence[] lines = n.extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null) for (CharSequence t : lines) if (t != null && Rules.isMoneyText(t.toString())) out.add(t.toString());
        if (!out.isEmpty()) return out;
        String big = str(n.extras, Notification.EXTRA_BIG_TEXT), small = str(n.extras, Notification.EXTRA_TEXT);
        if (!(big.isEmpty() ? small : big).isEmpty()) out.add(big.isEmpty() ? small : big);
        return out;
    }

    private static String str(Bundle b, String k) { CharSequence s = b.getCharSequence(k); return s == null ? "" : s.toString(); }
}
