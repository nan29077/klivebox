// 개발 미리보기에서만 활성화한다. 운영 환경에는 적용하지 않는다.
export const isReadonlyPreview = () =>
  process.env.NODE_ENV === "development" &&
  process.env.IZBEAU_LOCAL_PREVIEW === "1" &&
  process.env.IZBEAU_DB_READONLY === "1";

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
