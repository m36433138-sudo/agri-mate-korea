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
        CallReceiver.pause = 1; Update.net = () -> "{\"code\":2}";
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
        assertEquals(SMS.replace("[Web발신]\n", ""), new JSONObject(sent.get(0)).getString("text"));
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

    static final String CARD = "{\"message\":{\"generalPurposeCard\":{\"content\":{\"title\":\"알림\",\"description\":\"농협 입금1원\\n01/02 17:04 301-****-0000-11\\n시험용 잔액5,000,000원\",\"suggestions\":[]}}}}";

    @Test public void readsTheMoneyTextInsideAChatCard() {
        assertEquals("농협 입금1원\n01/02 17:04 301-****-0000-11\n시험용 잔액5,000,000원", Rules.moneyIn(CARD));
        assertEquals("", Rules.moneyIn(CARD.replace("알림", "인증번호 123456")));
        assertEquals(SMS, Rules.moneyIn(SMS));
        assertTrue(Rules.isBankSender("sip:15882100@botplatform.example.com")); assertTrue(Rules.isBankSender("+8215882100"));
        assertFalse(Rules.isBankSender("01015882100")); assertFalse(Rules.isBankSender("고객가"));
        assertEquals(2, Rules.pieces("알림 농협 출금1원 01/02 17:04 가 잔액9원 알림 농협 입금2원 01/02 17:04 나 잔액8원").size());
        assertTrue("잘린 금액은 보내지 않는다", Rules.pieces("농협 입금1,000,0…").isEmpty());
    }

    @Test public void findsBankCardsInTheMessageBoxOnce() {
        long now = System.currentTimeMillis();
        List<String> opened = new ArrayList<>();
        Inbox.Reader old = Inbox.reader;
        Inbox.reader = (c, uri, from) -> {
            opened.add(uri);
            if (uri.contains("sms")) throw new SecurityException("막힘");
            android.database.MatrixCursor k = new android.database.MatrixCursor(new String[]{"_id", "address", "date", "body"});
            k.addRow(new Object[]{1, "1588-2100", now - 1000, CARD});
            k.addRow(new Object[]{2, "01012345678", now - 1000, "농협 입금5,000원 01/02 17:05 가짜"});
            k.addRow(new Object[]{3, "1588-2100", now - 50 * 3_600_000L, CARD.replace("입금1원", "입금3원")});
            return k;
        };
        try {
            assertFalse("권한 없이는 열지 않는다", Inbox.scan(app, now)); assertTrue(opened.isEmpty());
            Shadows.shadowOf(app).grantPermissions(android.Manifest.permission.READ_SMS);
            assertTrue(Inbox.scan(app, now));
            assertEquals(1, s.log().size()); assertTrue(s.log().get(0).optString("text").startsWith("농협 입금1원"));
            assertFalse("같은 글은 한 번만", Inbox.scan(app, now + 60_000));
            assertFalse("알림으로 또 와도 한 번만", Bank.caught(app, "알림 농협 입금1원 01/02 17:04 301-****-0000-11 시험용 잔액5,000,000원"));
            assertTrue(s.get("scan.note", ""), s.get("scan.note", "").contains("채팅+ 농협 글 1개") && s.get("scan.note", "").contains("일반 문자 못 읽음"));
        } finally { Inbox.reader = old; }
    }

    private Notification call() { return Shadows.shadowOf(app.getSystemService(NotificationManager.class)).getNotification(Notes.CALL); }

    private String after(String n, int type, String name, long sec) { return CallReceiver.decide(app, n, type, name, sec); }
    private final List<String> sms = new ArrayList<>(); private final List<byte[]> mms = new ArrayList<>(); private boolean broken;
    private void canSend() {
        Shadows.shadowOf(app).grantPermissions(android.Manifest.permission.SEND_SMS);
        s.put("card.company", "농기계가"); s.put("card.name", "직원가"); s.put("from", "00:00"); s.put("to", "00:00");
        Sender.out = new Sender.Out() {
            public void sms(android.content.Context c, String to, String x, android.app.PendingIntent d) { if (broken) throw new IllegalStateException(); sms.add(to + "|" + x); }
            public void mms(android.content.Context c, android.net.Uri u, android.app.PendingIntent d) {
                try (java.io.InputStream in = c.getContentResolver().openInputStream(u)) { mms.add(in.readAllBytes()); } catch (Exception e) { throw new RuntimeException(e); }
            }
        };
    }

    @Test public void asksAfterCall() {
        assertEquals("ask", after("+82 10-1234-5678", CallLog.Calls.INCOMING_TYPE, null, 30));
        assertEquals("010-1234-5678 통화가 끝났어요", call().extras.getString(Notification.EXTRA_TITLE));
        assertEquals(2, call().actions.length);
        s.answered("01012345678", System.currentTimeMillis());
        assertEquals("그날 다시 묻지 않는다", "none", after("01012345678", CallLog.Calls.INCOMING_TYPE, null, 30));
        s.put("gap", "0"); assertEquals("매번", "ask", after("01012345678", CallLog.Calls.INCOMING_TYPE, null, 30)); s.put("gap", "1");
        assertEquals("매장 번호", "none", after("0618601234", CallLog.Calls.INCOMING_TYPE, null, 30));
        assertEquals("건 전화는 처음에 꺼짐", "none", after("01011112222", CallLog.Calls.OUTGOING_TYPE, null, 30));
        assertEquals("저장된 번호", "none", after("01011112222", CallLog.Calls.INCOMING_TYPE, "직원가", 30));
        assertEquals("ask", after("01011112222", CallLog.Calls.MISSED_TYPE, null, 0));
        assertTrue(call().extras.getString(Notification.EXTRA_TITLE).contains("못 받았어요"));
        s.except("01033334444", "가족가", true); assertEquals("제외 번호", "none", after("010-3333-4444", CallLog.Calls.INCOMING_TYPE, null, 30));
        s.mode("missed", "off"); assertEquals("none", after("01055556666", CallLog.Calls.MISSED_TYPE, null, 0));
    }

    @Test public void neverSendsByItselfUnlessTurnedOn() {
        canSend();
        after("01012345678", CallLog.Calls.INCOMING_TYPE, null, 30); after("01012345679", CallLog.Calls.MISSED_TYPE, null, 0);
        assertTrue(sms.isEmpty() && mms.isEmpty() && s.sends().isEmpty());
    }

    @Test public void sendsAutomatically() {
        canSend(); s.mode("missed", "auto");
        MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get();
        a.keep("t2", "못 받았어요", "{이름}입니다. 곧 전화드릴게요.", false);
        assertEquals("auto", after("01012345678", CallLog.Calls.MISSED_TYPE, null, 0));
        assertEquals("01012345678|농기계가 직원가입니다. 곧 전화드릴게요.", sms.get(0));
        assertEquals("같은 번호는 한 번", "none", after("01012345678", CallLog.Calls.MISSED_TYPE, null, 0));
        assertEquals("통화 뒤는 그대로 물어보기", "ask", after("01012345679", CallLog.Calls.INCOMING_TYPE, null, 9));
        String id = s.sends().get(0).optString("id");
        SentReceiver.finish(app, id, android.app.Activity.RESULT_OK);
        assertEquals("sent", s.sends().get(0).optString("state"));
        SentReceiver.finish(app, id, 1);
        assertEquals("fail", s.sends().get(0).optString("state"));
        assertNotNull(Shadows.shadowOf(app.getSystemService(NotificationManager.class)).getNotification(Notes.FAILED));
        assertEquals("못 간 번호는 다시", "auto", after("01012345678", CallLog.Calls.MISSED_TYPE, null, 0));
    }

    @Test public void fallsBackToAsking() {
        canSend(); s.mode("missed", "auto");
        MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get();
        a.keep("t2", "짧게", "{이름}입니다.", false);
        broken = true; assertEquals("휴대폰이 못 보냄", "ask", after("01000000001", CallLog.Calls.MISSED_TYPE, null, 0)); broken = false;
        s.put("days", "0000000"); assertEquals("쉬는 날", "ask", after("01000000002", CallLog.Calls.MISSED_TYPE, null, 0)); s.put("days", "1111111");
        for (int i = 0; i < CallReceiver.DAY_MAX; i++) s.sending("01099999999", null, "x", "missed", true, "sent", "");
        assertEquals("하루 한도", "ask", after("01000000003", CallLog.Calls.MISSED_TYPE, null, 0));
        s.drop("sends"); s.drop("card.name"); s.drop("card.company"); assertEquals("이름이 빔", "ask", after("01000000004", CallLog.Calls.MISSED_TYPE, null, 0));
        a.remove("t2"); assertEquals("지운 문구", "ask", after("01000000005", CallLog.Calls.MISSED_TYPE, null, 0));
        assertTrue(sms.isEmpty());
    }

    @Test public void hours() {
        assertTrue(Rules.open("1111111", "08:00", "21:00", 3, 480)); assertFalse(Rules.open("1111111", "08:00", "21:00", 3, 1260));
        assertFalse(Rules.open("0111110", "08:00", "21:00", 0, 600)); assertTrue(Rules.open("0111110", "00:00", "00:00", 1, 0));
        assertTrue("금요일 밤을 넘긴 토요일 새벽", Rules.open("0000010", "18:00", "06:00", 6, 60)); assertFalse(Rules.open("0000010", "18:00", "06:00", 5, 60));
    }

    /** 안드로이드가 쓰는 해석기로 우리가 만든 MMS를 다시 읽어 본다 */
    private Object parse(byte[] b) throws Exception {
        Class<?> k = Class.forName("com.google.android.mms.pdu.PduParser");
        return k.getMethod("parse").invoke(k.getConstructor(byte[].class, boolean.class).newInstance(b, true));
    }
    private Object call(Object o, String m, Object... a) throws Exception {
        for (java.lang.reflect.Method x : o.getClass().getMethods()) if (x.getName().equals(m) && x.getParameterCount() == a.length) return x.invoke(o, a);
        throw new NoSuchMethodException(m);
    }
    @Test public void mmsIsReadableByAndroid() throws Exception {
        canSend(); s.mode("after", "auto");
        assertEquals("auto", after("01012345678", CallLog.Calls.INCOMING_TYPE, null, 30));
        Object p = parse(mms.get(0));
        assertEquals("com.google.android.mms.pdu.SendReq", p.getClass().getName());
        Object to = ((Object[]) call(p, "getTo"))[0]; assertEquals("01012345678", call(to, "getString"));
        assertEquals("application/vnd.wap.multipart.related", new String((byte[]) call(p, "getContentType")));
        Object body = call(p, "getBody"); assertEquals(3, call(body, "getPartsNum"));
        Object pic = call(body, "getPart", 1), txt = call(body, "getPart", 2);
        assertEquals("image/jpeg", new String((byte[]) call(pic, "getContentType")));
        byte[] j = (byte[]) call(pic, "getData"); assertTrue(j.length < 200_000); assertNotNull(android.graphics.BitmapFactory.decodeByteArray(j, 0, j.length));
        assertEquals("text/plain", new String((byte[]) call(txt, "getContentType"))); assertEquals(106, call(txt, "getCharset"));
        assertEquals(s.fill(s.text("t0").optString("b")), new String((byte[]) call(txt, "getData"), "UTF-8"));
        assertEquals("보낸 뒤 임시 파일을 지운다", true, Sender.file(app, s.sends().get(0).optString("id")).exists());
        SentReceiver.finish(app, s.sends().get(0).optString("id"), -1);
        assertFalse(Sender.file(app, s.sends().get(0).optString("id")).exists());
        mms.clear(); s.mode("missed", "auto"); after("01012345670", CallLog.Calls.MISSED_TYPE, null, 0);
        assertEquals("긴 글은 그림 없이", 2, call(call(parse(mms.get(0)), "getBody"), "getPartsNum"));
    }

    static TextView find(View v, String t) {
        if (v instanceof TextView && ((TextView) v).getText().toString().equals(t)) return (TextView) v;
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) { TextView x = find(((ViewGroup) v).getChildAt(i), t); if (x != null) return x; }
        return null;
    }
    private Intent pop(String id) { return new Intent(app, ReplyActivity.class).putExtra("mobile", "01012345678").putExtra("kind", "after").putExtra("pick", id); }

    @Test public void opensMessageAppFilledIn() {
        s.put("card.company", "농기계가"); s.put("card.name", "직원가");
        ReplyActivity a = Robolectric.buildActivity(ReplyActivity.class, pop("t1")).setup().get();
        View v = a.findViewById(android.R.id.content);
        assertNull("권한이 없으면 바로 보내기가 없다", find(v, "보내기"));
        find(v, "메시지 앱에서 보내기").performClick();
        Intent o = Shadows.shadowOf(a).getNextStartedActivity();
        assertEquals("smsto:01012345678", o.getDataString());
        assertTrue(o.getStringExtra("sms_body").contains("농기계가 직원가입니다"));
        assertTrue(a.isFinishing());
        ReplyActivity b = Robolectric.buildActivity(ReplyActivity.class, pop("t0")).setup().get();
        find(b.findViewById(android.R.id.content), "메시지 앱에서 보내기").performClick();
        assertEquals("01012345678", Shadows.shadowOf(b).getNextStartedActivity().getStringExtra("address"));
        assertTrue(Card.out(app).length() > 1000 && Card.out(app).length() < 300_000);
        assertEquals("app", s.sends().get(0).optString("state"));
    }

    @Test public void sendsRightFromTheWindow() {
        canSend();
        ReplyActivity a = Robolectric.buildActivity(ReplyActivity.class, pop("t1")).setup().get();
        assertTrue("열기만 해서는 안 나간다", mms.isEmpty());
        find(a.findViewById(android.R.id.content), "보내기").performClick();
        assertEquals(1, mms.size()); assertTrue(a.isFinishing()); assertFalse(s.sends().get(0).optBoolean("auto"));
    }

    @Test public void fillsText() {
        assertEquals("안녕하세요, 전화를 못 받아 죄송합니다. 용건을 문자로 남겨 주시면 바로 연락드리겠습니다.", s.fill(s.text("t2").optString("b")));
        assertEquals("안녕하세요, 오시는 길 안내드려요.", s.fill(s.text("t3").optString("b"))); assertNotNull(s.lacks(s.text("t3")));
        s.put("card.name", "직원가"); s.put("card.address", "○○읍 1"); assertTrue(s.fill(s.text("t3").optString("b")).contains("https://map.naver.com/p/search/%E2%97%8B")); assertNull(s.lacks(s.text("t3")));
        s.drop("texts"); s.put("text1.b", "전에 고친 글"); assertEquals("전에 고친 글", s.text("t1").optString("b"));
    }

    @Test public void tellsNewVersion() {
        assertTrue(Rules.newer("{\"code\":3}", 2)); assertFalse(Rules.newer("{\"code\":2}", 2)); assertFalse(Rules.newer("<html>", 2)); assertFalse(Rules.newer("", 2));
        assertTrue(Update.look(app, 9 * Store.DAY)); assertFalse("하루에 한 번", Update.look(app, 9 * Store.DAY + 5));
    }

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
        view(a, page, "home1");
        canSend(); s.put("from", "08:00"); s.put("to", "21:00"); Shadows.shadowOf(app.getSystemService(android.os.PowerManager.class)).setIgnoringBatteryOptimizations(app.getPackageName(), true);
        Shadows.shadowOf(app).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS);
        s.mode("missed", "auto"); s.except("01000000009", "직원나", true);
        s.sending("01000000001", null, "통화 고맙습니다", "after", false, "sent", "보냈어요"); s.sending("01000000002", "고객가", "못 받았어요", "missed", true, "sent", "보냈어요"); s.sending("01000000003", null, "사진 부탁", "after", false, "fail", "못 보냈어요 (1)");
        for (String to : new String[]{"home", "set", "texts", "log", "except", "card", "bank"}) { a.go(to); view(a, page, to); }
        a.onBackPressed(); assertEquals("home", a.at);
        for (String id : new String[]{"", "t0"}) {
            ReplyActivity r = Robolectric.buildActivity(ReplyActivity.class, pop(id)).setup().get();
            shot(((ViewGroup) r.findViewById(android.R.id.content)).getChildAt(0), "reply" + id);
        }
    }
    private void view(MainActivity a, ViewGroup page, String name) throws Exception {
        page.measure(View.MeasureSpec.makeMeasureSpec(780, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
        page.layout(0, 0, 780, page.getMeasuredHeight());
        shot(page, name);
    }
}
