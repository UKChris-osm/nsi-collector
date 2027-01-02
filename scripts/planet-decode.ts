import { readOsmPbf, type OsmPbfBlock,} from "@osmix/pbf";
import { PLANET_URL } from "./config";

const NODE_LIMIT = 100000000;
const WAY_LIMIT = 5;
const RELATION_LIMIT = 5;
const REFERENCE_LIMIT = 20;

type TagMap = Record<string, string>;

const decoder = new TextDecoder();

function getString(
  stringTable: string[],
  index: number,
  context: string,
): string {
  const value = stringTable[index];

  if (value === undefined) {
    throw new Error(
      `Invalid string table index ${index} in ${context}`,
    );
  }

  return value;
}

// Decode the parallel key/value arrays used by ordinary
// nodes, ways and relations.
function decodeTags(
  keys: number[],
  vals: number[],
  stringTable: string[],
  context: string,
): TagMap {
  if (keys.length !== vals.length) {
    throw new Error(
      `Mismatched tag arrays in ${context}`,
    );
  }

  const tags: TagMap = {};

  for (let i = 0; i < keys.length; i++) {
    const key = getString(
      stringTable,
      keys[i],
      context,
    );

    const value = getString(
      stringTable,
      vals[i],
      context,
    );

    tags[key] = value;
  }

  return tags;
}

// DenseNodes store all node tags in one packed array.
// A zero value separates the tags belonging to each node.
function decodeDenseTags(
  keysVals: number[],
  stringTable: string[],
  state: { index: number },
  nodeId: number,
): TagMap {
  const tags: TagMap = {};

  while (
    state.index < keysVals.length &&
    keysVals[state.index] !== 0
  ) {
    if (state.index + 1 >= keysVals.length) {
      throw new Error(
        `Incomplete tag pair for DenseNode ${nodeId}`,
      );
    }

    const keyIndex = keysVals[state.index++];
    const valueIndex = keysVals[state.index++];

    const key = getString(
      stringTable,
      keyIndex,
      `DenseNode ${nodeId}`,
    );

    const value = getString(
      stringTable,
      valueIndex,
      `DenseNode ${nodeId}`,
    );

    tags[key] = value;
  }

  // Every DenseNode has a zero separator,
  // including nodes without tags.
  if (
    state.index >= keysVals.length ||
    keysVals[state.index] !== 0
  ) {
    throw new Error(
      `Missing tag separator for DenseNode ${nodeId}`,
    );
  }

  state.index++;

  return tags;
}

function decodeBlockStringTable(block: OsmPbfBlock) {
  return block.stringtable.map(
    (value) => decoder.decode(value),
  );
}

