package com.gwangmun.helper;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 이 휴대폰 안에만 두는 설정과 기록 */
final class Store {
    /** 처음 들어 있는 문구: 제목, 글, 명함도 같이 보내는지 */
    private static final String[][] TEXTS = {
        {"통화 고맙습니다", "안녕하세요, 방금 통화드린 {이름}입니다. 필요하신 것이 있으면 이 번호로 편하게 연락 주세요.", "1"},
        {"사진 부탁", "안녕하세요, {이름}입니다. 기계 명판(모델·제조번호)과 고장 난 곳 사진을 이 번호로 보내 주시면 부품을 빨리 찾아 드릴 수 있어요.", ""},
        {"못 받았어요", "안녕하세요, {이름}입니다. 전화를 못 받아 죄송합니다. 용건을 문자로 남겨 주시면 바로 연락드리겠습니다.", ""},
        {"오시는 길", "안녕하세요, {이름}입니다. 오시는 길 안내드려요.\n{주소}\n지도: {지도}", ""},
    };
    static final int MAX_TEXTS = 20;
    private static final int KEEP = 40;
    private final SharedPreferences p;

    Store(Context c) { p = c.getApplicationContext().getSharedPreferences("helper", Context.MODE_PRIVATE); }

    String get(String k, String d) { return p.getString(k, d); }
    void put(String k, String v) { p.edit().putString(k, v).commit(); }
    boolean on(String k, boolean d) { return p.getBoolean(k, d); }
    void set(String k, boolean v) { p.edit().putBoolean(k, v).commit(); }
    void drop(String k) { p.edit().remove(k).commit(); }
    String address() { return get("address", ""); }

    /** 문구 목록. {id, t 제목, b 글, card 명함도 같이} */
    List<JSONObject> texts() {
        if (p.contains("texts")) return list(arr("texts"));
        List<JSONObject> l = new ArrayList<>();
        // 1.0에서 고쳐 쓰던 글은 그대로 이어 받는다
        for (int i = 0; i < TEXTS.length; i++) try {
            l.add(new JSONObject().put("id", "t" + i).put("t", get("text" + i + ".t", TEXTS[i][0])).put("b", get("text" + i + ".b", TEXTS[i][1])).put("card", !TEXTS[i][2].isEmpty()));
        } catch (JSONException ignored) { }
        return l;
    }
    void texts(List<JSONObject> l) { put("texts", new JSONArray(l).toString()); }
    JSONObject text(String id) { for (JSONObject o : texts()) if (o.optString("id").equals(id)) return o; return null; }

    /** 통화 뒤(after)·부재중(missed)에 할 일: off 안 함, ask 물어보기, auto 자동 보내기 */
    String mode(String kind) { return get("mode." + kind, on("after".equals(kind) ? "call" : "call.missed", true) ? "ask" : "off"); }
    void mode(String kind, String v) { put("mode." + kind, v); }
    /** 그때 쓸 문구 번호. 지운 문구면 null */
    JSONObject chosen(String kind) { return text(get("text." + kind, "after".equals(kind) ? "t0" : "t2")); }

    /** {이름} {주소} {지도} 자리에 명함 내용을 넣는다 */
    String fill(String body) {
        String who = (get("card.company", "") + " " + get("card.name", "")).trim(), where = get("card.address", "");
        String t = who.isEmpty() ? body.replace("{이름}입니다. ", "").replace("{이름}", "") : body.replace("{이름}", who);
        if (where.isEmpty()) t = t.replaceAll("(?m)^.*\\{(주소|지도)\\}.*$\\n?", "");
        return t.replace("{주소}", where).replace("{지도}", "https://map.naver.com/p/search/" + android.net.Uri.encode(where)).trim();
    }
    /** 채울 것이 비어 있으면 무엇이 비었는지. 자동으로는 빈 글을 보내지 않는다 */
    String lacks(JSONObject t) {
        String b = t.optString("b");
        if ((b.contains("{주소}") || b.contains("{지도}")) && get("card.address", "").isEmpty()) return "명함에 주소를 적어 주세요";
        if (b.contains("{이름}") && (get("card.company", "") + get("card.name", "")).isEmpty()) return "명함에 회사나 이름을 적어 주세요";
        return fill(b).isEmpty() ? "보낼 글이 비어 있어요" : null;
    }

    /** 보내지 않을 번호. {m 번호, n 이름} */
    List<JSONObject> except() { return list(arr("except")); }
    boolean excepted(String mobile) { for (JSONObject o : except()) if (o.optString("m").equals(mobile)) return true; return false; }
    void except(String mobile, String name, boolean put) {
        List<JSONObject> l = new ArrayList<>();
        for (JSONObject o : except()) if (!o.optString("m").equals(mobile)) l.add(o);
        if (put) try { l.add(0, new JSONObject().put("m", mobile).put("n", name == null ? "" : name)); } catch (JSONException ignored) { }
        put("except", new JSONArray(l).toString());
    }

