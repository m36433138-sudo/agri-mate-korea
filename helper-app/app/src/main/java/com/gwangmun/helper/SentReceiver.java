package com.gwangmun.helper;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONObject;

/** 문자가 나갔는지 휴대폰이 알려 준 결과를 적는다. 못 나갔으면 알림으로 알린다 */
public class SentReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (i.getData() == null || i.getData().getLastPathSegment() == null) return;
        finish(c, i.getData().getLastPathSegment(), getResultCode());
    }

    static void finish(Context c, String id, int code) {
        Store s = new Store(c);
        if (id.matches("[0-9a-f-]{36}")) Sender.file(c, id).delete();
        if (code == Activity.RESULT_OK) { s.sent(id, "sent", "보냈어요"); return; }
        JSONObject o = s.sent(id, "fail", "못 보냈어요 (" + code + ")");
        if (o == null) return;
        // 못 간 번호는 다음 통화 때 다시 물어볼 수 있게 푼다
        s.forget(o.optString("m"));
        Notes.failed(c, o.optString("m"), o.optString("n"));
    }
}
