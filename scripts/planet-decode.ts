
import { readOsmPbf } from "@osmix/pbf";

const PLANET_URL =
  "https://osm-planet-eu-central-1.s3.eu-central-1.amazonaws.com/planet/pbf/2026/planet-261228.osm.pbf";

const NODE_LIMIT = 5;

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

console.log("Looking for DenseNodes...");

const decoder = new TextDecoder();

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

  // Osmix uses 10,000,000 as the default granularity.
  const granularity = block.granularity ?? 10_000_000;

  // Offsets are already represented in degrees by Osmix.
  const latOffset = block.lat_offset ?? 0;
  const lonOffset = block.lon_offset ?? 0;

  // Decode the block-local string table.
  const stringTable = block.stringtable.map(
    (value) => decoder.decode(value),
  );

  console.log(`Found DenseNodes in block ${blockCount}`);
  console.log(`Decoding first ${NODE_LIMIT} nodes...`);

  let id = 0;
  let lat = 0;
  let lon = 0;
  let tagIndex = 0;

  const nodes = [];

  for (
    let i = 0;
    i < Math.min(NODE_LIMIT, dense.id.length);
    i++
  ) {
    // Reconstruct delta-encoded values.
    id += dense.id[i];
    lat += dense.lat[i];
    lon += dense.lon[i];

    // Convert coordinates into decimal degrees.
    const latitude = latOffset + lat / granularity;
    const longitude = lonOffset + lon / granularity;

    // Decode this node's tags.
    const tags: Record<string, string> = {};

    while (
      tagIndex < dense.keys_vals.length &&
      dense.keys_vals[tagIndex] !== 0
    ) {
      const keyIndex = dense.keys_vals[tagIndex++];
      const valueIndex = dense.keys_vals[tagIndex++];

      const key = stringTable[keyIndex];
      const value = stringTable[valueIndex];

      if (key === undefined || value === undefined) {
        throw new Error(
          `Invalid string table reference in node ${id}`,
        );
      }

      tags[key] = value;
    }

    // Skip the zero separator between nodes.
    if (tagIndex < dense.keys_vals.length) {
      tagIndex++;
    }

    nodes.push({
      id,
      latitude,
      longitude,
      tags,
    });
  }

  console.log(JSON.stringify({
    granularity,
    latOffset,
    lonOffset,
    stringTableSize: stringTable.length,
    decodedNodeCount: nodes.length,
    nodes,
  }, null, 2));

  decoded = true;
  break;
}

if (!decoded) {
  throw new Error("No DenseNodes found in the PBF stream.");
}

console.log("PBF decoding test completed!");
