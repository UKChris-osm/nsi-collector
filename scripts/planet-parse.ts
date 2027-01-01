import { readOsmPbf } from "@osmix/pbf";

const PLANET_URL =
  "https://osm-planet-eu-central-1.s3.eu-central-1.amazonaws.com/planet/pbf/2026/planet-261228.osm.pbf";

console.log("🌍 NSI Collector - PBF Parsing Test");
console.log("Connecting to S3...");

const response = await fetch(PLANET_URL);

if (!response.ok || !response.body) {
  throw new Error(`S3 request failed: ${response.status}`);
}

console.log(`HTTP Status: ${response.status}`);
console.log("Reading PBF header...");

const { header, blocks } = await readOsmPbf(response.body);

console.log("PBF header successfully decoded!");
console.log(header);

console.log("Reading first PBF blocks...");

let blockCount = 0;

for await (const block of blocks) {
  blockCount++;

  console.log(`Block ${blockCount}:`);

  console.log({
  stringTableSize: block.stringtable.length,
  groupCount: block.primitivegroup.length,
  firstGroup: {
    nodes: block.primitivegroup[0].nodes.length,
    ways: block.primitivegroup[0].ways.length,
    relations: block.primitivegroup[0].relations.length,
    dense: block.primitivegroup[0].dense,
  },
});

  if (blockCount >= 3) {
    break;
  }
}

console.log("PBF block test completed!");
