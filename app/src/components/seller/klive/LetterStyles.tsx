import { layerSchema, type Layer } from "@/lib/klive/model";
import { Title } from "./Title";
import c from "./Editor.module.css";

const looks: [string, Partial<Layer>][] = [
  [
    "골드 입체",
    {
      depth: 7,
      depthColor: "#a55914",
      outline: 2,
      line: "#7b3f17",
      gradient: true,
      color: "#fffde6",
      color2: "#f6bb41",
      gradientAngle: 90,
    },
  ],
  [
    "네온 사인",
    {
      shine: true,
      neon: 18,
      color2: "#50ecff",
      outline: 2,
      line: "#0595b9",
      shadow: 9,
      shade: "#48dfff",
      dx: 0,
      dy: 0,
    },
  ],
  [
    "팝 스티커",
    {
      outline: 5,
      outline2: 4,
      line: "#ffffff",
      color: "#e64178",
      color2: "#c62053",
      depth: 10,
      depthColor: "#731348",
      motion: 11,
    },
  ],
  [
    "오로라",
    {
      gradient: true,
      gradientAngle: 28,
      color: "#7bffda",
      color2: "#c29eff",
      motion: 18,
    },
  ],
  [
    "빛나는 실버",
    { font: 1, shadow: 5, color: "#abd4ff", color2: "#e3efff", motion: 17 },
  ],
  [
    "필름 자막",
    { font: 1, shadow: 6, shade: "#010611", outline: 2, motion: 10 },
  ],
];
const base = layerSchema.parse({
  id: "style",
  kind: "text",
  size: 48,
  w: 42,
  h: 8,
  text: "라이브",
  style: 0,
});
export function LetterStyles({
  patch,
}: {
  patch: (l: Partial<Layer>) => void;
}) {
  return (
    <div className={c.looks}>
      {looks.map(([name, style]) => (
        <button
          type="button"
          key={name}
          onClick={() =>
            patch({
              font: 0,
              bold: true,
              gradient: false,
              color: "#ffffff",
              color2: "#ffdb76",
              line: "#102142",
              outline: 0,
              outline2: 0,
              shadow: 0,
              dx: 0,
              dy: 2,
              shade: "#102142",
              depth: 0,
              shine: false,
              motion: 0,
              ...style,
            })
          }
        >
          <span>
            <Title l={{ ...base, ...style }} text="라이브" epoch={0} />
          </span>
          {name}
        </button>
      ))}
    </div>
  );
}
