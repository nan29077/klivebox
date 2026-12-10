# YouTube 동시 송출 중계 — 자체 송출(IVS) 재생 주소를 받아 YouTube RTMP 로 그대로 내보낸다(재인코딩 없음).
# ECS Fargate 작업으로 방송마다 하나씩 실행되고, 방송이 끝나면 앱이 작업을 멈춘다.
FROM alpine:3.20
RUN apk add --no-cache ffmpeg bash
COPY relay.sh /relay.sh
RUN chmod +x /relay.sh
ENTRYPOINT ["/relay.sh"]
