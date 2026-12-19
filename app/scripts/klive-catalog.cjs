const {
  beautyNames,
  beautyPreset,
  colors,
  faceNames,
  faceArt,
  blankScene,
} = require("../src/lib/klive/model");
const { templates } = require("../src/lib/klive/templates");
const { writeFileSync } = require("node:fs");
writeFileSync(
  process.argv[2],
  JSON.stringify({
    beautyNames,
    presets: beautyNames.map((_, i) => beautyPreset(i)),
    colors,
    faceNames,
    faceArt,
    templates,
    blank: blankScene(),
  }),
);
