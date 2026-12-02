# 중고기계 → market.gwangmun.com 연동

전산(CSGM)의 「중고기계」에서 **마켓에 올리기**를 켠 매물만 공개 목록으로 나갑니다.
market.gwangmun.com(Lovable 프로젝트 「Farm Gear Exchange」)은 이 목록을 읽어서 보여 주면 됩니다.
전산 쪽은 읽기 전용 주소만 제공하고, 마켓 DB에 직접 쓰지 않습니다.

## 주소

| 무엇 | 주소 |
| --- | --- |
| 목록 | `GET https://kdycruiptkxwrwuyifhp.supabase.co/functions/v1/market-feed` |
| 한 건 | `GET …/market-feed?id=<external_id>` (안 보이는 매물이면 404) |
| 사진 | 목록의 `images[]` 주소를 그대로 씁니다. 매물이 내려가면 404가 됩니다. |

- 로그인·키 없이 읽을 수 있고, 다른 사이트에서 불러와도 됩니다(CORS 허용).
- 목록은 60초, 사진은 1시간 동안 캐시해도 됩니다.

## 목록 모양

마켓의 `equipment` 표 칸 이름에 맞췄습니다. `external_id`만 새로 생기는 칸입니다.

```json
{
  "source": "광문농기 CSGM",
  "generated_at": "2026-12-02T03:00:00.000Z",
  "count": 1,
  "items": [{
    "external_id": "ab12cd34ef56",
    "title": "2019년식 얀마 YT5113A 트랙터 113마력",
    "manufacturer": "얀마",
    "model": "YT5113A",
    "category": "tractor",
    "price": 23000000,
    "price_negotiable": true,
    "hours": 820,
    "horsepower": 113,
    "rows_count": null,
    "year": 2019,
    "region": "전남",
    "tire_condition": "양호",
    "description": "…",
    "highlights": ["캐빈", "로더 포함"],
    "grade": "A",
    "images": ["https://…/market-feed?photo=ab12cd34ef56.0&v=…"],
    "is_sold": false,
    "status": "listed",
    "seller_name": "주식회사 광문",
    "seller_phone": "010-…",
    "listed_at": "…",
    "updated_at": "…"
  }]
}
```

### 칸 값

- `category`는 마켓 종류 id입니다: tractor, combine, transplanter, excavator, cultivator, dryer, sprayer, other.
- `manufacturer`는 마켓 제조사 목록 중 하나입니다: 대동, 국제, LS, 얀마, 구보타, TYM, 존디어, 기타.
- `status`는 `listed`(판매중), `reserved`(예약중), `sold`(판매완료) 중 하나입니다. `is_sold`는 판매완료일 때만 true입니다.

### 목록에 들어가는 매물과 빠지는 때

- 판매중·예약중 매물이 들어갑니다.
- 판매된 매물은 30일 동안 `is_sold: true`로 남아 있다가 목록에서 빠집니다. 그동안 마켓은 「판매완료」로 바꿔 보여 줄 수 있습니다.
- 직원이 「마켓에 올리기」를 끄면 바로 빠집니다.

### 절대 나가지 않는 것

매입가, 최저가, 내부 메모, 제조번호, 고객 정보.

## 마켓 쪽에서 할 일 (나중에)

두 방법 중 하나를 고르면 됩니다.

1. **바로 보여 주기**: 목록 화면에서 이 주소를 불러와 자체 `equipment`와 함께 보여 줍니다. 가장 간단합니다.
2. **주기적으로 가져오기**: 마켓에 Edge Function을 하나 만들어 5~10분마다 이 목록을 읽습니다.
   - 읽을 때마다 `equipment`에 `external_id` 기준으로 덮어씁니다(upsert).
   - 목록에서 사라진 `external_id`는 `is_sold = true`로 바꿉니다.
   - 사진은 주소를 그대로 쓰거나, 마켓 `equipment-images` 버킷으로 옮겨 담습니다.

## 전산 쪽 구조

| 파일·표 | 하는 일 |
| --- | --- |
| `used_listings` (마이그레이션 0063) | 중고 재고 한 대에 한 줄씩 있는 매물 표 |
| 트리거 `machines_used_listing` | 기계가 중고 재고가 되면 매물을 만들고, 판매되면 판매완료로 바꿉니다 |
| `supabase/functions/_shared/marketMap.ts` | 어떤 칸을 밖으로 내보낼지 정합니다. 화면 미리보기도 같은 파일을 씁니다 |
| `supabase/functions/market-feed` | 공개 목록과 사진을 내줍니다 |
