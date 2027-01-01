package com.gwangmun.helper;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.os.Bundle;
import android.provider.CallLog;
import android.telephony.TelephonyManager;

/** 통화가 끝나면 설정에 따라 물어보거나(알림) 자동으로 보낸다. 자동은 사람이 켰을 때만 */
public class CallReceiver extends BroadcastReceiver {
    static long pause = 1200;

    @Override public void onReceive(Context c, Intent i) {
        if (!TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(i.getAction())) return;
        Store s = new Store(c);
        String state = i.getStringExtra(TelephonyManager.EXTRA_STATE);
        long now = System.currentTimeMillis();
        if (!TelephonyManager.EXTRA_STATE_IDLE.equals(state)) {
            synchronized (Store.class) { if (s.num("call.from") == 0) s.num("call.from", now); }
            return;
        }
        long from;
        // 끊길 때 신호가 두 번 온다 (번호 있는 것과 없는 것). 한 번만 처리한다
        synchronized (Store.class) { from = s.num("call.from"); s.num("call.from", 0); }
        if (from == 0 || ("off".equals(s.mode("after")) && "off".equals(s.mode("missed"))) || c.checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return;
        PendingResult r = goAsync();
        new Thread(() -> { try { ask(c, from); } finally { if (r != null) r.finish(); } }).start();
    }

    /** 통화 기록은 끊고 조금 뒤에 적힌다 */
    static void ask(Context c, long from) {
        for (int k = 0; k < 6; k++) {
            try { Thread.sleep(pause); } catch (InterruptedException e) { return; }
            Bundle q = new Bundle();
            q.putString("android:query-arg-sql-selection", CallLog.Calls.DATE + " >= ?");
            q.putStringArray("android:query-arg-sql-selection-args", new String[]{String.valueOf(from - 5000)});
            q.putString("android:query-arg-sql-sort-order", CallLog.Calls.DATE + " DESC");
            try (Cursor u = c.getContentResolver().query(CallLog.Calls.CONTENT_URI,
                    new String[]{CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.CACHED_NAME, CallLog.Calls.DURATION}, q, null)) {
                if (u == null || !u.moveToFirst()) continue;
                decide(c, u.getString(0), u.getInt(1), u.getString(2), u.getLong(3));
                return;
            } catch (SecurityException e) { return; }
        }
    }

    /** 하루에 자동으로 나가는 문자는 여기까지. 넘으면 물어보기만 한다 */
    static final int DAY_MAX = 100;

    /** 한 일: none, ask, auto */
    static String decide(Context c, String number, int type, String name, long seconds) {
        Store s = new Store(c);
        long now = System.currentTimeMillis();
        String m = Rules.mobile(number);
        boolean missed = type == CallLog.Calls.MISSED_TYPE || type == CallLog.Calls.REJECTED_TYPE;
        boolean mine = type == CallLog.Calls.OUTGOING_TYPE && seconds > 0 && s.on("call.out", false);
        if (m == null || !(missed || mine || type == CallLog.Calls.INCOMING_TYPE)) return "none";
        String kind = missed ? "missed" : "after", mode = s.mode(kind);
        boolean known = name != null && !name.trim().isEmpty();
        if ("off".equals(mode) || (known && s.on("call.newOnly", true)) || s.excepted(m) || s.askedLately(m, now)) return "none";
        String who = known ? name.trim() : null;
        org.json.JSONObject t = s.chosen(kind);
        if ("auto".equals(mode) && t != null && s.lacks(t) == null && s.open(now) && s.autoSince(now - Store.DAY) < DAY_MAX
            && Sender.send(c, m, who, t, kind, true)) return "auto";
        Notes.afterCall(c, m, who, missed);
        return "ask";
    }
}
