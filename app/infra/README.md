# 인프라 (서버별로 각각 설정)

이 폴더의 코드는 Next 앱에 포함되지 않습니다. K 라이브 박스 전용 서버에 따로 배포합니다.

## 1. 숏폼 영상 작업 공간 — `shortform-worker/` (AWS Lambda)
- 런타임 Node.js 20, 메모리 3008MB 이상, 제한 시간 900초, 임시 저장 공간 4GB 이상
- ffmpeg/ffprobe 레이어(정적 빌드)를 붙여 `/opt/bin/ffmpeg` 에 두거나 `FFMPEG_PATH`·`FFPROBE_PATH` 지정
- 한글 글꼴: `fonts/NotoSansKR-Bold.otf` (SIL OFL 무료 상업용) 를 함수 패키지에 넣거나 `FONT_PATH` 지정
- 권한(IAM): 숏폼 버킷 `s3:PutObject`, `s3:GetObject`, `transcribe:StartTranscriptionJob`
- 앱 서버 권한(IAM): `lambda:InvokeFunction`(이 함수), `transcribe:GetTranscriptionJob`, 버킷 `s3:PutObject`/`s3:GetObject`
- 앱 환경변수: `SHORTFORM_LAMBDA_FUNCTION`, `SHORTFORM_BUCKET`, `SHORTFORM_PUBLIC_URL`(CloudFront 권장), `SHORTFORM_CALLBACK_SECRET`, `SHORTFORM_CALLBACK_BASE`(서비스 주소)
- 버킷 CORS: 브라우저 직접 업로드용 `PUT` 허용(서비스 도메인)

## 2. YouTube 동시 송출 중계 — `simulcast-relay/` (ECS Fargate)
- 이 Dockerfile 로 이미지를 만들어 ECR 에 올리고 작업 정의를 만든다(0.25 vCPU / 0.5GB 로 충분, 컨테이너 이름 `relay`)
- 앱 환경변수: `SIMULCAST_CLUSTER`, `SIMULCAST_TASK_DEFINITION`, `SIMULCAST_SUBNETS`(쉼표), `SIMULCAST_SECURITY_GROUPS`(쉼표), `SIMULCAST_CONTAINER`(기본 relay), `SIMULCAST_ASSIGN_PUBLIC_IP`(기본 ENABLED), `SIMULCAST_REGION`(선택)
- 입력: 셀러 IVS 채널의 재생(HLS) 주소. 채널 재생 인증(private playback)을 켠 경우 동시 송출이 영상을 받지 못한다
- 셀러는 '라이브 관리 > 자체 송출' 의 '내 YouTube 채널로 동시 송출' 스위치를 켜고 YouTube 채널을 연결해 둔다. 방송 시작 시 자동으로 YouTube 방송을 만들고, 종료 시 중계 작업과 YouTube 방송을 끝낸다
- 앱 서버 권한(IAM): `ecs:RunTask`, `ecs:StopTask`, `ecs:DescribeTasks`, `iam:PassRole`(작업 실행 역할)
- 끊김 복구: 입력이 끊기면 중계 작업이 2초마다 다시 연결하고, 30분 동안 계속 실패하면 스스로 끝낸다. 방송 중에 작업이 사라지면 방송 자동 종료 크론(5분)과 K-LIVE 앱 재연결 때 `ecs:DescribeTasks`로 확인해 같은 YouTube 방송으로 다시 띄운다. 이 권한이 없으면 자동 복구만 동작하지 않는다
- YouTube: 서비스 Google 프로젝트에서 YouTube Data API v3 사용, OAuth 동의 화면 `youtube.force-ssl` 범위(기존 채팅 연동과 동일)

## 3. YouTube 채팅 연동 (서비스 공용 쿼터)
- 셀러 API 키는 더 이상 쓰지 않는다. 앱 환경변수 `YOUTUBE_API_KEY`(서비스 Google 프로젝트 키) 하나로 모든 셀러의 채팅을 읽는다
- `YOUTUBE_DAILY_QUOTA`: 하루 한도(기본 10000). Google 증설 승인 후 승인된 값으로 올린다
- `YOUTUBE_CHAT_MIN_INTERVAL_MS`: 채팅 읽기 최소 간격(기본 6000). 사용률 50/75/90% 를 넘으면 2/4/10배로 늘고, 97% 이상이면 멈춘다
- 중계 서버(위 2번)가 없어도, 셀러가 [송출 설정]의 YouTube 연동을 켜고 프리즘·OBS에서 YouTube로 직접 송출하면 그 방송의 채팅을 서로 잇는다(`lib/youtube/directChat.ts`). 방송을 찾는 동안 1분에 1단위를 쓴다. 중계 서버를 설치한 뒤에는 중계가 우선한다
- 사용량은 `youtube_quota_usage` 테이블에 날짜(태평양 시간)별로 쌓이고, 최고관리자 '숏폼 관리 > 현황 · YouTube 쿼터' 에서 본다

## 4. 자체 송출(AWS IVS) 끊김 대비 설정
- 녹화 설정(Recording configuration)의 **다시 연결 허용 시간(recording reconnect window)** 을 120초로 둔다(최대 300초). 기본값 0초면 방송이 잠깐 끊겼다 이어질 때마다 녹화가 새로 나뉘어 다시보기·돌려보기에 마지막 조각만 남는다
- 이 시간을 넘겨 끊기거나, 끊긴 뒤 화면 크기·프레임·코덱이 달라지면 녹화는 나뉜다. 반대로 한 방송을 끝내고 이 시간 안에 다른 방송을 시작하면 두 방송이 한 녹화에 섞여 다시보기로 쓰지 않으므로 무조건 길게 두지 않는다. 다시보기도 종료 뒤 이 시간만큼 늦게 올라온다
- 이미 만든 녹화 설정은 이 값을 바꿀 수 없으므로 새로 만들어 `IVS_RECORDING_CONFIG_ARN`을 바꾸고, 기존 셀러 채널에도 새 설정을 연결한다
- EventBridge 규칙은 `IVS Stream State Change`의 Stream Start·Stream End와 `IVS Recording State Change`의 Recording Start·Recording End를 `/api/live/ivs-events`로 보낸다. Stream End가 있어야 방송 중 영상 끊김 알림이 15초 안팎으로 간다. 없으면 자동 종료 크론이 돌 때 간다

## 5. 테이블
- 로컬: `cd app && npm run db:local` 이 `prisma/schema.prisma` 기준으로 테이블을 맞춘다
- 기존 테이블은 바꾸지 않는다(새 테이블만 추가)
