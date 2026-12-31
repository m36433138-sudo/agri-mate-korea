package com.gwangmun.helper;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final int PHOTO = 5;
    private Store s;
    private LinearLayout page;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        s = new Store(this);
        ScrollView sc = new ScrollView(this);
        sc.setBackgroundColor(0xFFF2F4F7); sc.setFillViewport(true); sc.setId(View.generateViewId());
        page = Ui.col(this);
        int p = Ui.dp(this, 16); page.setPadding(p, p, p, Ui.dp(this, 32));
        sc.addView(page);
        setContentView(sc);
    }

    @Override protected void onResume() {
        super.onResume();
        if (!s.address().isEmpty() && !s.waiting().isEmpty()) new Thread(() -> { Bank.flush(this); runOnUiThread(this::draw); }).start();
        draw();
    }

    private boolean has(String perm) { return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED; }
    private boolean canNotify() { return Build.VERSION.SDK_INT < 33 || has(Manifest.permission.POST_NOTIFICATIONS); }
    private boolean listens() {
        String on = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        return on != null && on.contains(new ComponentName(this, BankNotifications.class).flattenToString());
    }
    private boolean free() { return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()); }

    private LinearLayout card(String title, String about) {
        LinearLayout l = Ui.col(this);
        int p = Ui.dp(this, 16); l.setPadding(p, p, p, p);
        l.setBackground(Ui.box(this, 0xFFFFFFFF, 0xFFE3E7EC, 16));
        l.addView(Ui.text(this, title, 19, Ui.INK, true));
        if (about != null) l.addView(Ui.text(this, about, 14, Ui.SOFT, false), Ui.gap(this, 2));
        page.addView(l, Ui.gap(this, 12));
        return l;
    }

    /** 한 줄에 하나씩: 되어 있으면 초록 체크, 아니면 단추 */
    private void step(LinearLayout to, boolean done, String ok, String todo, View.OnClickListener on) {
        if (done) to.addView(Ui.text(this, "✓  " + ok, 15, Ui.GREEN, true), Ui.gap(this, 10));
        else to.addView(Ui.button(this, todo, true, on), Ui.gap(this, 10));
    }

    private void toggle(LinearLayout to, String label, String key, boolean d) {
        Switch w = new Switch(this);
        w.setText(label); w.setTextSize(15); w.setTextColor(Ui.INK); w.setMinHeight(Ui.dp(this, 48)); w.setChecked(s.on(key, d));
        w.setOnCheckedChangeListener((x, v) -> s.set(key, v));
        to.addView(w, Ui.gap(this, 4));
    }

    void draw() {
        page.removeAllViews();
        page.addView(Ui.text(this, "광문 도우미", 26, Ui.INK, true));
        bank(); call(); myCard(); texts();
        LinearLayout h = card("잘 안 될 때", null);
        h.addView(Ui.text(this, "권한 단추를 눌러도 「제한된 설정」이라고 나오면: 휴대폰 설정 → 애플리케이션 → 광문 도우미 → 오른쪽 위 ⋮ → 「제한된 설정 허용」을 누른 뒤 다시 해 주세요.\n\n같은 화면의 「사용하지 않는 앱 관리」는 꺼 주세요.", 14, Ui.SOFT, false), Ui.gap(this, 6));
        h.addView(Ui.button(this, "앱 설정 열기", false, v -> settings()), Ui.gap(this, 12));
    }

    private void bank() {
        LinearLayout l = card("농협 문자 → 전산", "통장 문자가 오는 휴대폰에서만 켜세요. 농협(1588-2100)의 입금·출금 문자만 보내고, 다른 문자와 인증번호는 보내지 않아요.");
        boolean set = !s.address().isEmpty();
        step(l, set, "받는 주소를 넣었어요", "1. 전산에서 복사한 주소 붙여넣기", v -> paste());
        if (!set) {
            l.addView(Ui.text(this, "전산 → 미수금 관리 → 입금 확인의 설정 단추 → 「1. 받는 주소」 옆 복사를 누르고 오세요.", 14, Ui.SOFT, false), Ui.gap(this, 6));
            return;
        }
        step(l, has(Manifest.permission.RECEIVE_SMS), "일반 문자를 읽을 수 있어요", "2. 문자 권한 허용", v -> ask(1, Manifest.permission.RECEIVE_SMS));
        step(l, listens(), "채팅+로 온 문자도 읽을 수 있어요", "3. 메시지 알림 읽기 허용 (채팅+)", v -> open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
        step(l, free(), "배터리 때문에 멈추지 않아요", "4. 배터리 제한 풀기", v -> battery());
        LinearLayout row = new LinearLayout(this);
        LinearLayout.LayoutParams a = new LinearLayout.LayoutParams(0, -2, 1), z = new LinearLayout.LayoutParams(0, -2, 1);
        z.leftMargin = Ui.dp(this, 8);
        row.addView(Ui.button(this, "연결 시험", false, v -> test()), a);
        row.addView(Ui.button(this, "주소 바꾸기", false, v -> paste()), z);
        l.addView(row, Ui.gap(this, 14));

        l.addView(Ui.text(this, "보낸 기록", 15, Ui.INK, true), Ui.gap(this, 16));
        List<JSONObject> log = s.log();
        if (log.isEmpty()) l.addView(Ui.text(this, "아직 받은 농협 문자가 없어요.", 14, Ui.SOFT, false), Ui.gap(this, 4));
        SimpleDateFormat f = new SimpleDateFormat("M/d HH:mm", Locale.KOREA);
        for (JSONObject o : log.subList(0, Math.min(8, log.size()))) {
            String st = o.optString("state");
            int color = "sent".equals(st) ? Ui.GREEN : "fail".equals(st) ? Ui.RED : 0xFFB26A00;
            l.addView(Ui.text(this, f.format(new Date(o.optLong("at"))) + "  ·  " + o.optString("note"), 14, color, true), Ui.gap(this, 8));
            TextView t = Ui.text(this, o.optString("text"), 13, Ui.SOFT, false); t.setMaxLines(2);
            l.addView(t);
        }
    }

    private void call() {
        LinearLayout l = card("통화 뒤 명함·안내 문구", "통화가 끝나면 알림이 떠요. 눌러서 고르면 메시지 앱이 열리고, 보내기는 직접 눌러요. 번호는 이 휴대폰 밖으로 나가지 않아요.");
        boolean ok = has(Manifest.permission.READ_CALL_LOG) && has(Manifest.permission.READ_PHONE_STATE);
        step(l, ok, "통화가 끝난 것을 알 수 있어요", "전화·통화 기록 권한 허용", v -> ask(2, Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG));
        step(l, canNotify(), "알림을 띄울 수 있어요", "알림 허용", v -> ask(3, Manifest.permission.POST_NOTIFICATIONS));
        if (!ok) return;
        toggle(l, "통화 뒤에 물어보기", "call", true);
        toggle(l, "못 받은 전화도 물어보기", "call.missed", true);
        toggle(l, "내가 건 전화도 물어보기", "call.out", false);
        toggle(l, "연락처에 없는 번호만", "call.newOnly", true);
    }

    private void myCard() {
        LinearLayout l = card("내 명함", null);
        if (Card.ready(this)) {
            ImageView v = new ImageView(this);
            v.setImageBitmap(Card.picture(this)); v.setAdjustViewBounds(true); v.setContentDescription("보낼 명함");
            v.setBackground(Ui.box(this, 0xFFFFFFFF, 0xFFD5DAE1, 4)); int q = Ui.dp(this, 1); v.setPadding(q, q, q, q);
            l.addView(v, Ui.gap(this, 10));
        } else l.addView(Ui.text(this, "내용을 적으면 명함 그림을 만들어 드려요. 가지고 있는 명함 사진을 써도 돼요.", 14, Ui.SOFT, false), Ui.gap(this, 2));
        l.addView(Ui.button(this, "명함 내용 적기", !Card.ready(this), v -> editCard()), Ui.gap(this, 10));
        l.addView(Ui.button(this, "명함 사진 고르기", false, v -> {
            try { startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE), PHOTO); }
            catch (Exception e) { say("사진 앱을 찾지 못했어요"); }
        }), Ui.gap(this, 8));
        if (Card.photo(this).exists()) l.addView(Ui.button(this, "사진 빼고 적은 내용 쓰기", false, v -> { Card.photo(this).delete(); draw(); }), Ui.gap(this, 8));
    }

    private void texts() {
        LinearLayout l = card("안내 문구", "누르면 고칠 수 있어요. {이름} 자리에는 명함의 회사와 이름이 들어가요.");
        for (int i = 0; i < Store.TEXTS.length; i++) {
            int k = i;
            LinearLayout r = Ui.col(this);
            int p = Ui.dp(this, 12); r.setPadding(p, p, p, p); r.setBackground(Ui.box(this, 0xFFF7F8FA, 0xFFE3E7EC, 12));
            r.addView(Ui.text(this, s.textTitle(i), 15, Ui.INK, true));
            r.addView(Ui.text(this, s.fill(s.textBody(i)), 14, Ui.SOFT, false), Ui.gap(this, 2));
            r.setOnClickListener(v -> editText(k));
            l.addView(r, Ui.gap(this, 8));
        }
    }

    private EditText field(LinearLayout to, String label, String value, boolean many) {
        to.addView(Ui.text(this, label, 13, Ui.SOFT, false), Ui.gap(this, 10));
        EditText e = new EditText(this);
        e.setText(value); e.setTextSize(16); e.setContentDescription(label);
        e.setInputType(InputType.TYPE_CLASS_TEXT | (many ? InputType.TYPE_TEXT_FLAG_MULTI_LINE : 0)); if (!many) e.setSingleLine(true);
        to.addView(e, Ui.gap(this, 0));
        return e;
    }
    private void form(String title, LinearLayout l, Runnable save) {
        ScrollView sc = new ScrollView(this); int p = Ui.dp(this, 22); l.setPadding(p, 0, p, 0); sc.addView(l);
        new AlertDialog.Builder(this).setTitle(title).setView(sc).setCancelable(false).setNegativeButton("닫기", null)
            .setPositiveButton("저장", (d, w) -> { save.run(); draw(); }).show();
    }
    private void editCard() {
        LinearLayout l = Ui.col(this);
        List<EditText> es = new ArrayList<>();
        for (String[] f : Card.FIELDS) es.add(field(l, f[1], s.get("card." + f[0], ""), false));
        EditText say = field(l, "명함과 같이 보낼 말", s.get("card.say", ReplyActivity.CARD_SAY), true);
        form("명함 내용", l, () -> {
            for (int i = 0; i < es.size(); i++) s.put("card." + Card.FIELDS[i][0], es.get(i).getText().toString().trim());
            s.put("card.say", say.getText().toString().trim());
        });
    }
    private void editText(int i) {
        LinearLayout l = Ui.col(this);
        EditText t = field(l, "단추 이름", s.textTitle(i), false), b = field(l, "보낼 글", s.textBody(i), true);
        form("안내 문구", l, () -> {
            String x = t.getText().toString().trim(), y = b.getText().toString().trim();
            if (x.isEmpty()) s.drop("text" + i + ".t"); else s.put("text" + i + ".t", x);
            if (y.isEmpty()) s.drop("text" + i + ".b"); else s.put("text" + i + ".b", y);
        });
    }

    private void paste() {
        ClipData d = ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE)).getPrimaryClip();
        String url = d == null || d.getItemCount() == 0 ? null : Rules.addressIn(String.valueOf(d.getItemAt(0).coerceToText(this)));
        if (url == null) { say("복사한 글에 전산 주소가 없어요. 전산에서 주소 복사를 누르고 다시 해 주세요"); return; }
        s.put("address", url); Notes.clear(this, Notes.ADDRESS); draw(); test();
    }
    private void test() {
        new Thread(() -> { String bad = Bank.test(this); if (bad == null) Bank.flush(this); runOnUiThread(() -> { say(bad == null ? "연결됐어요. 전산이 시험을 받았어요" : bad); draw(); }); }).start();
    }
    private void ask(int id, String... perms) {
        // 두 번 거절하면 안드로이드가 다시 묻지 않으므로 설정을 열어 준다
        boolean asked = s.on("asked" + id, false), again = false;
        for (String p : perms) again |= shouldShowRequestPermissionRationale(p);
        if (asked && !again) { say("권한에서 허용으로 바꿔 주세요"); settings(); return; }
        s.set("asked" + id, true); requestPermissions(perms, id);
    }
    @SuppressLint("BatteryLife")
    private void battery() { open(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); }
    private void settings() { open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }
    private void open(Intent i) { try { startActivity(i); } catch (Exception e) { say("휴대폰 설정에서 직접 열어 주세요"); } }
    private void say(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }

    @Override public void onRequestPermissionsResult(int id, String[] p, int[] r) { draw(); }
    @Override protected void onActivityResult(int id, int r, Intent d) {
        if (id != PHOTO || r != RESULT_OK || d == null || d.getData() == null) return;
        try { Card.take(this, d.getData()); draw(); } catch (Exception e) { say("그림을 읽지 못했어요. 다른 사진으로 해 주세요"); }
    }
}
