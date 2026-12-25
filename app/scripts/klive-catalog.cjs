const {
  beautyNames,
  beautyKeys,
  beautyLabels,
  beautyPreset,
  colors,
  faceNames,
  faceArt,
  blankScene,
} = require("../src/lib/klive/model");
const { particleArt } = require("../src/lib/klive/art");
const { templates } = require("../src/lib/klive/templates");
const { writeFileSync } = require("node:fs");
writeFileSync(
  process.argv[2],
  JSON.stringify({
    beautyNames,
    beautyKeys,
    beautyLabels,
    presets: beautyNames.map((_, i) => beautyPreset(i)),
    colors,
    faceNames,
    faceArt,
    particleArt,
    templates,
    blank: blankScene(),
  }),
);
