# 자체 송출(K 라이브 박스 송출) 포인트 과금 매뉴얼

> 대상: 운영·영업·CS 담당자 (비개발자) + 마지막에 개발 참고
> 기준일: 2026-11-12 (커밋 492f419 배포 기준)

---

## 1. 한 줄 요약

셀러가 **미리 충전한 포인트**에서 **실제로 방송에 쓴 만큼** 자동 차감합니다(방송 중 1분마다, 평소 5분마다 계산).
**1포인트 = 1원**이고, 차감액은 **AWS 원가 + 우리 마진**입니다.

- 무료 셀러: 기존처럼 유튜브 임베드 사용 → 과금 없음
- K 라이브 박스 자체 송출(Amazon IVS)은 라이브 셀러의 보유 포인트로 시작 가능 여부를 판단하고 사용량에 따라 차감합니다.

---

## 2. 전체 흐름

1. **셀러 결제** — 입금/카드 결제 후 우리가 확인
2. **관리자 포인트 지급** — 예: 10만 원 결제 → 100,000P
3. **셀러 송출** — OBS로 송출 (포인트가 있어야 송출 키가 발급됨)
4. **자동 차감** — 실제 사용량만큼
5. **공개 방송 중에는 절대 끊지 않음(2026-12-19)** — 잔액이 0이 돼도 방송은 이어지고 모자란 만큼은 **미납(마이너스 잔액)** 으로 남음. 방송이 끝나면 송출 키 회수
6. **충전 시 미납 먼저 차감 후 자동 복구** — 남는 금액이 잔액이 되고 새 송출 키가 자동 발급됨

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
| 미납(잔액 마이너스) 있음 | 새 자체 송출 라이브를 **만들거나 시작할 수 없음**. 충전하면 미납이 먼저 빠지고 바로 풀림 |
| 잔액 3,000P 미만 | 라이브를 **시작할 수 없음** (최소 시작 잔액, 설정 `ivs.point.minStartPoints`) |
| 시작 시 남은 방송 가능 시간 30분 미만 | "지금 포인트로는 약 N분만 방송할 수 있어요" 확인 창 → [충전 요청] 또는 [그대로 시작] |
| 공개 방송 중 남은 시간 30·10·5분 | 셀러(채널은 파트너·에이전시 대표)에게 알림 1번씩 + 방송실 관리 화면·K-LIVE 앱에 남은 시간 표시. 시청 화면에는 나오지 않음 |
| 공개 방송 중 잔액 0 이하 | **끊지 않음(무제한 유예)**. 모자란 만큼 미납으로 쌓임. 미납이 1시간 사용분만큼 늘 때마다 최고관리자에게 알림 |
| 방송 종료 후 미납 남음 | 송출 키 회수 + 미납 금액과 [결제하기] 알림, 대시보드 위 빨간 안내 |
| 방송이 아닌데 신호만 켜져 있고 잔액 0 이하 | 예전처럼 **신호 차단** + 송출 키 회수 (예열·OBS 켜 둔 상태) |
| 재충전 (잔액 > 0) | 새 송출 키 **자동 발급** → OBS에 새 키 입력 후 방송 |

---

## 6. 셀러에게 안내할 내용

- 셀러 화면(라이브 → 송출 설정)에는 **잔액**과 **"1시간에 약 몇 포인트"** 안내, 최근 차감 내역만 보입니다. **원가·마진은 보이지 않습니다.**
- **OBS 송출을 켜 둔 시간은 모두 차감됩니다.** 라이브 "시작" 버튼을 누르기 전이나 "종료" 후에도 마찬가지이므로, 방송이 끝나면 **OBS 송출도 반드시 끄도록** 안내해 주세요.
- 잔액 부족·미납 시 [충전 요청]/[바로 충전]/[결제하기] 버튼이 보이며, 누르면 본사(관리자)에게 충전 요청 알림이 갑니다. 카드 결제는 아직 없고 본사가 입금 확인 후 지급합니다.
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
- 셀러별로 지급·조정·차감·면제 내역이 남습니다.

### 미납 목록 (2026-12-19)
- 화면 위 **자체 송출 미납 목록**에 미납 금액·발생일·방송 중 여부·연락처가 보입니다.
- **독촉 알림**: 셀러(채널은 대표)에게 결제 안내 알림을 다시 보냄
- **수동 차감**: 입금 확인한 금액만큼 미납을 줄임(지급 내역으로 남음)
- **면제**: 사유를 적고 미납 전액을 회사 손실로 처리(내역 종류 `WAIVE`)
- 각 차감 내역에 **송출 시간, 시청 시간, 원가(USD), 적용 마진, 적용 환율**이 함께 기록됩니다.
- 라이브와 무관하게 OBS만 켜 둔 사용분은 **"라이브 밖"** 으로 표시됩니다.

