# K-LIVE 셀러 송출 앱

셀러 개인 채널과 파트너·에이전시의 개별 방송실에서 웹으로 생성한 자체 송출(IVS) 방송을 연결한다. 방송을 준비할 때는 비공개 연습 화면을 사용할 수 있다. APK와 서명 파일은 저장소에 넣지 않는다.

## 로컬 빌드

모든 명령은 저장소의 `app` 폴더에서 실행한다. JDK 17, Android SDK 36, Gradle 9.3.1과 프로젝트의 Node 환경을 사용한다. Windows에서는 한글 경로가 테스트 JVM에 전달되도록 Gradle의 시스템 기본 인코딩을 유지한다.

```sh
npm ci
npm run db:local
gradle -p ../android assembleDebug testDebugUnitTest lintDebug
npm run dev
```

개발 APK는 루프백에서만 HTTP를 허용한다. 패키지명은 `.debug`로 끝나고 설치 이름은 ‘K-LIVE 테스트’다.

- 기본 빌드는 개발 PC에서 `adb reverse tcp:3099 tcp:3099`로 기기를 연결한다.
- USB 없이 테스트하려면 외부에서 접근 가능한 K 라이브 박스 전용 HTTPS 주소를 확인하고 `gradle -p ../android assembleDebug -PkliveOrigin=https://승인된호스트`로 빌드한다. 서버와 터널이 켜져 있어야 하며 임시 주소가 바뀌면 새 주소로 다시 빌드해 설치한다. 테스트에는 전용 점검 계정만 사용한다. 운영 계정과 운영 키를 개발 서버에 넣지 않는다.
- 앱 로그인 화면에서 연결 주소를 확인한다. 전용 개발 서버에서 IVS가 꺼져 있으면 라이브 생성과 상품 관리, 카메라 연습까지 가능하다. 실제 송출과 공개는 차단된다.

1. 웹 셀러 대시보드의 **방송 앱 받기**에서 설치 파일을 받는다. **사용법 보기**에서 설치, 연결, 방송, 효과와 도움말을 확인한다.
2. PC 셀러 대시보드에서 **앱 로그인 QR**을 누르면 60초 동안 한 번만 쓸 수 있는 QR이 표시된다. 휴대폰에서 스캔한 뒤 두 화면의 확인 번호가 같을 때만 PC에서 승인하고 앱에서 연결을 완료한다. **연결 기기**에서 로그인한 휴대폰을 확인하거나 연결을 해제할 수 있다. 방송을 미리 선택하려면 해당 방송의 **송출 설정 → K-LIVE 앱**에서 방송 연결 QR을 만든다.
3. **라이브 커머스 → 오버레이 관리 → K-LIVE 편집기**에서 연습 화면이나 방송을 선택한다. 다른 기기가 먼저 설정을 변경한 경우 보관함에 내 작업을 저장하고 최신본을 받는다.
4. 시청자의 웹 구매 알림이 기본값이다. 앱 영상으로 보낸 자막과 가격 및 구매 알림은 녹화와 동시 송출에도 남으므로 적용 전 확인한다. 외부 송출의 구매 소스에만 표시하려면 외부 출력을 선택한다.

## 0.5.0 휴대폰 방송실

- 개인 셀러, 승인된 파트너와 에이전시는 이메일로 직접 로그인한다. 운영자 계정은 방송 중인 방이 있으면 최근에 시작한 방을 먼저 열고, 상단 번호로 방을 옮긴다. 전환 시 인증을 갱신하며 송출 중에는 전환할 수 없다. 웹에서 QR로 승인받은 기기는 해당 방에만 연결된다.
- 앱의 **새 라이브**에서 제목, 채널의 진행 셀러, 상품을 선택한다. 라이브를 만들면 방송 준비 화면이 열린다. 목록 또는 카메라 화면의 **상품 관리**에서 상품을 교체한다. 다른 기기가 먼저 상품을 변경했다면 다시 열어 확인한다.
- 전용 DB에 `app/prisma/klivebox-studio-owner.sql`의 선택 필드가 필요하다. 개발 DB에서는 `npm run db:local`이 변경분을 대조한 뒤 추가한다. 기존 QR 기기와 개인 계정은 전환 권한을 갖지 않는다.
- 방송실 목록은 앱으로 돌아올 때와 목록을 보고 있는 동안 20초마다 갱신한다. 로그인한 상태에서도 하단 **QR 연결**로 방송실에 연결할 수 있다.
- 웹에서 이미 시작한 자체 송출 방송은 앱에서 해당 방송을 열어 **송출 연결**을 누른다. 다른 장비가 이미 송출 중이면 연결을 차단한다. 웹의 **송출 설정**에서 방송 중에도 PRISM과 OBS 연결 정보를 확인할 수 있다.
- 외부 영상이 연결된 방송은 앱에서 상품을 관리할 수 있다. 영상이 연결되지 않은 방송은 전용 IVS 설정을 마치고 전환을 확인한 뒤 앱으로 송출할 수 있다.
- 로컬 테스트 계정으로 두 채널을 준비한 뒤 `node --env-file=.env --require=./scripts/klivebox-local-network.cjs scripts/live-tests/host-room-app.cjs`로 10개 방송실과 QR 접근 범위, 기기 해제, APK 응답을 확인한다.

