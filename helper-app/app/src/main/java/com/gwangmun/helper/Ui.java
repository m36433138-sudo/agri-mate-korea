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
}
