package com.gwangmun.helper;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** 새 버전이 있는지 하루에 한 번 우리 전산에서 확인한다. 보내는 것은 없다 */
final class Update {
    static final String PAGE = "https://cs.gwangmun.com/app/helper.apk";
    interface Net { String get() throws Exception; }
    static Net net = Update::http;
    private Update() {}

    static int mine(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode; } catch (Exception e) { return Integer.MAX_VALUE; }
    }
    static boolean waiting(Context c) { return Rules.newer(new Store(c).get("latest", ""), mine(c)); }

    /** 새로 물어봤으면 true */
    static boolean look(Context c, long now) {
        Store s = new Store(c);
        if (now - s.num("looked") < Store.DAY) return false;
        try { s.put("latest", net.get()); s.num("looked", now); return true; } catch (Exception e) { return false; }
    }

    private static String http() throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL("https://cs.gwangmun.com/app/helper.json").openConnection();
        try {
            h.setConnectTimeout(6000); h.setReadTimeout(8000); h.setUseCaches(false);
            if (h.getResponseCode() != 200) throw new java.io.IOException();
            try (InputStream in = h.getInputStream()) {
                ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[1024]; int n;
                while ((n = in.read(buf)) > 0 && b.size() < 5000) b.write(buf, 0, n);
                return new String(b.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally { h.disconnect(); }
    }
}