### 버튼
- **지금 계량** — 크론을 기다리지 않고 즉시 차감 실행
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
| 크론 | `/api/cron/live-points` (1분 — 방송 중인 셀러는 매번, 나머지는 약 5분마다 계산), `/api/cron/aws-cost-sync` (매일 06시 KST) |
| 미납·남은 시간·충전 요청 | `app/src/lib/live/pointDebt.ts`, `pointAlerts.ts`, `pointRecipients.ts`, `app/src/app/api/live-points/status/route.ts`, `app/src/components/shared/PointDebtBanner.tsx` |

- **설정 키**(Setting): `ivs.point.marginPct`(기본 30), `ivs.point.minStartPoints`(기본 3000) 외 단가·환율 키
- **DB**: `seller_profiles.livePointBalance / livePointMarginPct / ivsMeteredUntil`, `live_point_ledger` (type: `GRANT` / `ADJUST` / `USAGE` / `WAIVE`)
- **계량 방식**: 셀러 채널 단위로 `[ivsMeteredUntil, 현재−10분)` 구간을 분 단위로 정렬해 CloudWatch(AWS/IVS) 지표로 계산. `(sellerId, type, periodStart)` 유니크 + 셀러 행 `FOR UPDATE` 잠금으로 중복 차감 방지.
- **자격증명**: 운영 EC2는 IAM 역할(`AWS_USE_INSTANCE_ROLE=true`), 로컬은 `app/.env.local` 키.
- **운영 준비 상태** — 루트의 `scripts/cleanup-pending.sh`는 현재 종료 코드 1로 끝나는 자리표시자다. 계량과 비용 동기화도 이 파일로 등록하지 않는다. 11절의 실행기는 자동 종료와 알림톡 전용이다.
- 운영 DB 변경에는 검토한 추가 SQL만 사용한다. `prisma db push`는 사용하지 않는다.

## 11. 라이브 커머스 DB와 예약 작업

**적용 범위** — GitHub에 코드를 올려도 운영 DB와 예약 작업은 변경되지 않는다. 현재 저장소의 `app/src/lib/prisma.ts`와 `app/scripts/klivebox-next.cjs`는 전용 로컬 DB만 허용한다. 운영용 앱과 DB 연결, 백업 및 복구 절차가 준비된 뒤에만 아래 운영 절차를 진행한다. 로컬 보호 설정은 그대로 유지한다.

### PC 개발 환경

1. `main`에서 `git pull --ff-only origin main`을 실행하고 `app` 폴더로 이동한다.
2. 기존 개발 서버를 종료하고 `npm ci`로 공유 카드 생성 모듈을 설치한다. `npm run db:local`로 전용 DB(`127.0.0.1:43861/klivebox_dev`)에 승인된 변경만 반영한다. 차이가 승인 범위를 벗어나면 중단하고 `.klivebox/schema-diff.sql`을 검토한다.
3. `npm run db:generate` 후 `npm run dev`로 새 클라이언트를 읽는다. 로컬에는 아래 운영 예약 작업을 등록하지 않는다.

### 운영 DB 반영 순서

1. K 라이브 박스 운영용 `KLIVEBOX_DATABASE_URL`의 대상과 백업 시점을 확인한다. 운영 DB 전체를 백업하고 복구 가능 여부를 확인한다. 저장소 루트의 `scripts/backup-db.sh`는 아직 백업을 수행하지 않는다.
2. 운영용 배포본의 `app` 폴더에서 아래 명령으로 차이를 확인한다.

   ```sh
   npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script
   ```

3. 차이가 없으면 SQL 실행을 건너뛴다. 아래 두 파일 중 **아직 적용되지 않은 파일**과 변경 내용이 일치할 때만 해당 명령을 한 번씩 실행한다. 두 변경이 모두 필요하면 Prisma가 두 열을 한 문장에 표시할 수 있다. 파일 하나가 부분 적용됐거나 다른 차이 또는 데이터 손실 경고가 있으면 중단한다.

   [라이브 커머스 SQL](../app/prisma/klivebox-live-commerce.sql)은 `live_streams.isPaused` 열(기본값 false)과 `klivebox_live_notice_targets` 테이블, 인덱스와 외래 키를 추가한다.

   ```sh
   npx prisma db execute --file prisma/klivebox-live-commerce.sql --schema prisma/schema.prisma
   ```

   [공유 카드 SQL](../app/prisma/klivebox-live-share.sql)은 `live_streams.shareSlogan` 열 하나를 추가한다. 기존 방송은 값이 비어 있어 카드별 기본 문구를 사용한다.

   ```sh
   npx prisma db execute --file prisma/klivebox-live-share.sql --schema prisma/schema.prisma
   ```

