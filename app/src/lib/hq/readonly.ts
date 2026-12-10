// 원본 운영 DB를 읽기 전용으로 붙여 보던 미리보기 기능은 K 라이브 박스에서 쓰지 않는다. 항상 꺼져 있다.
export const isReadonlyPreview = () => false;

const READ_ACTIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);
export async function readonlyPreviewQuery(
  params: { action: string; model?: string },
  next: (params: any) => Promise<any>,
) {
  if (!params.model || !READ_ACTIONS.has(params.action))
    throw new Error(
      "개발 미리보기에서는 운영 DB 변경 및 원시 SQL 실행이 차단됩니다.",
    );
  return next(params);
}
