import { findBuildingV2 } from "./buildingV2";
import { buildingDesigns, type MainConcept } from "./mainConcept";
import { regularDesign } from "./regular";
import { scrollTheme, type InfoTheme } from "./landingInfo";

type Design =
  | MainConcept
  | { layout: "regular"; regular: MainConcept["regular"] }
  | { layout: "building-v2"; v2: MainConcept["v2"] };

// PC에서도 미리보기와 층별 안내에서 보고 있던 디자인을 그대로 쓴다.
export function landingInfoTheme(concept: Design): InfoTheme {
  switch (concept.layout) {
    case "regular": {
      const { id, paper, ink, accent, radius, dark } = regularDesign(concept.regular)!;
      return { query: "layout=regular&regular=" + id, paper, ink, accent, radius, dark, regular: id };
    }
    case "building-v2": {
      const { id, paper, accent } = findBuildingV2(concept.v2)!;
      return { query: "layout=building-v2&v2=" + id, paper, ink: "#322b22", accent, radius: 23 };
    }
    case "building": {
      const { id, color } = buildingDesigns.find((item) => item.id === concept.building)!;
      return {
        query: "layout=building&building=" + id + "&side=" + concept.side,
        paper: "color-mix(in srgb, " + color + " 22%, #efe6d8)",
        ink: "#2b2620",
        accent: "color-mix(in srgb, " + color + " 28%, #2a2219)",
        radius: 14,
      };
    }
    case "scroll":
      return scrollTheme;
  }
}
