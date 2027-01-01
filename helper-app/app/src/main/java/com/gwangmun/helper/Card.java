package com.gwangmun.helper;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.ImageDecoder;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.net.Uri;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** 명함 그림: 고른 사진이 있으면 그 사진, 없으면 적은 내용으로 그린다 */
final class Card {
    static final String[][] FIELDS = {{"company", "회사"}, {"name", "이름"}, {"role", "직함"}, {"mobile", "휴대폰"}, {"tel", "매장 전화"}, {"address", "주소"}, {"web", "홈페이지"}};
    private Card() {}

    static File photo(Context c) { return new File(c.getFilesDir(), "photo.jpg"); }
    static File out(Context c) { return new File(c.getFilesDir(), "card.jpg"); }

    static boolean ready(Context c) { return photo(c).exists() || !new Store(c).get("card.name", "").isEmpty(); }

    static Bitmap picture(Context c) { return photo(c).exists() ? BitmapFactory.decodeFile(photo(c).getPath()) : draw(new Store(c)); }

    /** 문자로 보낼 파일 */
    static File make(Context c) throws IOException { save(picture(c), out(c)); return out(c); }

    /** 앱에서 바로 보낼 때 쓰는 작은 그림 (그림 문자 한 통에 넉넉히 들어가게) */
    static byte[] small(Context c) {
        Bitmap b = picture(c);
        int w = b.getWidth(), h = b.getHeight(), m = Math.max(w, h);
        if (m > 1000) b = Bitmap.createScaledBitmap(b, Math.max(1, w * 1000 / m), Math.max(1, h * 1000 / m), true);
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        for (int q = 85; ; q -= 15) { o.reset(); b.compress(Bitmap.CompressFormat.JPEG, q, o); if (o.size() < 200_000 || q < 30) return o.toByteArray(); }
    }

    static void take(Context c, Uri u) throws IOException {
        Bitmap b;
        int max = 1400;
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(c.getContentResolver(), u), (d, info, s) -> {
                d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                int w = info.getSize().getWidth(), h = info.getSize().getHeight(), m = Math.max(w, h);
                if (m > max) d.setTargetSize(Math.max(1, w * max / m), Math.max(1, h * max / m));
            });
        } else {
            BitmapFactory.Options o = new BitmapFactory.Options(); o.inSampleSize = 2;
            try (InputStream in = c.getContentResolver().openInputStream(u)) { b = BitmapFactory.decodeStream(in, null, o); }
        }
        if (b == null) throw new IOException("그림을 읽지 못했어요");
        save(b, photo(c));
    }

    /** 통신사 그림 문자 크기 제한에 걸리지 않게 300KB 안으로 */
    private static void save(Bitmap b, File f) throws IOException {
        for (int q = 90; q >= 40; q -= 10) {
            try (FileOutputStream o = new FileOutputStream(f)) { b.compress(Bitmap.CompressFormat.JPEG, q, o); }
            if (f.length() < 300_000) return;
        }
    }

    static Bitmap draw(Store s) {
        int w = 1080, h = 620;
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(0xFFFFFFFF);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(0xFF1E7A46); c.drawRect(0, 0, 28, h, p);
        text(c, p, s.get("card.company", ""), 84, 112, 46, 0xFF1E7A46, true, w - 150);
        String name = s.get("card.name", ""), role = s.get("card.role", "");
        text(c, p, name, 84, 226, 84, 0xFF1B1F24, true, 640);
        float x = 84 + Math.min(p.measureText(name), 640) + 28;
        text(c, p, role, x, 226, 40, 0xFF5B6470, false, w - x - 60);
        p.setColor(0xFFDDE2E8); c.drawRect(84, 272, w - 70, 275, p);
        String[][] rows = {{"휴대폰", s.get("card.mobile", "")}, {"전화", s.get("card.tel", "")}, {"주소", s.get("card.address", "")}, {"홈페이지", s.get("card.web", "")}};
        int y = 348;
        for (String[] r : rows) if (!r[1].isEmpty()) {
            text(c, p, r[0], 84, y, 32, 0xFF7A8492, false, 150);
            text(c, p, r[1], 250, y, 38, 0xFF1B1F24, false, w - 320);
            y += 70;
        }
        return b;
    }

    private static void text(Canvas c, Paint p, String t, float x, float y, float size, int color, boolean bold, float max) {
        p.setColor(color); p.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT); p.setTextSize(size);
        float m = p.measureText(t);
        if (m > max) p.setTextSize(size * max / m);
        c.drawText(t, x, y, p);
    }
}
