package com.gwangmun.helper;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/** 긴 글이나 명함 그림을 담은 문자(MMS) 한 통을 통신 규격(M-Send.req, WSP)에 맞춰 만든다 */
final class Mms {
    private Mms() {}

    static byte[] make(String id, String mobile, String text, byte[] jpeg, long now) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        b(o, 0x8C, 0x80);                                   // 보내는 글
        b(o, 0x98); str(o, id);                             // 일련번호
        b(o, 0x8D, 0x92);                                   // 규격 1.2
        long s = now / 1000;
        b(o, 0x85, 4, (int) (s >> 24), (int) (s >> 16), (int) (s >> 8), (int) s);
        b(o, 0x89, 0x01, 0x81);                             // 보내는 번호는 통신사가 채운다
        b(o, 0x97); str(o, mobile + "/TYPE=PLMN");
        b(o, 0x8A, 0x80, 0x8F, 0x81, 0x86, 0x81, 0x90, 0x81); // 개인 글, 보통, 받았는지·읽었는지 묻지 않음
        ByteArrayOutputStream t = new ByteArrayOutputStream();
        b(t, 0xB3, 0x8A); str(t, "<smil>"); b(t, 0x89); str(t, "application/smil");
        b(o, 0x84); len(o, t.size()); all(o, t.toByteArray());

        boolean words = !text.isEmpty();
        var(o, 1 + (words ? 1 : 0) + (jpeg != null ? 1 : 0));
        String smil = "<smil><head><layout><root-layout/><region id=\"Image\" top=\"0\" left=\"0\" height=\"60%\" width=\"100%\" fit=\"meet\"/><region id=\"Text\" top=\"60%\" left=\"0\" height=\"40%\" width=\"100%\" fit=\"scroll\"/></layout></head><body><par dur=\"5000ms\">"
            + (jpeg != null ? "<img src=\"card.jpg\" region=\"Image\"/>" : "") + (words ? "<text src=\"text.txt\" region=\"Text\"/>" : "") + "</par></body></smil>";
        part(o, "application/smil", -1, false, "smil", "smil.xml", smil.getBytes(StandardCharsets.UTF_8));
        if (jpeg != null) part(o, null, 0x9E, false, "card", "card.jpg", jpeg);
        if (words) part(o, null, 0x83, true, "text", "text.txt", text.getBytes(StandardCharsets.UTF_8));
        return o.toByteArray();
    }

    private static void part(ByteArrayOutputStream o, String type, int known, boolean utf8, String id, String name, byte[] data) {
        ByteArrayOutputStream t = new ByteArrayOutputStream(), h = new ByteArrayOutputStream();
        if (type != null) str(t, type); else b(t, known);
        if (utf8) b(t, 0x81, 0xEA);
        b(t, 0x85); str(t, name);
        len(h, t.size()); all(h, t.toByteArray());
        b(h, 0xC0, 0x22); str(h, "<" + id + ">");
        b(h, 0x8E); str(h, name);
        var(o, h.size()); var(o, data.length); all(o, h.toByteArray()); all(o, data);
    }

    private static void b(ByteArrayOutputStream o, int... v) { for (int x : v) o.write(x); }
    private static void all(ByteArrayOutputStream o, byte[] v) { o.write(v, 0, v.length); }
    private static void str(ByteArrayOutputStream o, String s) { all(o, s.getBytes(StandardCharsets.US_ASCII)); o.write(0); }
    private static void len(ByteArrayOutputStream o, int n) { if (n < 31) o.write(n); else { o.write(31); var(o, n); } }
    private static void var(ByteArrayOutputStream o, int n) {
        int k = 28; while (k > 0 && (n >> k) == 0) k -= 7;
        for (; k > 0; k -= 7) o.write(0x80 | (n >> k & 0x7F));
        o.write(n & 0x7F);
    }
}
