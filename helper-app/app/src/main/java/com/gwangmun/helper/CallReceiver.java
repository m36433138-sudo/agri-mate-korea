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

/** 통화가 끝나면 「명함·안내 문구 보내기」 알림을 띄운다. 혼자서 문자를 보내지는 않는다 */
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
        if (from == 0 || !s.on("call", true) || c.checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return;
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

    static boolean decide(Context c, String number, int type, String name, long seconds) {
        Store s = new Store(c);
        String m = Rules.mobile(number);
        boolean missed = type == CallLog.Calls.MISSED_TYPE || type == CallLog.Calls.REJECTED_TYPE;
        boolean mine = type == CallLog.Calls.OUTGOING_TYPE;
        boolean got = type == CallLog.Calls.INCOMING_TYPE;
        if (m == null || !(missed ? s.on("call.missed", true) : mine ? s.on("call.out", false) && seconds > 0 : got)) return false;
        boolean known = name != null && !name.trim().isEmpty();
        if (known && s.on("call.newOnly", true)) return false;
        if (s.askedLately(m, System.currentTimeMillis())) return false;
        Notes.afterCall(c, m, known ? name : null, missed);
        return true;
    }
}
