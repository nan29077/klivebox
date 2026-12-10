# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Language

- 응답과 커밋 메시지는 반드시 한국어
- 커밋 형식: `type: 한국어설명` (feat|fix|refactor|docs|style|test|chore)

## GitHub

- `nan29077/klivebox`의 `main` 브랜치 하나로 작업하고, 푸시는 `origin/main`에 직접 한다.

## Project Overview

K 라이브 박스 — 라이브 커머스·공동구매 셀러 플랫폼. Next.js 14 App Router 기반 풀스택 단일 앱.

## Commands

```bash
cd app                          # 모든 명령은 app/ 디렉토리에서 실행
npm run db:local                # 전용 로컬 MariaDB 준비
npm run dev                     # 개발 서버 (127.0.0.1:3099)
npm run build                   # 프로덕션 빌드
npx tsc --noEmit                # 타입 체크
npm run lint                    # ESLint
npm run format                  # Prettier

# Prisma (DB)
npx prisma db push              # 스키마를 DB에 반영 (마이그레이션 없이)
npx prisma migrate dev          # 마이그레이션 생성 및 적용
npx prisma generate             # Prisma Client 재생성
npx prisma studio               # DB GUI

```

## ⚠️ DB 안전 수칙 (절대 위반 금지)

K 라이브 박스의 전용 연결 변수는 `KLIVEBOX_DATABASE_URL`이다. 현재 개발 DB는 `127.0.0.1:43861/klivebox_dev`이며 원본 서비스의 환경 파일·DB·서버·배포 경로는 절대 사용하지 않는다. 원본 서비스에서 복사한 운영 스크립트·SQL은 모두 삭제했고, 다시 들여오지 않는다.

- **절대 실행 금지**: `prisma migrate reset`, `prisma db push --force-reset`, `prisma db push --accept-data-loss`, `DROP DATABASE` 류의 명령. 사용자가 요청해도 운영 DB임을 경고하고 재확인받을 것.
- DB에 쓰는 시뮬레이션·점검 스크립트(`app/scripts/*-tests`, `scripts/sim`)는 첫 줄에서 `app/scripts/klivebox-sim-guard.cjs`를 불러 로컬 전용 DB(127.0.0.1:43861)가 아니면 멈춘다. 새 스크립트도 같은 가드를 붙이고 `DATABASE_URL`이 아닌 `KLIVEBOX_DATABASE_URL`만 쓴다.
- `app/scripts/klivebox-db-rename-20261210.cjs`는 예전 이름(원본 서비스 이름)의 로컬 테이블·열·값을 자료를 지우지 않고 새 이름으로 옮기는 1회용 변환이다. `npm run db:local`이 자동으로 실행하며, 모든 개발 PC에서 한 번씩 돌린 뒤에는 삭제해도 된다.
- `prisma db push`는 실행 전 반드시 `prisma migrate diff`로 변경 내용을 확인하고, 데이터 손실 경고가 나오면 즉시 중단할 것.

## Tech Stack

- **Framework**: Next.js 14 (App Router, Server Components)
- **DB**: MySQL + Prisma 5 ORM
- **Auth**: NextAuth.js v5 (JWT, credentials 방식)
- **Styling**: Tailwind CSS 3 + lucide-react 아이콘
- **Forms**: react-hook-form + zod
- **Path alias**: `@/*` → `./src/*`

## Architecture

### Route Groups (app/src/app/)

| Group | 경로 | 용도 |
|-------|------|------|
| `(public)` | `/`, `/products/*`, `/content/*`, `/shop/*`, `/my/*` | 구매자 & 비회원 (max-width 480px 모바일 퍼스트) |
| `(dashboard)` | `/admin/*`, `/brand/*`, `/seller/*` | 역할별 관리 대시보드 (사이드바 레이아웃) |
| `(live-viewer)` | `/live/[code]` | 라이브 커머스 뷰어 (독립 레이아웃) |

### Role System (4 roles)

- `SUPER_ADMIN` — 전체 관리 (사용자, 상품 승인, 정산)
- `BRAND_ADMIN` — 브랜드 상품 등록, 셀러 관리
- `SELLER` — 샵 운영, 공동구매 캠페인, 콘텐츠, 라이브
- `BUYER` — 구매, 리뷰, 위시리스트, 셀러 팔로우

### Data Flow

브랜드가 상품 등록 → 관리자 승인 → 셀러가 샵에 추가(브랜드 승인 필요) → 셀러가 공동구매/라이브 캠페인 생성 → 구매자가 구매

### MySQL JSON Fields

`ContentPost.images`, `ContentPost.hashtags`, `ContentPost.productTags`, `Review.images`는 `String? @db.Text`로 저장된 JSON 배열. 읽을 때 `parseJsonArray()` (lib/utils.ts), 쓸 때 `JSON.stringify()` 필수.

### Prisma + MySQL 주의사항

- `String[]` (PostgreSQL 배열 타입) 사용 불가 → `String? @db.Text` + JSON 직렬화
- `mode: "insensitive"` 사용 불가 → MySQL은 기본 collation으로 대소문자 무시
- `{ has: }` 배열 연산자 사용 불가 → `{ contains: }` 텍스트 검색 사용

### Component Patterns

- **서버 컴포넌트**: DB 조회, 데이터 직렬화 후 클라이언트에 전달
- **클라이언트 컴포넌트**: 인터랙션 담당, `"use client"` 선언
- **공유 컴포넌트**: `components/shared/` (60+개)
- **관리자 컴포넌트**: `components/admin/` (역할별 CRUD)
- **레이아웃 컴포넌트**: `components/layout/` (Header, Footer, MobileNav)

### API Routes

52개 API route가 `app/src/app/api/`에 위치. 패턴:
- 인증 체크: `const session = await auth()`
- 역할 검증: `(session.user as any).role`
- Decimal → Number 변환: `Number(product.basePrice)`
- 에러 응답: `NextResponse.json({ error: "메시지" }, { status: 코드 })`

## Key Business Concepts

- **공동구매 캠페인**: 시간/수량 제한 할인 판매 (SCHEDULED→ACTIVE→SUCCESS/FAILED)
- **레퍼럴 시스템**: 셀러 추천 코드 → 구매자 할인 + 셀러 커미션
- **채널 인증**: 셀러 SNS 구독 인증 → 추가 할인 (Pick+채널인증)
- **정산**: 캠페인 종료 후 커미션 계산 → 관리자 승인 → 지급

## 이름·운영 정보 규칙

- 원본 서비스 이름(한글·영문·도메인)과 원본 회사 정보는 코드·문서·DB 어디에도 쓰지 않는다. 본사 몰 영역의 코드 이름은 `hq`, 서비스 이름은 `klivebox`를 쓴다.
- 운영 회사명·사업자 정보는 `app/src/lib/platformInfo.ts` 한 곳과 관리자 푸터 설정에서만 관리한다(현재 미정, 빈 값).
- 외부 연동 키(결제·알림톡·S3·IVS 등)는 K 라이브 박스 전용 계정으로 새로 발급한다. 변수 이름은 `app/.env.example`에 있다.

## Documentation

- `docs/BUSINESS_LOGIC.md` — 상세 비즈니스 로직, 가격 구조, 커미션 체계
- `docs/DESIGN.md` — MVP 범위, 정보 구조(IA), RBAC 정의
