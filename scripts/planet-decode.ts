
import { readOsmPbf } from "@osmix/pbf";

const PLANET_URL =
  "https://osm-planet-eu-central-1.s3.eu-central-1.amazonaws.com/planet/pbf/2026/planet-261228.osm.pbf";

console.log("🌍 NSI Collector - PBF Decoding Test");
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

console.log("Looking for the first DenseNodes block...");

let blockCount = 0;
let decoded = false;

for await (const block of blocks) {
  blockCount++;

  const group = block.primitivegroup.find(
    (group) => group.dense,
  );

  if (!group?.dense) {
    continue;
  }

  const dense = group.dense;

  console.log(`Found DenseNodes in block ${blockCount}`);

  console.log({
    nodeCount: dense.id.length,

    granularity: block.granularity,
    latOffset: block.lat_offset,
    lonOffset: block.lon_offset,

    stringTableSize: block.stringtable.length,
    stringTableSample: block.stringtable
      .slice(0, 40)
      .map((value) => new TextDecoder().decode(value)),

    firstNodeData: {
      id: dense.id.slice(0, 5),
      lat: dense.lat.slice(0, 5),
      lon: dense.lon.slice(0, 5),
      keysVals: dense.keys_vals.slice(0, 40),
    },
  });

  decoded = true;
  break;
}

if (!decoded) {
  throw new Error("No DenseNodes found in the PBF stream.");
}

console.log("PBF decoding test completed!");
