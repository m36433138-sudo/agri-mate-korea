package com.gwangmun.helper;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

/** 일반 문자(SMS). 농협 번호가 아니면 내용을 보지 않고 끝낸다 */
public class SmsReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(i.getAction())) return;
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(i);
        if (parts == null || parts.length == 0 || parts[0] == null || !Rules.isBankNumber(parts[0].getOriginatingAddress())) return;
        StringBuilder t = new StringBuilder();
        for (SmsMessage m : parts) if (m != null && m.getMessageBody() != null) t.append(m.getMessageBody());
        if (!Bank.caught(c, t.toString())) return;
        // 예약 작업은 늦을 수 있어 지금 바로 한 번 보내 본다
        PendingResult r = goAsync();
        new Thread(() -> { try { Bank.flush(c); } finally { if (r != null) r.finish(); } }).start();
    }
}
