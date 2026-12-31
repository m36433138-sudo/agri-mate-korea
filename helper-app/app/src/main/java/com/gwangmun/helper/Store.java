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
    static final String[][] TEXTS = {
        {"통화 고맙습니다", "안녕하세요, 방금 통화드린 {이름}입니다. 필요하신 것이 있으면 이 번호로 편하게 연락 주세요."},
        {"사진 부탁", "안녕하세요, {이름}입니다. 기계 명판(모델·제조번호)과 고장 난 곳 사진을 이 번호로 보내 주시면 부품을 빨리 찾아 드릴 수 있어요."},
        {"못 받았어요", "안녕하세요, {이름}입니다. 전화를 못 받아 죄송합니다. 용건을 문자로 남겨 주시면 바로 연락드리겠습니다."},
    };
    private static final int KEEP = 40;
    private final SharedPreferences p;

    Store(Context c) { p = c.getApplicationContext().getSharedPreferences("helper", Context.MODE_PRIVATE); }

    String get(String k, String d) { return p.getString(k, d); }
    void put(String k, String v) { p.edit().putString(k, v).commit(); }
    boolean on(String k, boolean d) { return p.getBoolean(k, d); }
    void set(String k, boolean v) { p.edit().putBoolean(k, v).commit(); }
    void drop(String k) { p.edit().remove(k).commit(); }
    String address() { return get("address", ""); }

    String textTitle(int i) { return get("text" + i + ".t", TEXTS[i][0]); }
    String textBody(int i) { return get("text" + i + ".b", TEXTS[i][1]); }
    /** {이름} 자리에 명함의 회사와 이름을 넣는다 */
    String fill(String body) {
        String who = (get("card.company", "") + " " + get("card.name", "")).trim();
        return who.isEmpty() ? body.replace("{이름}입니다. ", "").replace("{이름}", "") : body.replace("{이름}", who);
    }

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

    /** 명함이나 문구를 보내러 간 번호는 그날 다시 묻지 않는다 */
    boolean askedLately(String mobile, long now) { return now - p.getLong("asked." + mobile, 0) < p.getLong("askGap", 86_400_000L); }
    void answered(String mobile, long now) {
        SharedPreferences.Editor e = p.edit();
        for (String k : p.getAll().keySet()) if (k.startsWith("asked.") && now - p.getLong(k, 0) > 86_400_000L) e.remove(k);
        e.putLong("asked." + mobile, now).commit();
    }
    long num(String k) { return p.getLong(k, 0); }
    void num(String k, long v) { p.edit().putLong(k, v).commit(); }
}
