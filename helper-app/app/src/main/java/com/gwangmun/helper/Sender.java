package com.gwangmun.helper;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.telephony.SmsManager;
import java.io.File;
import java.io.FileOutputStream;
import org.json.JSONObject;

/** 앱에서 바로 보낸다. 사람이 「보내기」를 눌렀거나, 사람이 켜 둔 자동 보내기일 때만 부른다 */
final class Sender {
    interface Out { void sms(Context c, String to, String text, PendingIntent done); void mms(Context c, Uri pdu, PendingIntent done); }
    static Out out = new Out() {
        private SmsManager m(Context c) { return android.os.Build.VERSION.SDK_INT >= 31 ? c.getSystemService(SmsManager.class) : SmsManager.getDefault(); }
        public void sms(Context c, String to, String text, PendingIntent done) { m(c).sendTextMessage(to, null, text, done, null); }
        public void mms(Context c, Uri pdu, PendingIntent done) { m(c).sendMultimediaMessage(c, pdu, null, null, done); }
    };

    private Sender() {}

    static boolean can(Context c) { return c.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED; }

    static File file(Context c, String id) { return new File(c.getCacheDir(), id + ".pdu"); }

    /** 휴대폰에 맡기면 true. 진짜로 나갔는지는 SentReceiver 가 적는다 */
    static boolean send(Context c, String mobile, String name, JSONObject text, String kind, boolean auto) {
        Store s = new Store(c);
        String words = s.fill(text.optString("b"));
        boolean card = text.optBoolean("card") && Card.ready(c);
        if (!can(c) || (words.isEmpty() && !card)) return false;
        boolean plain = !card && Rules.isShort(words);
        String id = s.sending(mobile, name, text.optString("t"), kind, auto, "wait", "보내는 중");
        PendingIntent done = PendingIntent.getBroadcast(c, 0, new Intent(c, SentReceiver.class).setData(Uri.parse("helper://sent/" + id)), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            if (plain) out.sms(c, mobile, words, done);
            else {
                try (FileOutputStream f = new FileOutputStream(file(c, id))) { f.write(Mms.make(id, mobile, words, card ? Card.small(c) : null, System.currentTimeMillis())); }
                out.mms(c, CardProvider.CARD.buildUpon().path(id).build(), done);
            }
        } catch (Exception e) {
            file(c, id).delete();
            s.sent(id, "fail", "휴대폰이 보내지 못했어요");
            return false;
        }
        s.answered(mobile, System.currentTimeMillis());
        return true;
    }
}