4. 2번 명령으로 남은 차이가 없는지 확인한다. 배포 환경에서 `npm ci`로 의존성을 설치하고 새 Prisma 클라이언트와 함께 빌드한다. `app/assets/live-share`의 글꼴과 `app/public/klivebox/site-imagery`의 두 라이브 공유 이미지를 배포본에 포함한다. `NEXT_PUBLIC_APP_URL`은 외부에서 열 수 있는 실제 HTTPS 주소로 지정한다.
5. 방송 상세와 알림 대기열 조회를 확인한다. 새 라이브의 제목 아래에 슬로건을 입력하고 대문과 시청 화면 미리보기를 확인한다. 로그인하지 않은 상태에서 `/live/{방송코드}`와 `/live/{방송코드}/watch`의 공유 이미지 주소가 각각 열리는지 확인한다. 시청 링크는 로그인 안내로 이동한 후에도 시청 카드가 나와야 한다. 슬로건이 있는 방송은 `/api/live/{방송코드}/share-card/channel.png`와 `watch.png`를 사용한다.

### 운영 서버 예약 작업 2개

| 호출 경로 | 주기 | 동작 |
|---|---|---|
| `/api/cron/live-auto-end` | 5분 | 자체 송출 신호 단절 1시간 또는 외부 방송 시작 12시간 후 종료. 자체 송출 신호를 확인할 수 없으면 종료를 보류한다. |
| `/api/cron/live-notices` | 1분 | 방송 상태와 수신 동의를 다시 확인하고 방송별 잔액 범위에서 최대 100명씩 이어서 발송한다. |

앱과 같은 Linux 서버 한 대에서 서비스 계정으로 등록한다. 아래 예시는 배포 폴더가 `$HOME/klivebox`이고 Node.js 22 이상과 `flock`이 설치된 경우다. 실제 설치 경로는 `command -v node`와 `command -v flock`으로 확인한다.

1. 앱 환경에 전용 `CRON_SECRET`을 설정한다. 서비스 계정의 `$HOME/.klivebox-live.env`에 앱과 같은 `CRON_SECRET`과 실제 앱 수신 포트 `KLIVEBOX_CRON_PORT`를 저장한다. 파일 권한은 600으로 설정하고 저장소나 crontab에 비밀값을 적지 않는다.
2. `mkdir -p "$HOME/klivebox/logs"`로 로그 폴더를 준비한다. `crontab -l`로 중복 여부를 확인한 뒤 `crontab -e`에서 기존 작업을 유지한 채 아래 두 줄을 등록한다.

   ```cron
   */5 * * * * cd "$HOME/klivebox/app" && /usr/bin/flock -n ../logs/live-auto-end.lock /usr/bin/node --env-file="$HOME/.klivebox-live.env" scripts/klivebox-live-cron.cjs live-auto-end >> ../logs/live-auto-end.log 2>&1
   * * * * * cd "$HOME/klivebox/app" && /usr/bin/flock -n ../logs/live-notices.lock /usr/bin/node --env-file="$HOME/.klivebox-live.env" scripts/klivebox-live-cron.cjs live-notices >> ../logs/live-notices.log 2>&1
   ```

3. 등록 후 `crontab -l`과 두 로그의 기록 시간, 처리 건수를 확인한다. 실행기는 `127.0.0.1`의 앱에 인증 헤더로 요청한다. HTTP 401이면 양쪽 비밀값 일치 여부를, 503이면 앱의 비밀값 설정을 확인한다. 일부 방송만 처리에 실패해도 실행기가 오류를 기록한다. 실제 호출은 방송을 종료하거나 알림톡을 발송할 수 있다.
4. 중지할 때는 등록한 두 줄만 주석 처리한다. 등록 중지는 이미 종료된 방송이나 발송된 알림을 되돌리지 않는다.

- **설정 키**(Setting): `live.notice.{liveId}`(알림톡 진행 상태), `live.signalSeen.{liveId}`(자체 송출 마지막 신호), `live.chat.{liveId}`·`liveChat.channel.{sellerId}`(채팅 관리), `livePoints.alert.{sellerId}`(포인트 알림).
