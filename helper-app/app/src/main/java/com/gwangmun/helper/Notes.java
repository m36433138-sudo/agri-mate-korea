package com.gwangmun.helper;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

final class Notes {
    static final int CALL = 1, ADDRESS = 2;
    private Notes() {}

    private static NotificationManager nm(Context c) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel("call", "통화 뒤 보내기", NotificationManager.IMPORTANCE_HIGH));
        m.createNotificationChannel(new NotificationChannel("bank", "농협 문자 전송 문제", NotificationManager.IMPORTANCE_DEFAULT));
        return m;
    }

    private static PendingIntent reply(Context c, String mobile, String name, int pick) {
        // 알림마다 다른 번호가 섞이지 않게 주소(data)를 다르게 둔다
        Intent i = new Intent(c, ReplyActivity.class).setData(Uri.parse("helper://" + mobile + "/" + pick))
            .putExtra("mobile", mobile).putExtra("name", name).putExtra("pick", pick).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void afterCall(Context c, String mobile, String name, boolean missed) {
        Store s = new Store(c);
        int first = missed ? 2 : 0;
        String who = name != null ? name : Rules.pretty(mobile);
        nm(c).notify(CALL, new Notification.Builder(c, "call").setSmallIcon(R.drawable.ic_note).setColor(0xFF1E7A46)
            .setContentTitle(missed ? who + " 전화를 못 받았어요" : who + " 통화가 끝났어요")
            .setContentText("명함이나 안내 문구를 보낼까요?")
            .setContentIntent(reply(c, mobile, name, -2)).setAutoCancel(true).setTimeoutAfter(30 * 60_000L)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(new Notification.Action.Builder(null, "명함", reply(c, mobile, name, -1)).build())
            .addAction(new Notification.Action.Builder(null, s.textTitle(first), reply(c, mobile, name, first)).build())
            .addAction(new Notification.Action.Builder(null, "다른 문구", reply(c, mobile, name, -2)).build())
            .build());
    }

    static void badAddress(Context c) {
        nm(c).notify(ADDRESS, new Notification.Builder(c, "bank").setSmallIcon(R.drawable.ic_note).setColor(0xFFC62828)
            .setContentTitle("농협 문자를 전산에 못 보내고 있어요").setContentText("받는 주소를 다시 넣어 주세요").setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE)).build());
    }

    static void clear(Context c, int id) { nm(c).cancel(id); }
}
