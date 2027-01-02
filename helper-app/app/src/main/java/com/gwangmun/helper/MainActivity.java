package com.gwangmun.helper;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.TimePickerDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.CallLog;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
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
import java.util.Calendar;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final int PHOTO = 5;
    private static final String[] DAYS = {"일", "월", "화", "수", "목", "금", "토"};
    private Store s;
    private LinearLayout page;
    private ScrollView sc;
    /** 지금 화면: home, set, texts, log, except, card, bank */
    String at = "home";

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        s = new Store(this);
        if (b != null) at = b.getString("at", "home");
        sc = new ScrollView(this);
        sc.setBackgroundColor(0xFFF2F4F7); sc.setFillViewport(true); sc.setId(View.generateViewId());
        page = Ui.col(this);
        int p = Ui.dp(this, 16); page.setPadding(p, p, p, Ui.dp(this, 32));
        sc.addView(page);
        setContentView(sc);
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putString("at", at); }
    @Override public void onBackPressed() { if (at.equals("home")) super.onBackPressed(); else go("home"); }
    void go(String to) { at = to; draw(); sc.scrollTo(0, 0); }

    @Override protected void onResume() {
        super.onResume();
        new Thread(() -> {
            boolean again = Update.look(this, System.currentTimeMillis());
            if (Inbox.allowed(this)) { Inbox.scan(this, System.currentTimeMillis()); again = true; }
            if (!s.address().isEmpty() && !s.waiting().isEmpty()) { Bank.flush(this); again = true; }
            if (again) runOnUiThread(this::draw);
        }).start();
        Bank.watch(this);
        // 앱을 새로 깔면 알림 읽기가 켜져 있어도 끊긴 채일 때가 있다
        if (listens()) try { android.service.notification.NotificationListenerService.requestRebind(new ComponentName(this, BankNotifications.class)); } catch (RuntimeException ignored) { }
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
        switch (at) {
            case "set": head("콜백 설정"); callback(); when(); break;
            case "texts": head("메시지 관리"); texts(); break;
            case "log": head("발송현황"); log(); break;
            case "except": head("제외 번호"); except(); break;
            case "card": head("내 명함"); myCard(); break;
            case "bank": head("농협 문자 → 전산"); bank(); break;
            default: home();
        }
    }

    private void head(String title) {
        LinearLayout r = new LinearLayout(this); r.setGravity(Gravity.CENTER_VERTICAL);
        ImageView back = new ImageView(this); back.setImageResource(R.drawable.ic_back); back.setColorFilter(Ui.INK); back.setContentDescription("뒤로");
        int q = Ui.dp(this, 12); back.setPadding(q, q, q, q); back.setOnClickListener(v -> go("home"));
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(Ui.dp(this, 48), Ui.dp(this, 48)); bp.leftMargin = -Ui.dp(this, 10); r.addView(back, bp);
        r.addView(Ui.text(this, title, 22, Ui.INK, true));
        page.addView(r);
    }

    private boolean calls() { return has(Manifest.permission.READ_CALL_LOG) && has(Manifest.permission.READ_PHONE_STATE); }

    private void home() {
        page.addView(Ui.text(this, "광문 도우미", 26, Ui.INK, true));
        if (Update.waiting(this)) {
            LinearLayout l = card("새 버전이 나왔어요", "받아서 그대로 덮어 설치하면 돼요. 문구와 설정은 남아 있어요.");
            l.addView(Ui.button(this, "새 버전 받기", true, v -> open(new Intent(Intent.ACTION_VIEW, Uri.parse(Update.PAGE)))), Ui.gap(this, 10));
        }
        if (!calls() || !canNotify() || !Sender.can(this) || !free()) {
            LinearLayout l = card("처음 한 번만 허용해 주세요", "통화 기록과 번호는 이 휴대폰 밖으로 나가지 않아요.");
            step(l, calls(), "통화가 끝난 것을 알 수 있어요", "전화·통화 기록 허용", v -> ask(2, Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG));
            step(l, canNotify(), "알림을 띄울 수 있어요", "알림 허용", v -> ask(3, Manifest.permission.POST_NOTIFICATIONS));
            step(l, Sender.can(this), "앱에서 바로 보낼 수 있어요", "문자 보내기 허용", v -> ask(4, Manifest.permission.SEND_SMS));
            step(l, free(), "배터리 때문에 멈추지 않아요", "배터리 제한 풀기", v -> battery());
            l.addView(Ui.text(this, "「제한된 설정」이라고 막히면: 휴대폰 설정 → 애플리케이션 → 광문 도우미 → 오른쪽 위 ⋮ → 「제한된 설정 허용」을 누른 뒤 다시 해 주세요.", 13, Ui.SOFT, false), Ui.gap(this, 12));
            l.addView(Ui.button(this, "앱 설정 열기", false, v -> settings()), Ui.gap(this, 8));
        }

        LinearLayout l = card("이번 달 보낸 문자", null);
        long from = month(); int after = 0, missed = 0, all = 0;
        for (JSONObject o : s.sends()) if (o.optLong("at") >= from && "sent".equals(o.optString("state"))) {
            all++; if ("missed".equals(o.optString("kind"))) missed++; else if ("after".equals(o.optString("kind"))) after++;
        }
        LinearLayout r = Ui.row(this, count(R.drawable.ic_phone, 0xFF43A047, "통화 뒤", after), count(R.drawable.ic_phone, 0xFFE05656, "부재중", missed), count(R.drawable.ic_list, 0xFF2A93D5, "전체", all));
        r.setOnClickListener(v -> go("log")); l.addView(r, Ui.gap(this, 14));
        LinearLayout now = Ui.col(this); int p = Ui.dp(this, 12); now.setPadding(p, p, p, p); now.setBackground(Ui.box(this, 0xFFF7F8FA, 0xFFE3E7EC, 12));
        now.addView(Ui.text(this, "통화 뒤: " + say1("after"), 14, Ui.INK, false));
        now.addView(Ui.text(this, "부재중: " + say1("missed"), 14, Ui.INK, false), Ui.gap(this, 4));
        now.setOnClickListener(v -> go("set")); l.addView(now, Ui.gap(this, 14));
        l.addView(Ui.button(this, "콜백 설정", true, v -> go("set")), Ui.gap(this, 10));

        LinearLayout m = card("메뉴", null);
        m.addView(Ui.row(this, tile(R.drawable.ic_edit, 0xFFF2A900, "메시지 관리", "texts"), tile(R.drawable.ic_list, 0xFF2A93D5, "발송현황", "log"), tile(R.drawable.ic_card, 0xFF17A673, "내 명함", "card")), Ui.gap(this, 14));
        m.addView(Ui.row(this, tile(R.drawable.ic_clock, 0xFF6A5AE0, "요일·시간", "set"), tile(R.drawable.ic_block, 0xFFE05656, "제외 번호", "except"), tile(R.drawable.ic_bank, 0xFF1E7A46, "농협 문자", "bank")), Ui.gap(this, 16));
        page.addView(Ui.text(this, "버전 " + version(), 12, Ui.SOFT, false), Ui.gap(this, 14));
    }
    private String version() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; } }
    private String say1(String kind) {
        String m = s.mode(kind); JSONObject t = s.chosen(kind);
        if ("off".equals(m)) return "안 함";
        if ("ask".equals(m) || t == null) return "물어보고 보내기";
        String bad = s.lacks(t);
        return bad != null ? "자동 (지금은 물어봐요: " + bad + ")" : "자동 · " + t.optString("t");
    }
    private View count(int icon, int color, String name, int n) {
        LinearLayout l = Ui.col(this); l.setGravity(Gravity.CENTER_HORIZONTAL);
        l.addView(Ui.icon(this, icon, color, 48));
        TextView a = Ui.text(this, name, 14, Ui.SOFT, false), b = Ui.text(this, n + "건", 20, Ui.INK, true); a.setGravity(Gravity.CENTER); b.setGravity(Gravity.CENTER);
        l.addView(a, Ui.gap(this, 6)); l.addView(b);
        return l;
    }
    private View tile(int icon, int color, String name, String to) {
        LinearLayout l = Ui.col(this); l.setGravity(Gravity.CENTER_HORIZONTAL);
        l.addView(Ui.icon(this, icon, color, 54));
        TextView a = Ui.text(this, name, 14, Ui.INK, false); a.setGravity(Gravity.CENTER); l.addView(a, Ui.gap(this, 6));
        l.setOnClickListener(v -> go(to)); l.setContentDescription(name);
        return l;
    }
    private static Calendar today() {
        Calendar k = Calendar.getInstance(); k.set(Calendar.HOUR_OF_DAY, 0); k.set(Calendar.MINUTE, 0); k.set(Calendar.SECOND, 0); k.set(Calendar.MILLISECOND, 0); return k;
    }
    private static long month() { Calendar k = today(); k.set(Calendar.DAY_OF_MONTH, 1); return k.getTimeInMillis(); }

    // ---- 콜백 설정
    private void callback() {
        modeCard("통화가 끝나면", "after"); modeCard("전화를 못 받으면", "missed");
        LinearLayout l = card("누구에게", null);
        toggle(l, "연락처에 없는 번호만", "call.newOnly", true);
        toggle(l, "내가 건 전화도", "call.out", false);
        l.addView(Ui.button(this, "제외 번호 " + s.except().size() + "개", false, v -> go("except")), Ui.gap(this, 8));
    }
    private void modeCard(String title, String kind) {
        LinearLayout l = card(title, null);
        String m = s.mode(kind);
        l.addView(Ui.row(this, Ui.chip(this, "안 함", "off".equals(m), v -> mode(kind, "off")), Ui.chip(this, "물어보기", "ask".equals(m), v -> mode(kind, "ask")), Ui.chip(this, "자동 보내기", "auto".equals(m), v -> auto(kind))), Ui.gap(this, 10));
        l.addView(Ui.text(this, "off".equals(m) ? "아무것도 하지 않아요." : "ask".equals(m) ? "알림이 떠요. 눌러서 문구를 고르고 보내요." : "사람이 누르지 않아도 아래 문구가 바로 나가요.", 14, Ui.SOFT, false), Ui.gap(this, 8));
        if ("off".equals(m)) return;
        JSONObject t = s.chosen(kind);
        LinearLayout b = Ui.col(this); int p = Ui.dp(this, 12); b.setPadding(p, p, p, p);
        b.setBackground(Ui.box(this, "after".equals(kind) ? 0xFFF0F7EA : 0xFFFFF4F4, 0, 12));
        b.addView(Ui.text(this, (t == null ? "문구를 골라 주세요" : t.optString("t") + (t.optBoolean("card") ? " + 명함" : "")) + "   바꾸기", 15, Ui.INK, true));
        if (t != null) b.addView(Ui.text(this, s.fill(t.optString("b")), 14, Ui.SOFT, false), Ui.gap(this, 2));
        b.setOnClickListener(v -> pick(kind)); l.addView(b, Ui.gap(this, 10));
        if (!"auto".equals(m)) return;
        String bad = t == null ? "문구를 골라 주세요" : s.lacks(t);
        if (bad != null) l.addView(Ui.text(this, bad + ". 그때까지는 물어보기만 해요.", 14, Ui.RED, true), Ui.gap(this, 8));
        else if (t.optBoolean("card") && !Card.ready(this)) l.addView(Ui.text(this, "명함이 아직 없어 글만 가요.", 14, 0xFFB26A00, true), Ui.gap(this, 8));
        if (!Sender.can(this)) l.addView(Ui.button(this, "문자 보내기 허용", true, v -> ask(4, Manifest.permission.SEND_SMS)), Ui.gap(this, 8));
    }
    private void mode(String kind, String v) { s.mode(kind, v); draw(); }
    private void auto(String kind) {
        if ("auto".equals(s.mode(kind))) return;
        new AlertDialog.Builder(this).setTitle("자동으로 보낼까요?")
            .setMessage(("after".equals(kind) ? "통화가 끝나면" : "전화를 못 받으면") + " 확인 없이 바로 문자가 나가요. 나간 문자는 되돌릴 수 없어요.\n\n문자 요금은 쓰고 계신 통신 요금제를 따라요. 할인·판매 같은 광고 글은 넣지 마세요.")
            .setNegativeButton("그만두기", null).setPositiveButton("자동으로 보내기", (d, w) -> { mode(kind, "auto"); if (!Sender.can(this)) ask(4, Manifest.permission.SEND_SMS); }).show();
    }
    private void pick(String kind) {
        List<JSONObject> l = s.texts(); String[] n = new String[l.size()];
        for (int i = 0; i < n.length; i++) n[i] = l.get(i).optString("t");
        new AlertDialog.Builder(this).setTitle("어떤 문구로 보낼까요?").setItems(n, (d, i) -> { s.put("text." + kind, l.get(i).optString("id")); draw(); }).setNegativeButton("닫기", null).show();
    }

    private void when() {
        LinearLayout l = card("자동으로 보낼 요일과 시간", "이 시간이 아니면 자동으로 보내지 않고 물어보기만 해요.");
        View[] ds = new View[7]; String on = s.days();
        for (int i = 0; i < 7; i++) { int k = i; ds[i] = Ui.chip(this, DAYS[i], on.charAt(i) == '1', v -> { char[] c = s.days().toCharArray(); c[k] = c[k] == '1' ? '0' : '1'; s.put("days", new String(c)); draw(); }); }
        l.addView(Ui.row(this, ds), Ui.gap(this, 10));
        String a = s.get("from", "08:00"), z = s.get("to", "21:00");
        l.addView(Ui.row(this, Ui.button(this, a + " 부터", false, v -> clock("from", a)), Ui.button(this, z + " 까지", false, v -> clock("to", z))), Ui.gap(this, 10));
        if (a.equals(z)) l.addView(Ui.text(this, "시작과 끝이 같아서 하루 종일 보내요.", 14, Ui.SOFT, false), Ui.gap(this, 6));
        LinearLayout g = card("같은 번호에 다시 보내기", "한 번 보낸 번호에는 이 기간 동안 묻지도 보내지도 않아요.");
        String[] n = {"매번", "1일", "1주", "15일", "1개월"}; int[] d = {0, 1, 7, 15, 30}; View[] gs = new View[5];
        for (int i = 0; i < 5; i++) { int k = d[i]; gs[i] = Ui.chip(this, n[i], s.gap() == k, v -> { s.put("gap", String.valueOf(k)); draw(); }); }
        g.addView(Ui.row(this, gs), Ui.gap(this, 10));
    }
    private void clock(String key, String now) {
        int t = Rules.minutes(now);
        new TimePickerDialog(this, (v, h, m) -> { s.put(key, String.format(Locale.US, "%02d:%02d", h, m)); draw(); }, t / 60, t % 60, true).show();
    }

    // ---- 제외 번호
    private void except() {
        LinearLayout l = card("묻지도 보내지도 않을 번호", "가족, 직원, 거래처처럼 안내 문자가 가면 안 되는 번호를 넣어 두세요.");
        l.addView(Ui.row(this, Ui.button(this, "최근 통화에서", true, v -> recent()), Ui.button(this, "번호 적기", false, v -> typed())), Ui.gap(this, 10));
        if (s.except().isEmpty()) l.addView(Ui.text(this, "아직 없어요.", 14, Ui.SOFT, false), Ui.gap(this, 12));
        for (JSONObject o : s.except()) {
            LinearLayout r = new LinearLayout(this); r.setGravity(Gravity.CENTER_VERTICAL);
            String n = o.optString("n"), m = o.optString("m");
            r.addView(Ui.text(this, (n.isEmpty() ? "" : n + "\n") + Rules.pretty(m), 15, Ui.INK, false), new LinearLayout.LayoutParams(0, -2, 1));
            r.addView(Ui.button(this, "빼기", false, v -> { s.except(m, null, false); draw(); }));
            l.addView(r, Ui.gap(this, 10));
        }
    }
    private void typed() {
        LinearLayout l = Ui.col(this);
        EditText n = field(l, "이름 (안 적어도 돼요)", "", false), m = field(l, "휴대폰 번호", "", false); m.setInputType(InputType.TYPE_CLASS_PHONE);
        form("제외 번호 넣기", l, () -> {
            String x = Rules.mobile(m.getText().toString());
            if (x == null) say("휴대폰 번호를 확인해 주세요"); else s.except(x, n.getText().toString().trim(), true);
        });
    }
    private void recent() {
        if (!has(Manifest.permission.READ_CALL_LOG)) { ask(2, Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG); return; }
        LinkedHashMap<String, String> found = new LinkedHashMap<>();
        try (Cursor u = getContentResolver().query(CallLog.Calls.CONTENT_URI, new String[]{CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME}, null, null, CallLog.Calls.DATE + " DESC")) {
            while (u != null && u.moveToNext() && found.size() < 30) { String m = Rules.mobile(u.getString(0)); if (m != null && !s.excepted(m) && !found.containsKey(m)) found.put(m, u.getString(1) == null ? "" : u.getString(1)); }
        } catch (Exception e) { say("통화 기록을 읽지 못했어요"); return; }
        if (found.isEmpty()) { say("최근 통화가 없어요"); return; }
        String[] ms = found.keySet().toArray(new String[0]), show = new String[ms.length]; boolean[] on = new boolean[ms.length];
        for (int i = 0; i < ms.length; i++) show[i] = (found.get(ms[i]).isEmpty() ? "" : found.get(ms[i]) + "  ") + Rules.pretty(ms[i]);
        new AlertDialog.Builder(this).setTitle("뺄 번호를 고르세요").setMultiChoiceItems(show, on, (d, i, v) -> on[i] = v).setNegativeButton("닫기", null)
            .setPositiveButton("넣기", (d, w) -> { for (int i = ms.length - 1; i >= 0; i--) if (on[i]) s.except(ms[i], found.get(ms[i]), true); draw(); }).show();
    }

    // ---- 발송현황
    private void log() {
        List<JSONObject> all = s.sends();
        Calendar k = today(); long day = k.getTimeInMillis();
        k.add(Calendar.DAY_OF_MONTH, -((k.get(Calendar.DAY_OF_WEEK) + 5) % 7)); long week = k.getTimeInMillis(), month = month();
        int d = 0, w = 0, m = 0;
        for (JSONObject o : all) if ("sent".equals(o.optString("state"))) { long t = o.optLong("at"); if (t >= day) d++; if (t >= week) w++; if (t >= month) m++; }
        LinearLayout l = card("보낸 문자", null);
        l.addView(Ui.row(this, number("오늘", d, Ui.BLUE), number("이번 주", w, 0xFF5B4BC4), number("이번 달", m, Ui.RED)), Ui.gap(this, 12));
        LinearLayout b = card("기록", "이 휴대폰에만 남아요. 메시지 앱으로 연 것은 보냈는지 알 수 없어 위 숫자에 넣지 않아요.");
        if (all.isEmpty()) b.addView(Ui.text(this, "아직 보낸 문자가 없어요.", 14, Ui.SOFT, false), Ui.gap(this, 12));
        SimpleDateFormat f = new SimpleDateFormat("M/d HH:mm", Locale.KOREA);
        for (JSONObject o : all.subList(0, Math.min(100, all.size()))) {
            String st = o.optString("state"), n = o.optString("n"), kind = o.optString("kind");
            b.addView(Ui.text(this, (n.isEmpty() ? "" : n + " · ") + Rules.pretty(o.optString("m")), 15, Ui.INK, true), Ui.gap(this, 14));
            b.addView(Ui.text(this, f.format(new Date(o.optLong("at"))) + " · " + ("missed".equals(kind) ? "부재중" : "통화 뒤") + (o.optBoolean("auto") ? " 자동" : "") + " · " + o.optString("t"), 13, Ui.SOFT, false));
            b.addView(Ui.text(this, o.optString("note"), 13, "sent".equals(st) ? Ui.GREEN : "fail".equals(st) ? Ui.RED : 0xFFB26A00, true));
        }
    }
    private View number(String name, int n, int color) {
        LinearLayout l = Ui.col(this); int p = Ui.dp(this, 10); l.setPadding(p, p, p, p); l.setBackground(Ui.box(this, 0xFFF7F8FA, 0xFFE3E7EC, 12));
        TextView a = Ui.text(this, name, 13, Ui.SOFT, false), b = Ui.text(this, n + "건", 20, color, true); a.setGravity(Gravity.CENTER); b.setGravity(Gravity.CENTER); l.addView(a); l.addView(b);
        return l;
    }

    private void bank() {
        LinearLayout l = card("통장 문자를 전산으로", "통장 문자가 오는 휴대폰에서만 켜세요. 농협(1588-2100)의 입금·출금 글만 읽어서 보내고, 다른 사람의 글과 인증번호는 보내지 않아요.");
        boolean set = !s.address().isEmpty();
        step(l, set, "받는 주소를 넣었어요", "1. 전산에서 복사한 주소 붙여넣기", v -> paste());
        if (!set) {
            l.addView(Ui.text(this, "전산 → 미수금 관리 → 입금 확인의 설정 단추 → 「1. 받는 주소」 옆 복사를 누르고 오세요.", 14, Ui.SOFT, false), Ui.gap(this, 6));
            return;
        }
        step(l, has(Manifest.permission.RECEIVE_SMS) && Inbox.allowed(this), "농협 문자를 읽을 수 있어요", "2. 문자 권한 허용", v -> ask(8, Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS));
        step(l, listens(), "채팅+가 오면 바로 알아채요", "3. 메시지 알림 읽기 허용 (채팅+)", v -> open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
        step(l, free(), "배터리 때문에 멈추지 않아요", "4. 배터리 제한 풀기", v -> battery());
        LinearLayout row = new LinearLayout(this);
        LinearLayout.LayoutParams a = new LinearLayout.LayoutParams(0, -2, 1), z = new LinearLayout.LayoutParams(0, -2, 1);
        z.leftMargin = Ui.dp(this, 8);
        row.addView(Ui.button(this, "연결 시험", false, v -> test()), a);
        row.addView(Ui.button(this, "주소 바꾸기", false, v -> paste()), z);
        l.addView(row, Ui.gap(this, 14));

        l.addView(Ui.text(this, "보낸 기록", 15, Ui.INK, true), Ui.gap(this, 16));
        if (!s.get("scan.note", "").isEmpty()) l.addView(Ui.text(this, "마지막 확인 " + s.get("scan.note", ""), 13, Ui.SOFT, false), Ui.gap(this, 4));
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

    private void myCard() {
        LinearLayout l = card("보낼 명함", null);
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
        LinearLayout l = card("안내 문구", "누르면 고칠 수 있어요. {이름}에는 명함의 회사와 이름이, {주소}와 {지도}에는 명함의 주소와 지도 링크가 들어가요.");
        List<JSONObject> all = s.texts();
        for (JSONObject t : all) {
            LinearLayout r = Ui.col(this);
            int p = Ui.dp(this, 12); r.setPadding(p, p, p, p); r.setBackground(Ui.box(this, 0xFFF7F8FA, 0xFFE3E7EC, 12));
            r.addView(Ui.text(this, t.optString("t") + (t.optBoolean("card") ? " + 명함" : ""), 15, Ui.INK, true));
            String bad = s.lacks(t), body = s.fill(t.optString("b"));
            r.addView(Ui.text(this, body, 14, Ui.SOFT, false), Ui.gap(this, 2));
            r.addView(Ui.text(this, bad != null ? bad : t.optBoolean("card") ? "그림 문자(MMS)" : Rules.isShort(body) ? "짧은 문자(SMS)" : "긴 문자(MMS)", 12, bad != null ? Ui.RED : Ui.BLUE, true), Ui.gap(this, 4));
            r.setOnClickListener(v -> editText(t));
            l.addView(r, Ui.gap(this, 8));
        }
        if (all.size() < Store.MAX_TEXTS) l.addView(Ui.button(this, "문구 더 만들기", true, v -> editText(null)), Ui.gap(this, 12));
    }

    private EditText field(LinearLayout to, String label, String value, boolean many) {
        to.addView(Ui.text(this, label, 13, Ui.SOFT, false), Ui.gap(this, 10));
        EditText e = new EditText(this);
        e.setText(value); e.setTextSize(16); e.setContentDescription(label);
        e.setInputType(InputType.TYPE_CLASS_TEXT | (many ? InputType.TYPE_TEXT_FLAG_MULTI_LINE : 0)); if (!many) e.setSingleLine(true);
        to.addView(e, Ui.gap(this, 0));
        return e;
    }
    private AlertDialog.Builder form(String title, LinearLayout l, Runnable save, boolean show) {
        ScrollView v = new ScrollView(this); int p = Ui.dp(this, 22); l.setPadding(p, 0, p, 0); v.addView(l);
        AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle(title).setView(v).setCancelable(false).setNegativeButton("닫기", null)
            .setPositiveButton("저장", (d, w) -> { save.run(); draw(); });
        if (show) b.show();
        return b;
    }
    private void form(String title, LinearLayout l, Runnable save) { form(title, l, save, true); }
    private void editCard() {
        LinearLayout l = Ui.col(this);
        List<EditText> es = new ArrayList<>();
        for (String[] f : Card.FIELDS) es.add(field(l, f[1], s.get("card." + f[0], ""), false));
        form("명함 내용", l, () -> {
            for (int i = 0; i < es.size(); i++) s.put("card." + Card.FIELDS[i][0], es.get(i).getText().toString().trim());
        });
    }
    private void editText(JSONObject old) {
        LinearLayout l = Ui.col(this);
        EditText t = field(l, "문구 이름", old == null ? "" : old.optString("t"), false), b = field(l, "보낼 글", old == null ? "" : old.optString("b"), true);
        Switch w = new Switch(this); w.setText("명함 그림도 같이 보내기"); w.setTextSize(15); w.setMinHeight(Ui.dp(this, 48)); w.setChecked(old != null && old.optBoolean("card")); l.addView(w, Ui.gap(this, 6));
        AlertDialog.Builder f = form(old == null ? "새 문구" : "문구 고치기", l, () -> {
            String x = t.getText().toString().trim(), y = b.getText().toString().trim();
            if (y.isEmpty()) { say("보낼 글을 적어 주세요. 저장하지 않았어요"); return; }
            keep(old == null ? null : old.optString("id"), x.isEmpty() ? (y.length() > 10 ? y.substring(0, 10) : y) : x, y, w.isChecked());
        }, false);
        if (old != null && s.texts().size() > 1) f.setNeutralButton("지우기", (d, i) -> new AlertDialog.Builder(this).setMessage("「" + old.optString("t") + "」 문구를 지울까요?")
            .setNegativeButton("아니요", null).setPositiveButton("지우기", (e, j) -> { remove(old.optString("id")); draw(); }).show());
        f.show();
    }
    void keep(String id, String t, String b, boolean card) {
        List<JSONObject> l = s.texts();
        try {
            JSONObject n = new JSONObject().put("id", id == null ? java.util.UUID.randomUUID().toString() : id).put("t", t).put("b", b).put("card", card);
            int at = -1; for (int i = 0; i < l.size(); i++) if (l.get(i).optString("id").equals(id)) at = i;
            if (at < 0) l.add(n); else l.set(at, n);
        } catch (org.json.JSONException e) { return; }
        s.texts(l);
    }
    void remove(String id) { List<JSONObject> l = s.texts(); l.removeIf(o -> o.optString("id").equals(id)); s.texts(l); }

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
