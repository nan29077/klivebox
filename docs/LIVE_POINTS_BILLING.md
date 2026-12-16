# 자체 송출(K 라이브 박스 송출) 포인트 과금 메뉴얼

> 대상: 운영·영업·CS 담당자 (비개발자) + 마지막에 개발 참고
> 기준일: 2026-11-12 (커밋 492f419 배포 기준)

---

## 1. 한 줄 요약

셀러가 **미리 충전한 포인트**에서 **실제로 방송에 쓴 만큼** 5분마다 자동 차감합니다.
**1포인트 = 1원**이고, 차감액은 **AWS 원가 + 우리 마진**입니다.

- 무료 셀러: 기존처럼 유튜브 임베드 사용 → 과금 없음
- 유료 셀러: 관리자가 "자체 송출" 플랜을 켜 준 셀러만 K 라이브 박스 송출(Amazon IVS) 사용 → 포인트 차감

---

## 2. 전체 흐름

1. **셀러 결제** — 입금/카드 결제 후 우리가 확인
2. **관리자 포인트 지급** — 예: 10만 원 결제 → 100,000P
3. **셀러 송출** — OBS로 송출 (포인트가 있어야 송출 키가 발급됨)
4. **5분마다 자동 차감** — 실제 사용량만큼
5. **잔액 소진 시 자동 차단** — 방송이 끊기고 송출 키가 회수됨
6. **재충전 시 자동 복구** — 새 송출 키가 자동 발급되어 바로 방송 가능

---

## 3. 무엇에 비용이 드나

| 항목 | 의미 | 언제 늘어나나 |
|---|---|---|
| **송출 시간** | 셀러가 OBS로 영상을 보내고 있는 시간 | 시청자가 0명이어도 송출 중이면 계속 |
| **시청 시간** | 시청자들이 본 시간의 합 | 시청자 50명이 30분씩 보면 25시간 |

### 계산식

```
차감 포인트 = (송출 시간 × 송출 단가 + 시청 시간 × 시청 단가) × 환율 × (1 + 마진%)
```

---

## 4. 현재 설정값

관리자 화면에서 모두 변경할 수 있습니다.

| 항목 | 기본값 |
|---|---|
| 송출 단가 | 시간당 0.85달러 |
| 시청 단가 | 시청자 1명 · 1시간당 0.15달러 |
| 환율 | 1달러 = 1,400원 |
| 기본 마진 | 30% (셀러별로 따로 지정 가능) |
| 라이브 시작 최소 잔액 | 3,000P |

마진 30% 기준 대략:

- **송출 1시간 ≈ 1,547P**
- **시청자 1명이 1시간 시청 ≈ 273P**

### 예시 — 1시간 방송, 시청자 50명이 평균 30분 시청

| 구분 | 계산 | 금액 |
|---|---|---|
| 시청 시간 | 50명 × 0.5시간 | 25시간 |
| 원가 | (0.85 + 25 × 0.15) × 1,400 | **6,440원** |
| 차감 포인트 | 6,440 × 1.3 | **8,372P** |
| 우리 마진 | 8,372 − 6,440 | **1,932원** |

---

## 5. 잔액 규칙

| 상황 | 결과 |
|---|---|
| 잔액 0 이하 | 자체 송출 라이브를 **만들 수 없음**, 송출 키 발급 안 됨 |
| 잔액 3,000P 미만 | 라이브를 **시작할 수 없음** |
| 방송 중 잔액이 바닥날 것 같을 때 | 그 자리에서 **방송 차단** + 송출 키 회수 (아직 차감 안 된 최근 사용분까지 미리 계산해서 판단) |
| 차단 직전 사용분 | 잔액이 몇십~몇백 P **마이너스**가 될 수 있음 → 다음 충전에서 자동으로 메워짐 |
| 재충전 (잔액 > 0) | 새 송출 키 **자동 발급** → OBS에 새 키 입력 후 방송 |

---

## 6. 셀러에게 안내할 내용

