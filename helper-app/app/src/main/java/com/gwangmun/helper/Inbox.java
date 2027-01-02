package com.gwangmun.helper;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 휴대폰 문자 보관함에서 농협 글만 찾는다. 농협은 채팅+ 카드(「알림」)로 보내서 문자 방송이 없고, 알림에는 글이 다 안 나올 수 있다.
 * 보낸 사람 칸을 먼저 보고, 농협이 아니면 글 칸은 읽지 않는다. im/chat 은 삼성 메시지의 비공식 자리라 없거나 막혀도 넘어간다.
 */
final class Inbox {
    static final String[][] BOXES = {{"im", "content://im/chat", "채팅+"}, {"sms", "content://sms", "일반 문자"}};
    private static final String[] WHO = {"address", "remote_uri", "sender", "sender_alias"};
    private static final long HOUR = 3_600_000L;
    interface Reader { Cursor open(Context c, String uri, long from); }
    static Reader reader = (c, uri, from) -> c.getContentResolver().query(Uri.parse(uri), null, "date>=?", new String[]{String.valueOf(from)}, "date DESC");

    private Inbox() {}

    static boolean allowed(Context c) { return c.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED; }

    /** 새로 잡은 글이 있으면 true. 처음에는 하루 전부터, 다음부터는 지난번 한 시간 전부터 본다 */
    static synchronized boolean scan(Context c, long now) {
        Store s = new Store(c);
        if (s.address().isEmpty() || !s.on("bank", true) || !allowed(c)) return false;
        boolean any = false;
        StringBuilder note = new StringBuilder(new SimpleDateFormat("M/d HH:mm", Locale.KOREA).format(new Date(now)));
        for (String[] box : BOXES) {
            long last = s.num("scan." + box[0]), from = last == 0 ? now - 24 * HOUR : last - HOUR;
            note.append(" · ").append(box[2]).append(' ');
            try (Cursor k = reader.open(c, box[1], from)) {
                if (k == null) { note.append("못 읽음"); continue; }
                int body = k.getColumnIndex("body"), date = k.getColumnIndex("date"), bank = 0;
                if (body < 0) { note.append("못 읽음(글 칸 없음)"); continue; }
                while (k.moveToNext()) {
                    if (date >= 0 && k.getLong(date) < from) continue;
                    if (!fromBank(k)) continue;
                    bank++;
                    any |= Bank.caught(c, Rules.moneyIn(k.getString(body)));
                }
                s.num("scan." + box[0], now);
                note.append("농협 글 ").append(bank).append("개");
            } catch (RuntimeException e) { note.append("못 읽음(").append(e.getClass().getSimpleName()).append(")"); }
        }
        s.put("scan.note", note.toString());
        return any;
    }

    private static boolean fromBank(Cursor k) {
        for (String w : WHO) {
            int i = k.getColumnIndex(w);
            if (i >= 0 && Rules.isBankSender(k.getString(i))) return true;
        }
        return false;
    }
}
