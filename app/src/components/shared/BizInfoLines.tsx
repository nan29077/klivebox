// 사업자 정보 줄. 값이 빈 칸은 이름과 구분선까지 숨기고, 전부 비어 있으면 준비 중 안내만 보여 준다.
type Field = [label: string, value: string | null | undefined];

export default function BizInfoLines({
  lines,
  labelClass,
  sepClass,
  lineClass,
}: {
  lines: Field[][];
  labelClass: string;
  sepClass: string;
  lineClass?: string;
}) {
  const shown = lines
    .map((line) => line.filter(([, v]) => typeof v === "string" && v.trim() !== ""))
    .filter((line) => line.length > 0);
  if (!shown.length) return <p className={lineClass}>사업자 정보는 준비 중입니다.</p>;
  return (
    <>
      {shown.map((line, i) => (
        <p key={i} className={lineClass}>
          {line.map(([label, value], j) => (
            <span key={label}>
              {j > 0 && <span className={`mx-1.5 ${sepClass}`}>|</span>}
              <span className={labelClass}>{label}</span> {value}
            </span>
          ))}
        </p>
      ))}
    </>
  );
}