- 셀러 화면(라이브 → 송출 설정)에는 **잔액**과 **"1시간에 약 몇 포인트"** 안내, 최근 차감 내역만 보입니다. **원가·마진은 보이지 않습니다.**
- **OBS 송출을 켜 둔 시간은 모두 차감됩니다.** 라이브 "시작" 버튼을 누르기 전이나 "종료" 후에도 마찬가지이므로, 방송이 끝나면 **OBS 송출도 반드시 끄도록** 안내해 주세요.
- 잔액 부족 시 "충전은 K 라이브 박스 고객센터로 문의해 주세요" 안내가 표시됩니다.
- 잔액이 바닥나 키가 회수된 뒤 충전하면 **송출 키가 바뀝니다.** OBS에 새 키를 다시 붙여 넣어야 합니다.

---

## 7. 관리자 운영 방법

메뉴: **관리자 → 자체 송출 포인트·비용**

### 충전 (포인트 지급)
1. 입금/결제 확인
2. 셀러 행을 펼침
3. 포인트와 **사유**(필수, 예: `11/12 입금 10만원`) 입력 → **지급**
4. 잘못 넣었으면 같은 곳에서 음수로 **차감 조정**

### 마진 조정
- 상단 설정 폼에서 **기본 마진** 변경 → 전체 셀러에 적용
- 셀러 상세에서 **셀러별 마진** 지정 → 그 셀러만 적용 (비우면 기본 마진)
- 바뀐 값은 **다음 차감부터** 적용되며, 이미 차감된 내역은 바뀌지 않습니다.

### 단가·환율 조정
- 상단 설정 폼에서 송출 단가, 시청 단가, 환율, 시작 최소 잔액을 변경

### 내역 확인
- 셀러별로 지급·조정·차감 내역이 5분 단위로 남습니다.
- 각 차감 내역에 **송출 시간, 시청 시간, 원가(USD), 적용 마진, 적용 환율**이 함께 기록됩니다.
- 라이브와 무관하게 OBS만 켜 둔 사용분은 **"라이브 밖"** 으로 표시됩니다.

### 버튼
- **지금 계량** — 5분 크론을 기다리지 않고 즉시 차감 실행
- **AWS 비용 동기화 (이번 달)** — AWS 실제 청구액을 바로 가져옴

### 월말 점검
같은 화면에서 이번 달 **원가 / 차감 포인트 / 마진 수익 / AWS 실제 청구액**을 비교합니다.
원가와 AWS 실제 청구액 차이가 크면 단가를 보정합니다.

---

## 8. 알아둘 한계

- **시청 단가는 근사값입니다.** AWS는 화질·시청자 지역별로 다르게 청구하므로 첫 달 실제 청구액과 비교해 보정해야 합니다.
- **차감은 10~15분 늦게 반영됩니다.** AWS 사용량 데이터가 몇 분 늦게 들어오기 때문입니다.
- **녹화(다시보기)는 아직 꺼져 있어** 녹화 보관 비용은 차감에 포함되지 않습니다. 녹화를 켜면 보관비 과금 방식을 별도로 정해야 합니다.
- **AWS 실제 청구액은 하루 뒤**에 보이며, `sellerId` 비용 할당 태그를 활성화한 이후 비용만 셀러별로 나뉩니다.

---

## 9. AWS `sellerId` 비용 할당 태그 활성화 (최초 1회)

셀러별 AWS 실제 청구액을 보려면 필요합니다. **루트 계정 또는 결제 권한이 있는 계정**으로 진행합니다. (개발용 IAM 사용자에는 권한 없음)

1. AWS 콘솔 → **결제 및 비용 관리** (Billing and Cost Management)
2. 왼쪽 **비용 구성 → 비용 할당 태그** (Cost allocation tags)
3. **사용자 정의 비용 할당 태그** 탭에서 `sellerId` 검색
4. 체크 → **활성화** (상태가 Active가 되면 완료)

- 반영까지 최대 24시간. 보통 활성화 이후 비용부터 셀러별로 나뉩니다. **백필(Backfill)** 버튼이 있으면 과거 기간도 소급 가능합니다.
- 목록에 `sellerId`가 안 보이면 하루 뒤 다시 확인합니다.
- 반영 후에는 관리자 화면 **AWS 확정** 칸에 셀러별 실제 청구액이 표시되며, 매일 06시 크론이 자동 갱신합니다.

---

## 10. 개발 참고