function decodeBlockEntities(
  block: OsmPbfBlock,
  stringTable: string[],
  samples: {
    nodes: object[];
    ways: object[];
    relations: object[];
  },
) {
  const granularity = block.granularity ?? 10_000_000;
  const latOffset = block.lat_offset ?? 0;
  const lonOffset = block.lon_offset ?? 0;

  for (const group of block.primitivegroup) {
    // ----------------------------------------
    // Ordinary nodes
    // ----------------------------------------

    for (const node of group.nodes) {
      if (samples.nodes.length >= NODE_LIMIT) {
        break;
      }

      samples.nodes.push({
        id: node.id,
        latitude: latOffset + node.lat / granularity,
        longitude: lonOffset + node.lon / granularity,
        tags: decodeTags(
          node.keys,
          node.vals,
          stringTable,
          `Node ${node.id}`,
        ),
      });
    }

    // ----------------------------------------
    // DenseNodes
    // ----------------------------------------

    if (
      group.dense &&
      samples.nodes.length < NODE_LIMIT
    ) {
      const dense = group.dense;

      if (
        dense.id.length !== dense.lat.length ||
        dense.id.length !== dense.lon.length
      ) {
        throw new Error(
          "DenseNode ID and coordinate arrays have different lengths",
        );
      }

      let id = 0;
      let lat = 0;
      let lon = 0;

      const tagState = { index: 0 };

      for (
        let i = 0;
        i < dense.id.length &&
        samples.nodes.length < NODE_LIMIT;
        i++
      ) {
        // Reconstruct delta-encoded values.
        id += dense.id[i];
        lat += dense.lat[i];
        lon += dense.lon[i];

        samples.nodes.push({
          id,
          latitude: latOffset + lat / granularity,
          longitude: lonOffset + lon / granularity,
          tags: decodeDenseTags(
            dense.keys_vals,
            stringTable,
            tagState,
            id,
          ),
        });
      }
    }

    // ----------------------------------------
    // Ways
    // ----------------------------------------

    for (const way of group.ways) {
      if (samples.ways.length >= WAY_LIMIT) {
        break;
      }

      let ref = 0;
      const refs: number[] = [];

      // Way references are delta-encoded.
      for (const delta of way.refs) {
        ref += delta;
        refs.push(ref);
      }

      samples.ways.push({
        id: way.id,
        referenceCount: refs.length,
        refs: refs.slice(0, REFERENCE_LIMIT),
        refsTruncated: refs.length > REFERENCE_LIMIT,
        tags: decodeTags(
          way.keys,
          way.vals,
          stringTable,
          `Way ${way.id}`,
        ),
      });
    }

    // ----------------------------------------
    // Relations
    // ----------------------------------------

    for (const relation of group.relations) {
      if (samples.relations.length >= RELATION_LIMIT) {
        break;
      }

      const members = [];
      let memberId = 0;

      if (
        relation.memids.length !== relation.roles_sid.length ||
        relation.memids.length !== relation.types.length
      ) {
        throw new Error(
          `Mismatched member arrays in Relation ${relation.id}`,
        );
      }

      // Relation member IDs are delta-encoded.
      for (let i = 0; i < relation.memids.length; i++) {
        memberId += relation.memids[i];

        const memberTypes = [
          "node",
          "way",
          "relation",
        ];

        const type = memberTypes[relation.types[i]];

        if (type === undefined) {
          throw new Error(
            `Unknown member type ${relation.types[i]} in Relation ${relation.id}`,
          );
        }

        members.push({
          type,
          ref: memberId,
          role: getString(
            stringTable,
            relation.roles_sid[i],
            `Relation ${relation.id}`,
          ),
        });
      }

      samples.relations.push({
        id: relation.id,
        memberCount: members.length,
        members: members.slice(0, REFERENCE_LIMIT),
        membersTruncated: members.length > REFERENCE_LIMIT,
        tags: decodeTags(
          relation.keys,
          relation.vals,
          stringTable,
          `Relation ${relation.id}`,
        ),
      });
    }
  }
}

// ============================================
// Main
// ============================================

console.log("🌍 NSI Collector - PBF Decoding Test");
console.log("Connecting to S3...");

const response = await fetch(PLANET_URL);

if (!response.ok || !response.body) {
  throw new Error(
    `S3 request failed: ${response.status}`,
  );
}

console.log(`HTTP Status: ${response.status}`);
console.log("Reading PBF header...");

const { header, blocks } = await readOsmPbf(
  response.body,
);

console.log("PBF header successfully decoded!");
console.log(header);

console.log("Looking for Nodes, Ways and Relations...");

const samples = {
  nodes: [] as object[],
  ways: [] as object[],
  relations: [] as object[],
};

let blockCount = 0;

for await (const block of blocks) {
  blockCount++;

  const stringTable = decodeBlockStringTable(block);

  decodeBlockEntities(
    block,
    stringTable,
    samples,
  );

  // ----------------------------------------
  // Progress reporting
  // ----------------------------------------

  if (blockCount % 100 === 0) {
    console.log(
      `Inspected ${blockCount} blocks...`,
      {
        nodes: samples.nodes.length,
        ways: samples.ways.length,
        relations: samples.relations.length,
      },
    );
  }

  // Stop as soon as we have enough examples
  // of all three entity types.
  if (
    samples.nodes.length >= NODE_LIMIT &&
    samples.ways.length >= WAY_LIMIT &&
    samples.relations.length >= RELATION_LIMIT
  ) {
    break;
  }
}

console.log(`Blocks inspected: ${blockCount}`);

console.log(
  "Decoded entity samples:",
  JSON.stringify({
    nodes: {
      count: samples.nodes.length,
      entities: samples.nodes,
    },
    ways: {
      count: samples.ways.length,
      entities: samples.ways,
    },
    relations: {
      count: samples.relations.length,
      entities: samples.relations,
    },
  }, null, 2),
);

if (
  samples.nodes.length === 0 ||
  samples.ways.length === 0 ||
  samples.relations.length === 0
) {
  throw new Error(
    "One or more OSM entity types were not found in the PBF stream.",
  );
}

console.log("PBF decoding test completed!");
