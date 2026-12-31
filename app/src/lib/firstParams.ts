type Raw = Record<string, string | string[] | undefined>;

/**
 * 주소 뒤에 같은 이름이 두 번 붙으면(?q=가&q=나) Next 는 값을 배열로 준다.
 * 문자열로만 다루는 화면이 오류로 멈추지 않게 첫 값만 남긴다.
 */
export function firstParams<T extends object>(params: T | undefined): T {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries((params ?? {}) as Raw)) out[k] = Array.isArray(v) ? v[0] : v;
  return out as T;
}