## 편집과 송출

- 안드로이드에서는 K-LIVE 앱을 설치하면 주소와 키를 입력하지 않고 방송을 선택할 수 있다. PC는 OBS 또는 PRISM, iPhone은 PRISM 등 외부 송출 앱에 송출 설정의 RTMPS 주소와 키를 사용한다. iPhone용 K-LIVE는 추후 출시 예정이다.
- 한 셀러의 자체 채널은 한 번에 한 곳에서 송출한다. 기존 영상 신호가 있으면 앱의 새 연결을 거절한다. 앱 송출 권한이 유효할 때는 송출 설정에서 키 확인과 수동 재발급을 막는다. 기존 프로그램에 저장된 키는 계속 존재하므로 외부 프로그램에서 별도로 송출을 시작하지 않는다. 방송을 마치고 신호가 사라지면 다음 방송에서 방식을 바꿀 수 있다. 채팅·상품·효과 관리와 이미 수신한 영상의 외부 채널 동시 송출은 별개다.
- 모바일 편집기에서는 추가, 편집, 레이어를 전환한다. 여러 개 선택을 켜면 Shift 없이도 그룹화할 수 있다. 글자 레이어의 고급 문자 효과에서 6가지 시안을 골라 깊이, 색, 발광, 강조 단어를 조절한다. 줄바꿈과 자동 맞춤을 따로 켤 수 있다. PC와 휴대폰의 기본 글꼴에 따라 획과 줄바꿈 위치는 약간 달라질 수 있다.
- 프레임에 GIF 또는 움직이는 WebP를 올리면 브라우저가 첫 장과 투명 PNG 프레임 모음을 만든다. 원본 6MB, 90장, 한 장 400만 화소, 전체 6,400만 화소까지다. 프레임 모음은 최대 1200×1200으로 축소하고 각 프레임 시간은 40ms~60초로 제한한다. 브라우저에 ImageDecoder가 없으면 호환 안내가 나온다. 구버전 앱에는 첫 장이 보인다. 전체 레이어의 디코딩 이미지가 24MiB를 넘으면 기존 화면을 유지한다.
- 뷰티에서 17개 항목과 보정 전체 강도, 볼과 입술 색상을 설정한다. 카메라 좌표는 얼굴 각도를 보정하고 눈과 입 주변은 피부 보정에서 제외한다. 상품 원색 보호는 추정 얼굴 영역으로 색감 적용을 제한한다. 얼굴 앞을 상품이 가릴 때의 결과는 실제 기기에서 확인한다.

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
node --env-file=.env --require=./scripts/klivebox-local-network.cjs scripts/live-tests/mobile-broadcast.cjs
node --env-file=.env --require=./scripts/klivebox-local-network.cjs scripts/live-tests/tunnel-redirect.cjs
node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/klive-tests.cjs
node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/klive-signal-tests.cjs
node --env-file=.env --require=./scripts/klivebox-local-network.cjs --import tsx scripts/klive-photo-tests.cjs
node --import tsx scripts/klive-render-tests.cjs
npm run test:group-stock
npm run build
```

렌더링 테스트는 Chrome(필요시 CHROME_PATH 지정)과 WebGL에서 카메라 대신 테스트용 색상 텍스처를 사용한다. 안드로이드 전용 카메라 텍스처와 실제 인물 추적은 기기 점검 대상이다.

## 정식 파일 준비

정식 배포에는 회사가 보관하는 서명 키와 전용 HTTPS 서비스 주소가 필요하다. 키와 암호는 빌드 환경의 비밀 저장소에서만 `KLIVE_KEYSTORE`, `KLIVE_STORE_PASSWORD`, `KLIVE_KEY_ALIAS`, `KLIVE_KEY_PASSWORD`로 전달한다. 빌드 인수는 `gradle -p ../android assembleRelease -PkliveOrigin=https://승인된호스트`에서 실제 호스트로 교체한다.

별도 배포 승인 후 웹의 네 개 추가 테이블과 Prisma Client, 로컬 모델 경로, SSE 프록시의 버퍼링 해제 및 APK 전송 크기를 확인한다. 운영 서버의 비공개 파일 경로는 `app/.klivebox/releases/K-LIVE-{versionCode}.apk`이고 `KLIVE_APK_VERSION`과 `KLIVE_APK_CODE`를 앱의 버전과 일치시킨다. 빌드마다 versionCode를 올리고 같은 서명 키를 사용한다. 정식 파일이 없으면 다운로드 메뉴에서 준비 중으로 안내한다.

실제 기기에서 전·후면 회전, 좌우 반전, 마이크와 음소거, 화면 잠금과 앱 전환, 네트워크 전환, 발열, 영상과 소리의 동기, 권한 철회, IVS 재연결, PRISM·OBS 공존, 구매·품절·포인트·녹화 결과를 확인한 뒤 배포 여부를 결정한다. 카메라와 마이크의 백그라운드 동작은 기기와 운영체제에 따라 제한될 수 있다.
