// K 라이브 박스 앱과 같은 서버에서 실행한다. 등록 절차는 docs/LIVE_POINTS_BILLING.md 11절 참고.
async function runLiveCron(job, { CRON_SECRET, KLIVEBOX_CRON_PORT }) {
  if (job !== "live-auto-end" && job !== "live-notices") throw new Error("라이브 예약 작업 이름을 확인하세요.");
  if (!CRON_SECRET?.trim()) throw new Error("CRON_SECRET 설정이 필요합니다.");
  const port = Number(KLIVEBOX_CRON_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("KLIVEBOX_CRON_PORT 설정을 확인하세요.");

  const res = await fetch(`http://127.0.0.1:${port}/api/cron/${job}`, {
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
    redirect: "error",
    signal: AbortSignal.timeout(125_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json().catch(() => null);
  if (data?.ok !== true) throw new Error("작업 응답을 확인하세요.");

  // 일부 방송만 실패하면 API도 HTTP 200을 반환한다. 개별 방송 정보는 로그에 남기지 않는다.
  if (job === "live-auto-end") {
    if (data.errors.length) throw new Error(`방송 종료 처리 오류 ${data.errors.length}건`);
    return `조회 ${data.checked}건, 종료 ${data.ended.length}건, 신호 확인 보류 ${data.skippedIvs}건`;
  }
  const failed = Object.values(data.results).filter(r => typeof r === "string" ? r.startsWith("error:") : r.state === "FAILED");
  if (failed.length || data.stuckFailed) {
    throw new Error(`발송 처리 오류 ${failed.length}개 방송, 장기 미응답 ${data.stuckFailed}건`);
  }
  return `대기열 확인 ${data.lives}개 방송`;
}

if (require.main === module) {
  const job = process.argv[2];
  runLiveCron(job, process.env).then(
    summary => console.log(new Date().toISOString(), job, summary),
    error => {
      console.error(new Date().toISOString(), job, error.message);
      process.exitCode = 1;
    },
  );
}

module.exports = { runLiveCron };
