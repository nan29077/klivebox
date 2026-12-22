#!/bin/bash
# 환경변수: INPUT_URL(IVS 재생 HLS), OUTPUT_URL(rtmp://a.rtmp.youtube.com/live2/스트림키)
# 송출이 잠깐 끊겨도 30분 동안 다시 붙는다(2초 간격 — 끊김 뒤 유튜브 화면이 빨리 돌아오게).
set -u
end=$(( $(date +%s) + 12*3600 ))
fails=0
lost=0
while [ "$(date +%s)" -lt "$end" ]; do
  ffmpeg -hide_banner -loglevel warning -re -i "$INPUT_URL" -c copy -f flv "$OUTPUT_URL" && fails=0 || fails=$((fails+1))
  now=$(date +%s)
  [ "$fails" -eq 0 ] && lost=0
  [ "$fails" -eq 1 ] && lost=$now
  [ "$fails" -gt 0 ] && [ $(( now - lost )) -gt 1800 ] && exit 1
  sleep 2
done
