package com.gwangmun.helper;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** 메시지 앱에 명함 그림 한 장만 읽게 해 준다. 주소에 무엇이 적혀 와도 그 파일만 준다 */
public class CardProvider extends ContentProvider {
    static final Uri CARD = Uri.parse("content://com.gwangmun.helper.card/card.jpg");
    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { return "image/jpeg"; }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("read only");
        return ParcelFileDescriptor.open(Card.out(getContext()), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri u, String[] cols, String s, String[] a, String o) {
        File f = Card.out(getContext());
        String[] want = cols != null ? cols : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor m = new MatrixCursor(want);
        MatrixCursor.RowBuilder r = m.newRow();
        for (String k : want) r.add(OpenableColumns.DISPLAY_NAME.equals(k) ? "card.jpg" : OpenableColumns.SIZE.equals(k) ? (Object) f.length() : null);
        return m;
    }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
