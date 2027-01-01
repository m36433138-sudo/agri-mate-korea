package com.gwangmun.helper;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Telephony;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Toast;
import org.json.JSONObject;

/** 통화 뒤 작은 창: 문구를 고르고, 보낼 글을 보고(고칠 수 있다), 보내기를 누른다 */
public class ReplyActivity extends Activity {
    private Store s;
    private String m, name, kind;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        s = new Store(this);
        m = Rules.mobile(getIntent().getStringExtra("mobile")); name = getIntent().getStringExtra("name"); kind = getIntent().getStringExtra("kind");
        if (m == null) { finish(); return; }
        Notes.clear(this, Notes.CALL); Notes.clear(this, Notes.FAILED);
        String pick = getIntent().getStringExtra("pick");
        JSONObject t = pick == null ? null : s.text(pick);
        if (t != null) look(t); else choose();
    }

    private LinearLayout page(String sub) {
        LinearLayout l = Ui.col(this);
        int p = Ui.dp(this, 20); l.setPadding(p, p, p, p);
        l.addView(Ui.text(this, (name != null ? name + " · " : "") + Rules.pretty(m), 19, Ui.INK, true));
        if (sub != null) l.addView(Ui.text(this, sub, 14, Ui.SOFT, false), Ui.gap(this, 4));
        ScrollView sc = new ScrollView(this); sc.addView(l); setContentView(sc);
        return l;
    }

    private void choose() {
        LinearLayout l = page("무엇을 보낼까요?");
        for (JSONObject t : s.texts()) l.addView(Ui.button(this, t.optString("t") + (t.optBoolean("card") ? " + 명함" : ""), false, v -> look(t)), Ui.gap(this, 8));
        l.addView(Ui.button(this, "이 번호는 앞으로 묻지 않기", false, v -> {
            s.except(m, name, true); Toast.makeText(this, "제외 번호에 넣었어요", Toast.LENGTH_LONG).show(); finish();
        }), Ui.gap(this, 20));
    }

    private void look(JSONObject t) {
        boolean card = t.optBoolean("card");
        LinearLayout l = page(null);
        if (card && Card.ready(this)) {
            ImageView v = new ImageView(this); v.setImageBitmap(Card.picture(this)); v.setAdjustViewBounds(true); v.setMaxHeight(Ui.dp(this, 150)); v.setContentDescription("같이 보낼 명함");
            v.setBackground(Ui.box(this, 0xFFFFFFFF, 0xFFD5DAE1, 4)); l.addView(v, Ui.gap(this, 12));
        } else if (card) l.addView(Ui.text(this, "명함을 아직 만들지 않아 글만 가요.", 14, 0xFFB26A00, true), Ui.gap(this, 10));
        EditText e = new EditText(this); e.setText(s.fill(t.optString("b"))); e.setTextSize(16); e.setContentDescription("보낼 글"); e.setMaxLines(8);
        l.addView(e, Ui.gap(this, 10));
        boolean direct = Sender.can(this);
        if (direct) l.addView(Ui.button(this, "보내기", true, v -> {
            v.setEnabled(false);
            JSONObject now;
            // 채우기가 끝난 글이므로 다시 채워지지 않게 {} 는 그대로 둔다
            try { now = new JSONObject().put("t", t.optString("t")).put("b", e.getText().toString().trim()).put("card", card); } catch (org.json.JSONException x) { return; }
            if (Sender.send(this, m, name, now, kind, false)) { Toast.makeText(this, "보내는 중이에요. 결과는 발송현황에 나와요", Toast.LENGTH_SHORT).show(); finish(); }
            else { v.setEnabled(true); Toast.makeText(this, "보내지 못했어요. 글을 확인하거나 메시지 앱으로 보내 주세요", Toast.LENGTH_LONG).show(); }
        }), Ui.gap(this, 12));
        l.addView(Ui.button(this, "메시지 앱에서 보내기", !direct, v -> app(t, e.getText().toString().trim(), card)), Ui.gap(this, 8));
        l.addView(Ui.button(this, "다른 문구", false, v -> choose()), Ui.gap(this, 8));
    }

    private void app(JSONObject t, String words, boolean card) {
        Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + m)).putExtra("sms_body", words);
        if (card && Card.ready(this)) {
            try { Card.make(this); } catch (Exception e) { Toast.makeText(this, "명함 그림을 만들지 못했어요", Toast.LENGTH_LONG).show(); return; }
            i = new Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, CardProvider.CARD)
                .putExtra("address", m).putExtra("sms_body", words).putExtra(Intent.EXTRA_TEXT, words);
            i.setClipData(ClipData.newRawUri("명함", CardProvider.CARD)); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String app = Telephony.Sms.getDefaultSmsPackage(this);
            if (app != null) i.setPackage(app);
            // 메시지 앱에 따라 받는 사람이 비어서 열릴 수 있어 번호를 복사해 둔다
            ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("번호", m));
            Toast.makeText(this, "받는 사람이 비어 있으면 붙여넣기 하세요. 번호를 복사해 뒀어요", Toast.LENGTH_LONG).show();
        }
        try {
            startActivity(i); s.answered(m, System.currentTimeMillis());
            s.sending(m, name, t.optString("t"), kind, false, "app", "메시지 앱으로 열었어요");
        } catch (ActivityNotFoundException e) { Toast.makeText(this, "메시지 앱을 찾지 못했어요", Toast.LENGTH_LONG).show(); }
        finish();
    }
}
