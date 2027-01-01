package com.gwangmun.helper;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

final class Notes {
    static final int CALL = 1, ADDRESS = 2, FAILED = 3;
    private Notes() {}

    private static NotificationManager nm(Context c) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel("call", "통화 뒤 보내기", NotificationManager.IMPORTANCE_HIGH));
        m.createNotificationChannel(new NotificationChannel("bank", "농협 문자 전송 문제", NotificationManager.IMPORTANCE_DEFAULT));
        return m;
    }

    private static PendingIntent reply(Context c, String mobile, String name, String pick, boolean missed) {
        // 알림마다 다른 번호가 섞이지 않게 주소(data)를 다르게 둔다
        Intent i = new Intent(c, ReplyActivity.class).setData(Uri.parse("helper://" + mobile + "/" + pick))
            .putExtra("mobile", mobile).putExtra("name", name).putExtra("pick", pick).putExtra("kind", missed ? "missed" : "after").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void afterCall(Context c, String mobile, String name, boolean missed) {
        org.json.JSONObject t = new Store(c).chosen(missed ? "missed" : "after");
        String who = name != null ? name : Rules.pretty(mobile);
        Notification.Builder n = new Notification.Builder(c, "call").setSmallIcon(R.drawable.ic_note).setColor(0xFF1E7A46)
            .setContentTitle(missed ? who + " 전화를 못 받았어요" : who + " 통화가 끝났어요")
            .setContentText("명함이나 안내 문구를 보낼까요?")
            .setContentIntent(reply(c, mobile, name, "", missed)).setAutoCancel(true).setTimeoutAfter(30 * 60_000L)
            .setVisibility(Notification.VISIBILITY_PRIVATE);
        if (t != null) n.addAction(new Notification.Action.Builder(null, t.optString("t"), reply(c, mobile, name, t.optString("id"), missed)).build());
        n.addAction(new Notification.Action.Builder(null, "문구 고르기", reply(c, mobile, name, "", missed)).build());
        nm(c).notify(CALL, n.build());
    }

    static void failed(Context c, String mobile, String name) {
        nm(c).notify(FAILED, new Notification.Builder(c, "call").setSmallIcon(R.drawable.ic_note).setColor(0xFFC62828)
            .setContentTitle((name.isEmpty() ? Rules.pretty(mobile) : name) + " 문자가 안 나갔어요").setContentText("눌러서 다시 보낼 수 있어요")
            .setContentIntent(reply(c, mobile, name.isEmpty() ? null : name, "", false)).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).build());
    }

    static void badAddress(Context c) {
        nm(c).notify(ADDRESS, new Notification.Builder(c, "bank").setSmallIcon(R.drawable.ic_note).setColor(0xFFC62828)
            .setContentTitle("농협 문자를 전산에 못 보내고 있어요").setContentText("받는 주소를 다시 넣어 주세요").setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE)).build());
    }

    static void clear(Context c, int id) { nm(c).cancel(id); }
}
