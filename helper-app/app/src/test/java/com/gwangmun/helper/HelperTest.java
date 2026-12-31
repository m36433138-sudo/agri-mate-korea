package com.gwangmun.helper;

import static org.junit.Assert.*;

import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Bundle;
import android.provider.CallLog;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class HelperTest {
    static final String URL = "https://abcdefghij.supabase.co/functions/v1/deposit-sms?token=0123456789abcdef0123456789abcdef";
    static final String SMS = "[Web발신]\n농협 입금1,000,000원\n12/31 09:10 301-****-0000-11\n고객가 잔액5,000,000원";
    Application app; Store s; List<String> sent; int code; boolean offline;

    @Before public void start() {
        app = RuntimeEnvironment.getApplication(); s = new Store(app); sent = new ArrayList<>(); code = 200; offline = false;
        s.put("address", URL);
        Bank.net = (u, j, a) -> { if (offline) throw new java.io.IOException(); sent.add(j); a.append("{\"ok\":true,\"saved\":true}"); return code; };
        CallReceiver.pause = 1;
    }

    @Test public void onlyBankNumber() {
        for (String ok : new String[]{"15882100", "1588-2100", "+8215882100", "1588 2100"}) assertTrue(ok, Rules.isBankNumber(ok));
        for (String no : new String[]{"01012345678", "1588-21001", "0215882100", "", null}) assertFalse(String.valueOf(no), Rules.isBankNumber(no));
    }

    @Test public void onlyMoneyTextNeverCodes() {
        assertTrue(Rules.isMoneyText(SMS));
        assertTrue(Rules.isMoneyText("농협 출금 50,000원 잔액 1,000원"));
        assertFalse(Rules.isMoneyText("[농협] 인증번호 123456 을 입력하세요. 출금 50,000원"));
        assertFalse(Rules.isMoneyText("농협 앱을 새로 고쳤어요"));
    }

    @Test public void addressFromClipboard() {
        assertEquals(URL, Rules.addressIn("  " + URL + "\n"));
        assertNull(Rules.addressIn("https://cs.gwangmun.com/receivables"));
        assertNull(Rules.addressIn("http://abcdefghij.supabase.co/functions/v1/deposit-sms?token=0123456789abcdef0123"));
        assertNull(Rules.addressIn(null));
    }

    @Test public void sendsOnceWhenSmsAndNotificationBothArrive() throws Exception {
        assertTrue(Bank.caught(app, SMS));
        assertFalse(Bank.caught(app, SMS.replace("[Web발신]\n", "").replace("\n", " ")));
        assertTrue(Bank.flush(app));
        assertEquals(1, sent.size());
        assertEquals(SMS, new JSONObject(sent.get(0)).getString("text"));
        assertEquals("전산에 저장됨", s.log().get(0).getString("note"));
        assertTrue(s.log().get(0).getString("text").length() <= 41);
    }

    @Test public void keepsAndResendsWhenOffline() {
        offline = true;
        Bank.caught(app, SMS);
        assertFalse(Bank.flush(app));
        assertEquals(1, s.waiting().size());
        offline = false; code = 503;
        assertFalse(Bank.flush(app));
        code = 200;
        assertTrue(Bank.flush(app));
        assertEquals(0, s.waiting().size());
    }

    @Test public void wrongAddressWarnsAndKeepsText() {
        code = 401;
        Bank.caught(app, SMS);
        assertTrue(Bank.flush(app));
        assertEquals(1, s.waiting().size());
        assertNotNull(Shadows.shadowOf(app.getSystemService(NotificationManager.class)).getNotification(Notes.ADDRESS));
    }

    @Test public void waitingTextsAreNeverTrimmed() {
        offline = true;
        for (int i = 0; i < 60; i++) assertTrue(Bank.caught(app, "농협 입금 " + (1000 + i) + "원"));
        assertEquals(60, s.waiting().size());
    }

    @Test public void nothingWithoutAddress() { s.drop("address"); assertFalse(Bank.caught(app, SMS)); }

    @Test public void readsChatNotificationsOfTheBankOnly() {
        Notification.MessagingStyle st = new Notification.MessagingStyle("나").addMessage(SMS, 1L, "NH농협은행");
        Notification n = new Notification.Builder(app, "x").setSmallIcon(R.drawable.ic_note).setContentTitle("NH농협은행").setStyle(st).build();
        n.extras.putCharSequence(Notification.EXTRA_TITLE, "NH농협은행");
        assertEquals(1, BankNotifications.texts(n).size());
        assertEquals(SMS, BankNotifications.texts(n).get(0));
        Notification big = new Notification.Builder(app, "x").setContentTitle("1588-2100").setContentText("농협 입금1,000,0…").setStyle(new Notification.BigTextStyle().bigText(SMS)).build();
        assertEquals(SMS, BankNotifications.texts(big).get(0));
        Notification other = new Notification.Builder(app, "x").setContentTitle("고객가").setContentText("입금 1,000원 했어요").build();
        assertTrue(BankNotifications.texts(other).isEmpty());
    }

    private Notification call() { return Shadows.shadowOf(app.getSystemService(NotificationManager.class)).getNotification(Notes.CALL); }

    @Test public void asksAfterCall() {
        assertTrue(CallReceiver.decide(app, "+82 10-1234-5678", CallLog.Calls.INCOMING_TYPE, null, 30));
        assertEquals("010-1234-5678 통화가 끝났어요", call().extras.getString(Notification.EXTRA_TITLE));
        assertEquals(3, call().actions.length);
        s.answered("01012345678", System.currentTimeMillis());
        assertFalse("그날 다시 묻지 않는다", CallReceiver.decide(app, "01012345678", CallLog.Calls.INCOMING_TYPE, null, 30));
        assertFalse("매장 번호", CallReceiver.decide(app, "0618601234", CallLog.Calls.INCOMING_TYPE, null, 30));
        assertFalse("건 전화는 처음에 꺼짐", CallReceiver.decide(app, "01011112222", CallLog.Calls.OUTGOING_TYPE, null, 30));
        assertFalse("저장된 번호", CallReceiver.decide(app, "01011112222", CallLog.Calls.INCOMING_TYPE, "직원가", 30));
        assertTrue(CallReceiver.decide(app, "01011112222", CallLog.Calls.MISSED_TYPE, null, 0));
        assertTrue(call().extras.getString(Notification.EXTRA_TITLE).contains("못 받았어요"));
    }

    @Test public void opensMessageAppFilledIn() {
        s.put("card.company", "농기계가"); s.put("card.name", "직원가");
        Intent i = new Intent(app, ReplyActivity.class).putExtra("mobile", "01012345678").putExtra("pick", 0);
        ReplyActivity a = Robolectric.buildActivity(ReplyActivity.class, i).setup().get();
        Intent o = Shadows.shadowOf(a).getNextStartedActivity();
        assertEquals(Intent.ACTION_SENDTO, o.getAction());
        assertEquals("smsto:01012345678", o.getDataString());
        assertTrue(o.getStringExtra("sms_body").contains("농기계가 직원가입니다"));
        assertTrue(a.isFinishing());
        Intent c = new Intent(app, ReplyActivity.class).putExtra("mobile", "01012345678").putExtra("pick", -1);
        Intent m = Shadows.shadowOf(Robolectric.buildActivity(ReplyActivity.class, c).setup().get()).getNextStartedActivity();
        assertEquals("01012345678", m.getStringExtra("address"));
        assertTrue(Card.out(app).length() > 1000 && Card.out(app).length() < 300_000);
    }

    @Test public void textReadsWellWithoutAName() { assertEquals("안녕하세요, 전화를 못 받아 죄송합니다. 용건을 문자로 남겨 주시면 바로 연락드리겠습니다.", s.fill(s.textBody(2))); }

    static void shot(View v, String name) throws Exception {
        Bitmap b = Bitmap.createBitmap(v.getWidth(), v.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b); c.drawColor(0xFFFFFFFF); v.draw(c);
        File d = new File("build/shots"); d.mkdirs();
        try (FileOutputStream o = new FileOutputStream(new File(d, name + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, o); }
    }

    @Test public void screens() throws Exception {
        Shadows.shadowOf(app).grantPermissions(android.Manifest.permission.RECEIVE_SMS, android.Manifest.permission.READ_CALL_LOG, android.Manifest.permission.READ_PHONE_STATE);
        s.put("card.company", "농기계가"); s.put("card.name", "직원가"); s.put("card.role", "대표"); s.put("card.mobile", "010-0000-0000"); s.put("card.address", "전남 ○○군 ○○읍 ○○로 1");
        Bank.caught(app, SMS); Bank.flush(app); offline = true; Bank.caught(app, "농협 출금 50,000원 12/31 10:20 잔액 4,950,000원"); Bank.flush(app);
        MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get();
        ViewGroup page = (ViewGroup) ((ViewGroup) ((ViewGroup) a.findViewById(android.R.id.content)).getChildAt(0)).getChildAt(0);
        page.setBackgroundColor(0xFFF2F4F7);
        page.measure(View.MeasureSpec.makeMeasureSpec(780, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
        page.layout(0, 0, 780, page.getMeasuredHeight());
        shot(page, "main");
        ReplyActivity r = Robolectric.buildActivity(ReplyActivity.class, new Intent(app, ReplyActivity.class).putExtra("mobile", "01000000000")).setup().get();
        shot(((ViewGroup) r.findViewById(android.R.id.content)).getChildAt(0), "reply");
    }
}
