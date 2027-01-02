package com.gwangmun.helper;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** 잡은 농협 문자를 전산으로 보낸다. 못 보내면 남겨 두고 인터넷이 될 때 다시 보낸다 */
final class Bank {
    static final int JOB = 71, WATCH = 72;
    private static final Object LOCK = new Object();
    interface Net { int post(String url, String json, StringBuilder answer) throws Exception; }
    static Net net = Bank::http;

    private Bank() {}

    /** 받자마자 부른다. 화면을 멈추지 않게 다른 실에서 */
    static boolean caught(Context c, String text) {
        Store s = new Store(c);
        if (s.address().isEmpty() || !s.on("bank", true) || !Rules.isMoneyText(text)) return false;
        boolean any = false;
        for (String t : Rules.pieces(text)) any |= s.add(t, System.currentTimeMillis());
        if (!any) return false;
        schedule(c);
        return true;
    }

    /** 다 보냈으면 true. 주소가 틀리면 다시 해도 소용없어 멈추고 알린다 */
    static boolean flush(Context c) {
        synchronized (LOCK) {
            Store s = new Store(c);
            for (JSONObject o : s.waiting()) {
                String id = o.optString("id");
                StringBuilder answer = new StringBuilder();
                int code;
                try {
                    code = net.post(s.address(), new JSONObject().put("text", o.optString("text")).toString(), answer);
                } catch (Exception e) {
                    s.mark(id, "wait", "인터넷이 안 돼서 기다리는 중");
                    return false;
                }
                if (code / 100 == 2) {
                    String why = "";
                    try {
                        JSONObject a = new JSONObject(answer.toString());
                        why = a.optBoolean("saved") ? "전산에 저장됨" : a.optString("reason", "전산이 받음");
                    } catch (Exception ignored) { }
                    s.mark(id, "sent", why.isEmpty() ? "전산이 받음" : why);
                } else if (code == 401 || code == 403) {
                    s.mark(id, "wait", "주소가 바뀌었어요. 받는 주소를 다시 넣어 주세요");
                    Notes.badAddress(c);
                    return true;
                } else if (code >= 500 || code == 429 || code == 408) {
                    s.mark(id, "wait", "전산이 잠깐 못 받음 (" + code + "). 다시 보낼게요");
                    return false;
                } else s.mark(id, "fail", "전산이 받지 않음 (" + code + ")");
            }
            return true;
        }
    }

    /** 알림을 놓쳐도(대화창을 열어 둔 때 등) 15분마다 보관함을 본다 */
    static void watch(Context c) {
        if (new Store(c).address().isEmpty()) return;
        JobScheduler j = c.getSystemService(JobScheduler.class);
        if (j.getPendingJob(WATCH) == null) j.schedule(new JobInfo.Builder(WATCH, new ComponentName(c, SendJob.class)).setPeriodic(15 * 60_000L).setPersisted(true).build());
    }

    static void schedule(Context c) {
        c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(JOB, new ComponentName(c, SendJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
    }

    /** 「연결 시험」 — 되면 null, 안 되면 이유 */
    static String test(Context c) {
        StringBuilder a = new StringBuilder();
        try {
            int code = net.post(new Store(c).address(), new JSONObject().put("text", "[연결 시험] 광문 도우미 앱").toString(), a);
            return code / 100 == 2 ? null : code == 401 ? "주소가 맞지 않아요. 전산에서 다시 복사해 주세요" : "전산이 받지 않았어요 (" + code + ")";
        } catch (Exception e) { return "인터넷 연결을 확인해 주세요"; }
    }

    private static int http(String url, String json, StringBuilder answer) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        try {
            h.setConnectTimeout(6000); h.setReadTimeout(12000); h.setRequestMethod("POST"); h.setDoOutput(true);
            h.setInstanceFollowRedirects(false);
            h.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStream o = h.getOutputStream()) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
            int code = h.getResponseCode();
            try (InputStream in = code >= 400 ? h.getErrorStream() : h.getInputStream()) {
                if (in != null) {
                    ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[2048]; int n;
                    while ((n = in.read(buf)) > 0 && b.size() < 20_000) b.write(buf, 0, n);
                    answer.append(new String(b.toByteArray(), StandardCharsets.UTF_8));
                }
            }
            return code;
        } finally { h.disconnect(); }
    }
}
