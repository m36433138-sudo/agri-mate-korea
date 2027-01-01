package com.gwangmun.helper;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

final class Ui {
    static final int INK = 0xFF1B1F24, SOFT = 0xFF66707C, BLUE = 0xFF2F7BF6, GREEN = 0xFF1E7A46, RED = 0xFFC62828;
    private Ui() {}
    static int dp(Context c, float v) { return Math.round(v * c.getResources().getDisplayMetrics().density); }

    static GradientDrawable box(Context c, int fill, int line, float r) {
        GradientDrawable g = new GradientDrawable(); g.setColor(fill); g.setCornerRadius(dp(c, r));
        if (line != 0) g.setStroke(dp(c, 1), line);
        return g;
    }
    static LinearLayout col(Context c) { LinearLayout l = new LinearLayout(c); l.setOrientation(LinearLayout.VERTICAL); return l; }
    static TextView text(Context c, String t, float sp, int color, boolean bold) {
        TextView v = new TextView(c); v.setText(t); v.setTextSize(sp); v.setTextColor(color); v.setLineSpacing(0, 1.15f);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }
    static TextView button(Context c, String t, boolean main, View.OnClickListener on) {
        TextView v = text(c, t, 16, main ? 0xFFFFFFFF : INK, true);
        v.setGravity(Gravity.CENTER); v.setMinHeight(dp(c, 50)); v.setPadding(dp(c, 14), dp(c, 8), dp(c, 14), dp(c, 8));
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(0x22000000), box(c, main ? BLUE : 0xFFFFFFFF, main ? 0 : 0xFFD5DAE1, 12), null));
        v.setOnClickListener(on); v.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View h, android.view.accessibility.AccessibilityNodeInfo i) {
                super.onInitializeAccessibilityNodeInfo(h, i); i.setClassName("android.widget.Button");
            }
        });
        return v;
    }
    static LinearLayout.LayoutParams gap(Context c, float top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = dp(c, top); return p;
    }
    /** 동그란 네모 안의 흰 그림 */
    static android.widget.ImageView icon(Context c, int res, int color, float size) {
        android.widget.ImageView v = new android.widget.ImageView(c); int q = dp(c, size * 0.24f);
        v.setImageResource(res); v.setPadding(q, q, q, q); v.setBackground(box(c, color, 0, size * 0.28f));
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(c, size), dp(c, size)));
        return v;
    }
    /** 고르는 단추. 고른 것은 파랗게 */
    static TextView chip(Context c, String t, boolean on, View.OnClickListener go) {
        TextView v = text(c, t, 14, on ? 0xFFFFFFFF : SOFT, true);
        v.setGravity(Gravity.CENTER); v.setMinHeight(dp(c, 46)); v.setPadding(dp(c, 2), dp(c, 6), dp(c, 2), dp(c, 6)); v.setSelected(on);
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(0x22000000), box(c, on ? BLUE : 0xFFFFFFFF, on ? 0 : 0xFFD5DAE1, 10), null));
        v.setOnClickListener(go);
        return v;
    }
    static LinearLayout row(Context c, View... vs) {
        LinearLayout l = new LinearLayout(c);
        for (int i = 0; i < vs.length; i++) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -2, 1); if (i > 0) p.leftMargin = dp(c, 6); l.addView(vs[i], p); }
        return l;
    }
}
