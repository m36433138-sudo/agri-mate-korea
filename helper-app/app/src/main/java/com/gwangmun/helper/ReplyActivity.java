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
import android.widget.LinearLayout;
import android.widget.Toast;

/** 무엇을 보낼지 고르면 메시지 앱이 글이 적힌 채로 열린다. 「보내기」는 사람이 누른다 */
public class ReplyActivity extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        String m = Rules.mobile(getIntent().getStringExtra("mobile"));
        if (m == null) { finish(); return; }
        Notes.clear(this, Notes.CALL);
        int pick = getIntent().getIntExtra("pick", -2);
        if (pick == -1) { card(m); return; }
        if (pick >= 0) { words(m, pick); return; }

        Store s = new Store(this);
        String name = getIntent().getStringExtra("name");
        LinearLayout l = Ui.col(this);
        int p = Ui.dp(this, 20); l.setPadding(p, p, p, p);
        l.addView(Ui.text(this, (name != null ? name + " · " : "") + Rules.pretty(m), 19, Ui.INK, true));
        l.addView(Ui.text(this, "누르면 메시지 앱이 열려요. 보내기는 직접 눌러 주세요.", 14, Ui.SOFT, false), Ui.gap(this, 4));
        l.addView(Ui.button(this, "명함 보내기", true, v -> card(m)), Ui.gap(this, 16));
        for (int i = 0; i < Store.TEXTS.length; i++) { int k = i; l.addView(Ui.button(this, s.textTitle(i), false, v -> words(m, k)), Ui.gap(this, 8)); }
        setContentView(l);
    }

    private void words(String m, int i) {
        Store s = new Store(this);
        go(m, new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + m)).putExtra("sms_body", s.fill(s.textBody(i))));
    }

    private void card(String m) {
        if (!Card.ready(this)) {
            Toast.makeText(this, "먼저 명함을 만들어 주세요", Toast.LENGTH_LONG).show();
            startActivity(new Intent(this, MainActivity.class)); finish(); return;
        }
        try { Card.make(this); } catch (Exception e) { Toast.makeText(this, "명함 그림을 만들지 못했어요", Toast.LENGTH_LONG).show(); finish(); return; }
        Store s = new Store(this);
        Intent i = new Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, CardProvider.CARD)
            .putExtra("address", m).putExtra("sms_body", s.fill(s.get("card.say", CARD_SAY))).putExtra(Intent.EXTRA_TEXT, s.fill(s.get("card.say", CARD_SAY)));
        i.setClipData(ClipData.newRawUri("명함", CardProvider.CARD)); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        String app = Telephony.Sms.getDefaultSmsPackage(this);
        if (app != null) i.setPackage(app);
        // 메시지 앱에 따라 받는 사람이 비어서 열릴 수 있어 번호를 복사해 둔다
        ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("번호", m));
        Toast.makeText(this, "받는 사람이 비어 있으면 붙여넣기 하세요. 번호를 복사해 뒀어요", Toast.LENGTH_LONG).show();
        go(m, i);
    }
    static final String CARD_SAY = "안녕하세요, {이름}입니다. 명함 보내드려요.";

    private void go(String m, Intent i) {
        try { startActivity(i); new Store(this).answered(m, System.currentTimeMillis()); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "메시지 앱을 찾지 못했어요", Toast.LENGTH_LONG).show(); }
        finish();
    }
}