    /** 자동으로 보낼 요일(일요일부터 일곱 자리)과 시각 */
    String days() { return get("days", "1111111"); }
    boolean open(long now) {
        java.util.Calendar k = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Seoul")); k.setTimeInMillis(now);
        return Rules.open(days(), get("from", "08:00"), get("to", "21:00"), k.get(java.util.Calendar.DAY_OF_WEEK) - 1, k.get(java.util.Calendar.HOUR_OF_DAY) * 60 + k.get(java.util.Calendar.MINUTE));
    }

    /** 보낸 문자 기록, 최근 것부터. {id, at, m, n, t 문구 제목, kind after|missed|, auto, state wait|sent|fail|app, note} */
    List<JSONObject> sends() { synchronized (Store.class) { return list(arr("sends")); } }
    String sending(String mobile, String name, String title, String kind, boolean auto, String state, String note) {
        synchronized (Store.class) {
            String id = java.util.UUID.randomUUID().toString();
            List<JSONObject> l = sends();
            try {
                l.add(0, new JSONObject().put("id", id).put("at", System.currentTimeMillis()).put("m", mobile).put("n", name == null ? "" : name)
                    .put("t", title).put("kind", kind == null ? "" : kind).put("auto", auto).put("state", state).put("note", note));
            } catch (JSONException ignored) { }
            put("sends", new JSONArray(l.subList(0, Math.min(l.size(), 500))).toString());
            return id;
        }
    }
    JSONObject sent(String id, String state, String note) {
        synchronized (Store.class) {
            List<JSONObject> l = sends(); JSONObject hit = null;
            for (JSONObject o : l) if (o.optString("id").equals(id)) { hit = o; try { o.put("state", state).put("note", note); } catch (JSONException ignored) { } }
            if (hit != null) put("sends", new JSONArray(l).toString());
            return hit;
        }
    }
    int autoSince(long from) { int n = 0; for (JSONObject o : sends()) if (o.optBoolean("auto") && o.optLong("at") >= from) n++; return n; }

    private JSONArray arr(String k) {
        try { return new JSONArray(get(k, "[]")); } catch (JSONException e) { return new JSONArray(); }
    }
    private static List<JSONObject> list(JSONArray a) {
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null) out.add(o); }
        return out;
    }

    /** 최근 것부터. {id, at, text, state: wait|sent|fail, note} — 다 보낸 글은 첫 줄만 남긴다 */
    List<JSONObject> log() { synchronized (Store.class) { return list(arr("log")); } }

    List<JSONObject> waiting() {
        List<JSONObject> w = new ArrayList<>();
        for (JSONObject o : log()) if ("wait".equals(o.optString("state"))) w.add(0, o);
        return w;
    }

    /** 이미 잡은 글이면 false */
    boolean add(String text, long at) {
        synchronized (Store.class) {
            String key = Integer.toHexString(Rules.key(text).hashCode()) + ":" + Rules.key(text).length();
            List<JSONObject> l = log();
            for (JSONObject o : l) if (key.equals(o.optString("key")) && at - o.optLong("at") < 86_400_000L) return false;
            try {
                l.add(0, new JSONObject().put("id", java.util.UUID.randomUUID().toString()).put("key", key).put("at", at)
                    .put("text", text).put("state", "wait").put("note", "보내는 중"));
            } catch (JSONException e) { return false; }
            save(l);
            return true;
        }
    }

    void mark(String id, String state, String note) {
        synchronized (Store.class) {
            List<JSONObject> l = log();
            for (JSONObject o : l) if (id.equals(o.optString("id"))) {
                try {
                    o.put("state", state).put("note", note);
                    if ("sent".equals(state)) {
                        String t = o.optString("text").replace("[Web발신]", "").trim();
                        o.put("text", t.length() > 40 ? t.substring(0, 40).replace('\n', ' ') + "…" : t.replace('\n', ' '));
                    }
                } catch (JSONException ignored) { }
            }
            save(l);
        }
    }

    private void save(List<JSONObject> l) {
        JSONArray a = new JSONArray();
        int done = 0;
        // 아직 못 보낸 글은 개수와 상관없이 지우지 않는다
        for (JSONObject o : l) if ("wait".equals(o.optString("state")) || done++ < KEEP) a.put(o);
        put("log", a.toString());
    }

    /** 같은 번호에는 정한 날수 안에 다시 묻거나 보내지 않는다 (0 = 매번) */
    int gap() { return Integer.parseInt(get("gap", "1")); }
    boolean askedLately(String mobile, long now) { return now - p.getLong("asked." + mobile, 0) < gap() * DAY; }
    void answered(String mobile, long now) {
        SharedPreferences.Editor e = p.edit();
        for (String k : p.getAll().keySet()) if (k.startsWith("asked.") && now - p.getLong(k, 0) > 31 * DAY) e.remove(k);
        e.putLong("asked." + mobile, now).commit();
    }
    void forget(String mobile) { drop("asked." + mobile); }
    static final long DAY = 86_400_000L;
    long num(String k) { return p.getLong(k, 0); }
    void num(String k, long v) { p.edit().putLong(k, v).commit(); }
}
