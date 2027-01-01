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

/** 메시지 앱에는 명함 그림 한 장만, 휴대폰의 문자 보내기 기능에는 지금 보낼 글 한 통만 읽게 해 준다 */
public class CardProvider extends ContentProvider {
    static final Uri CARD = Uri.parse("content://com.gwangmun.helper.card/card.jpg");
    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { return CARD.equals(u) ? "image/jpeg" : "application/vnd.wap.mms-message"; }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("read only");
        String id = u.getLastPathSegment();
        if (id != null && id.matches("[0-9a-f-]{36}")) return ParcelFileDescriptor.open(Sender.file(getContext(), id), ParcelFileDescriptor.MODE_READ_ONLY);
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
