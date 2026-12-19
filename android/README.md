# K-LIVE 셀러 송출 앱

기존 K 라이브 박스의 셀러 개인 채널과 웹에서 생성한 IVS 방송만 연결한다. 방송을 준비할 때는 비공개 연습 화면을 사용할 수 있다. APK와 서명 파일은 저장소에 넣지 않는다.

## 로컬 빌드

모든 명령은 저장소의 `app` 폴더에서 실행한다. JDK 17, Android SDK 36, Gradle 9.3.1과 프로젝트의 Node 환경을 사용한다. Windows에서는 한글 경로가 테스트 JVM에 전달되도록 Gradle의 시스템 기본 인코딩을 유지한다.

```sh
npm ci
npm run db:local
gradle -p ../android assembleDebug testDebugUnitTest lintDebug
npm run dev
```

다른 터미널에서 `adb reverse tcp:3099 tcp:3099`로 테스트 기기와 전용 개발 서버를 연결한다. 개발 APK는 루프백에서만 HTTP를 허용한다. 개발 APK의 패키지명 끝에는 `.debug`가 붙고 설치 이름은 ‘K-LIVE 테스트’다. 앱을 설치한 휴대폰이 PC와 연결돼 있어야 한다. 외부 AWS 접근을 차단한 전용 로컬 서버에서는 실송출이 거절되는 것이 정상이다.

1. 웹 셀러 대시보드의 **K-LIVE APK 다운로드**에서 설치 파일을 받는다. **사용법 보기**에서 설치, 연결, 방송, 효과와 도움말을 확인한다.
2. PC의 **로그인 QR · 기기 관리**에서 QR을 만들고 휴대폰에서 스캔한다. 두 화면의 확인 번호가 같을 때만 PC에서 승인하고 앱에서 연결을 완료한다. 방송을 미리 선택하려면 해당 방송의 **송출 설정 → K-LIVE 앱**에서 QR을 만든다.
3. **라이브 커머스 → 오버레이 관리 → K-LIVE 편집기**에서 연습 화면이나 방송을 선택한다. 다른 기기가 먼저 설정을 변경한 경우 보관함에 내 작업을 저장하고 최신본을 받는다.
4. 시청자의 웹 구매 알림이 기본값이다. 앱 영상으로 보낸 자막과 가격 및 구매 알림은 녹화와 동시 송출에도 남으므로 적용 전 확인한다. 외부 송출의 구매 소스에만 표시하려면 외부 출력을 선택한다.

## 구성 및 보호 동작

- Camera2의 입력을 OpenGL ES에서 세로 720×1280으로 합성하고 [Amazon IVS Broadcast SDK의 사용자 이미지 입력](https://docs.aws.amazon.com/ivs/latest/LowLatencyUserGuide/broadcast-android-use-cases.html)으로 전달한다. 얼굴 추적기는 180×320 입력에서 별도 스레드로 동작한다. 발열이 올라가면 추적 및 애니메이션 갱신을 줄인다.
- 셀러·방송 소유권을 API에서 매번 확인한다. 기기 토큰은 회전시키며 장기 토큰은 Android Keystore의 키로 암호화한다. 기기별 해제는 PC에서 한다. QR에는 일회용 난수만 포함한다.
- 신호가 없을 때만 연결 권한을 발급하고 동일 셀러의 동시 시도는 DB에서 직렬화한다. 앱은 가림 화면으로 전송을 시작하고 새 신호 확인 후 웹을 공개한다. 기존 방송을 끊는 IVS 호출은 사용하지 않는다. 종료 요청은 본인 기기에 발급된 권한과 마지막 신호가 일치할 때만 처리한다.
- 셀러별 변경 알림에는 화면 설정이나 인증정보를 싣지 않는다. PC와 앱은 SSE 알림 후 해당 계정의 최신 버전을 다시 조회한다. 서버 프로세스가 여러 개가 되면 이벤트 중계기를 추가해야 한다. 적용 확인은 약 24초마다 갱신하고 90초 뒤 만료된다. 매출 정보가 필요한 송출에서만 판매 현황을 가져온다.
- 앱과 웹 디자인 목록은 `scripts/klive-catalog.cjs`가 같은 원본에서 읽는다. 실시간 영상의 얼굴 추적 모델은 [Google Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)에 제공되는 float16 버전 1을 빌드 시 내려받고 SHA-256을 확인한다. 새 모델 배포 시 사용 조건과 해시를 검토한다.
- 사진 스티커는 구매 알림에서 실제 사진을 고른 뒤 얼굴 맞춤, 전체 보기, 꽉 채우기를 선택한다. 칼선 스티커에서는 인물 분리를 해제할 수 있다. 모델과 WebAssembly는 사이트에서 받고 사진과 좌표는 기기에서 처리한다. 사용자가 저장할 때 완성한 스티커만 업로드하며 원본 보관은 선택 사항이다.

## 회귀 점검

웹 개발 서버와 전용 개발 DB가 실행 중인 상태로 점검한다. 모의 송출 점검에서는 임시 셀러와 가상 신호를 사용하며 실제 결제·알림·동시 송출 호출은 하지 않는다.

```sh
node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/klive-tests.cjs
node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/klive-signal-tests.cjs
node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/klive-photo-tests.cjs
npm run test:group-stock
npm run build
```

## 정식 파일 준비

정식 배포에는 회사가 보관하는 서명 키와 전용 HTTPS 서비스 주소가 필요하다. 키와 암호는 빌드 환경의 비밀 저장소에서만 `KLIVE_KEYSTORE`, `KLIVE_STORE_PASSWORD`, `KLIVE_KEY_ALIAS`, `KLIVE_KEY_PASSWORD`로 전달한다. 빌드 인수는 `gradle -p ../android assembleRelease -PkliveOrigin=https://승인된호스트`에서 실제 호스트로 교체한다.

별도 배포 승인 후 웹의 네 개 추가 테이블과 Prisma Client, 로컬 모델 경로, SSE 프록시의 버퍼링 해제 및 APK 전송 크기를 확인한다. 운영 서버의 비공개 파일 경로는 `app/.klivebox/releases/K-LIVE-{versionCode}.apk`이고 `KLIVE_APK_VERSION`과 `KLIVE_APK_CODE`를 앱의 버전과 일치시킨다. 빌드마다 versionCode를 올리고 같은 서명 키를 사용한다. 정식 파일이 없으면 다운로드 메뉴에서 준비 중으로 안내한다.

실제 기기에서 전·후면 회전, 좌우 반전, 마이크와 음소거, 화면 잠금과 앱 전환, 네트워크 전환, 발열, 영상과 소리의 동기, 권한 철회, IVS 재연결, PRISM·OBS 공존, 구매·품절·포인트·녹화 결과를 확인한 뒤 배포 여부를 결정한다. 카메라와 마이크의 백그라운드 동작은 기기와 운영체제에 따라 제한될 수 있다.