| 구분 | 위치 |
|---|---|
| 포인트 지급·계량 로직 | `app/src/lib/livePoints.ts` |
| 단가·마진 기본값, 포인트 환산 | `app/src/lib/ivsRatesShared.ts` |
| IVS 채널·키 발급/회수, CloudWatch 지표 | `app/src/lib/ivs.ts` |
| AWS Cost Explorer 동기화 | `app/src/lib/ivsUsage.ts` |
| 관리자 API / 화면 | `app/src/app/api/admin/live-costs/route.ts`, `app/src/components/admin/AdminLiveCostsClient.tsx` |
| 셀러 API | `app/src/app/api/seller/live/ivs/route.ts`, `app/src/app/api/live/route.ts` |
| 크론 | `/api/cron/live-points` (5분), `/api/cron/aws-cost-sync` (매일 06시 KST) |

- **설정 키**(Setting): `ivs.point.marginPct`(기본 30), `ivs.point.minStartPoints`(기본 3000) 외 단가·환율 키
- **DB**: `seller_profiles.livePointBalance / livePointMarginPct / ivsMeteredUntil`, `live_point_ledger` (type: `GRANT` / `ADJUST` / `USAGE`)
- **계량 방식**: 셀러 채널 단위로 `[ivsMeteredUntil, 현재−10분)` 구간을 분 단위로 정렬해 CloudWatch(AWS/IVS) 지표로 계산. `(sellerId, type, periodStart)` 유니크 + 셀러 행 `FOR UPDATE` 잠금으로 중복 차감 방지.
- **자격증명**: 운영 EC2는 IAM 역할(`AWS_USE_INSTANCE_ROLE=true`), 로컬은 `app/.env.local` 키.
- **크론 등록**(운영 서버 crontab, `CRON_TZ=Asia/Seoul`):
  ```
  */5 * * * * CLEANUP_URL=http://127.0.0.1:3000/api/cron/live-points bash /home/ubuntu/klivebox/scripts/cleanup-pending.sh >> /home/ubuntu/klivebox/logs/live-points.log 2>&1
  0 6 * * *   CLEANUP_URL=http://127.0.0.1:3000/api/cron/aws-cost-sync bash /home/ubuntu/klivebox/scripts/cleanup-pending.sh >> /home/ubuntu/klivebox/logs/aws-cost-sync.log 2>&1
  ```
- ⚠️ 스키마 드리프트 때문에 `prisma db push` 금지. 컬럼 추가는 additive SQL을 `prisma db execute`로 수동 적용.

## 11. 라이브 커머스 추가 크론·DB (2026-12-16)

| 크론 | 주기 | 하는 일 |
|---|---|---|
| `/api/cron/live-auto-end` | 5분 | 자체 송출은 송출 신호가 1시간 끊기면, 외부 방송(YouTube 등)은 시작 12시간 뒤 방송 종료 (`app/src/lib/live/autoEnd.ts`) |
| `/api/cron/live-notices` | 1분 | 라이브 시작 알림톡 대기열을 100명(잔액 이내)씩 이어서 발송, 보내기 직전 방송 상태·수신 동의 재확인 (`app/src/lib/live/noticeQueue.ts`) |

```
*/5 * * * * CLEANUP_URL=http://127.0.0.1:3000/api/cron/live-auto-end bash /home/ubuntu/klivebox/scripts/cleanup-pending.sh >> /home/ubuntu/klivebox/logs/live-auto-end.log 2>&1
* * * * *   CLEANUP_URL=http://127.0.0.1:3000/api/cron/live-notices bash /home/ubuntu/klivebox/scripts/cleanup-pending.sh >> /home/ubuntu/klivebox/logs/live-notices.log 2>&1
```

- **DB 변경**: `app/prisma/klivebox-live-commerce.sql` — `live_streams.isPaused` 칸 추가 + `klivebox_live_notice_targets` 표 추가(기존 데이터 변경 없음).
  운영 반영: 백업 → `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` 결과가 이 파일과 같은지 확인 → `npx prisma db execute --file prisma/klivebox-live-commerce.sql --schema prisma/schema.prisma`.
  로컬(`npm run db:local`)은 승인 파일의 문장만으로 된 차이면 자동 적용한다.
- **설정 키**(Setting): `live.notice.{liveId}`(알림톡 진행 상태), `live.signalSeen.{liveId}`(자체 송출 마지막 신호), `live.chat.{liveId}`·`liveChat.channel.{sellerId}`(채팅 관리), `livePoints.alert.{sellerId}`(포인트 알림).
