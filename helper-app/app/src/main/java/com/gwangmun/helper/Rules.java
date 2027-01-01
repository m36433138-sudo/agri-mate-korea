package com.gwangmun.helper;

import java.util.regex.Pattern;

/** 화면·안드로이드와 상관없는 규칙 (시험: RulesTest) */
final class Rules {
    static final String BANK_NUMBER = "15882100";
    private static final Pattern CODE = Pattern.compile("인증|OTP|비밀번호|승인번호", Pattern.CASE_INSENSITIVE);
    private static final Pattern MOVE = Pattern.compile("(입금|출금)");
    private static final Pattern MONEY = Pattern.compile("[0-9]{1,3}(,[0-9]{3})+|[0-9]+ *원");
    private static final Pattern URL = Pattern.compile("https://[a-z0-9]+\\.supabase\\.co/functions/v1/deposit-sms\\?token=[A-Za-z0-9_-]{16,}");

    private Rules() {}

    static String digits(String s) { return s == null ? "" : s.replaceAll("[^0-9]", ""); }

    /** 1588-2100 이든 15882100 이든 +82 가 붙든 같은 번호로 본다 */
    static boolean isBankNumber(String from) {
        String d = digits(from);
        return d.equals(BANK_NUMBER) || d.equals("82" + BANK_NUMBER);
    }

    /** 메시지 알림의 제목: 번호이거나, 채팅+ 브랜드 이름(NH농협은행 …)이거나, 연락처에 저장한 농협 */
    static boolean isBankTitle(String title) {
        return isBankNumber(title) || (title != null && title.contains("농협"));
    }

    /** 입금·출금과 금액이 있는 글만. 인증번호 글은 어떤 경우에도 보내지 않는다 */
    static boolean isMoneyText(String text) {
        return text != null && !CODE.matcher(text).find() && MOVE.matcher(text).find() && MONEY.matcher(text).find();
    }

    /** 같은 문자가 일반 문자와 알림으로 두 번 잡혀도 한 번만 보내려고 비교하는 글 */
    static String key(String text) { return text.replace("[Web발신]", "").replaceAll("\\s+", ""); }

    /** 전산에서 복사한 글에서 받는 주소만 꺼낸다. 아니면 null */
    static String addressIn(String pasted) {
        if (pasted == null) return null;
        java.util.regex.Matcher m = URL.matcher(pasted.trim());
        return m.find() ? m.group() : null;
    }

    /** 문자를 받을 수 있는 휴대폰 번호만 (매장·대표 번호에는 묻지 않는다) */
    static String mobile(String number) {
        String d = digits(number);
        if (d.startsWith("82")) d = "0" + d.substring(2);
        return d.matches("01[016789][0-9]{7,8}") ? d : null;
    }

    static String pretty(String mobile) {
        int n = mobile.length();
        return n < 10 ? mobile : mobile.substring(0, 3) + "-" + mobile.substring(3, n - 4) + "-" + mobile.substring(n - 4);
    }

    /** days 일요일부터 일곱 자리, 시각은 HH:mm. 시작과 끝이 같으면 하루 종일, 끝이 이르면 밤을 넘긴다 */
    static boolean open(String days, String from, String to, int day, int minute) {
        int a = minutes(from), z = minutes(to);
        if (a < z || a == z) return days.charAt(day) == '1' && (a == z || (minute >= a && minute < z));
        return minute >= a ? days.charAt(day) == '1' : minute < z && days.charAt((day + 6) % 7) == '1';
    }
    static int minutes(String t) { return Integer.parseInt(t.substring(0, 2)) * 60 + Integer.parseInt(t.substring(3)); }

    /** 우리나라 통신사 문자 한 통(80바이트)에 들어가는지. 넘으면 긴 문자(MMS)로 보낸다 */
    static boolean isShort(String text) {
        int n = 0;
        for (int i = 0; i < text.length(); i++) n += text.charAt(i) < 128 ? 1 : 2;
        return n <= 80;
    }

    static boolean newer(String json, int mine) {
        try { return new org.json.JSONObject(json).getInt("code") > mine; } catch (org.json.JSONException e) { return false; }
    }
}
