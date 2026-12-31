// 한국 날짜 도우미. 서버·브라우저의 시간대와 상관없이 같은 값을 돌려준다.

/** 한국 날짜 "YYYY-MM-DD" */
export const kstYmd = (d: Date | string | number = new Date()) =>
  new Date(new Date(d).getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 한국 연월 "YYYY-MM" */
export const kstYm = (d: Date | string | number = new Date()) => kstYmd(d).slice(0, 7);

/** 시작일 0시부터 종료일이 끝날 때까지(둘 다 포함)를 조회용 시각으로 바꾼다. end 는 다음 날 0시(미포함). */
export function kstDayRange(startYmd: string, endYmd: string) {
  return {
    start: new Date(`${startYmd}T00:00:00+09:00`),
    end: new Date(new Date(`${endYmd}T00:00:00+09:00`).getTime() + 24 * 3600_000),
  };
}
