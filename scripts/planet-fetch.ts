
/**
 * NSI Collector - Multi-Connection Planet Fetch
 *
 * Tests parallel streaming access to an OSM planet PBF file
 * hosted on AWS S3 using HTTP range requests.
 *
 * No files are written to disk.
 */

const DEFAULT_CONNECTION_COUNT = 1;

function getConnectionCount(): number {
  const argument = process.argv.find(
    (arg) => arg.startsWith("--connections=") ||
             arg.startsWith("-c="),
  );

  if (!argument) return DEFAULT_CONNECTION_COUNT;

  const value = Number(argument.split("=")[1]);

  if (!Number.isInteger(value) || value < 1) {
    throw new Error("Connection count must be a positive integer.");
  }

  return value;
}

const PLANET_URL = "https://osm-planet-eu-central-1.s3.eu-central-1.amazonaws.com/planet/pbf/2026/planet-261228.osm.pbf";

const CONNECTION_COUNT = getConnectionCount();
const TEST_DURATION_MS = 60000;

if (!Number.isInteger(CONNECTION_COUNT) || CONNECTION_COUNT < 1) {
  throw new Error("CONNECTION_COUNT must be a positive integer.");
}

console.log("🌍 NSI Collector - Multi-Connection Streaming Test");
console.log("\nSource:", PLANET_URL);
console.log("Connections:", CONNECTION_COUNT);
console.log("Test duration:", TEST_DURATION_MS / 1000, "seconds");

console.log("\nChecking planet file size...");

const headResponse = await fetch(PLANET_URL, {
  method: "HEAD",
});

if (!headResponse.ok) {
  throw new Error(`❌ HEAD request failed: HTTP ${headResponse.status}`);
}

const fileSize = Number(headResponse.headers.get("content-length"));

if (!Number.isSafeInteger(fileSize) || fileSize <= 0) {
  throw new Error("❌ Could not determine planet file size.");
}

console.log(`✅ Planet size: ${(fileSize / 1_000_000_000).toFixed(2)} GB`);
console.log("\nOpening parallel connections...");

const controllers = Array.from(
  { length: CONNECTION_COUNT },
  () => new AbortController(),
);

const rangeSize = Math.floor(fileSize / CONNECTION_COUNT);

const responses = await Promise.all(
  controllers.map(async (controller, index) => {
    const start = index * rangeSize;
    const end =
      index === CONNECTION_COUNT - 1
        ? fileSize - 1
        : start + rangeSize - 1;

    const response = await fetch(PLANET_URL, {
      headers: {
        Range: `bytes=${start}-${end}`,
      },
      signal: controller.signal,
    });

    if (response.status !== 206 || !response.body) {
      throw new Error(
        `Connection ${index + 1} failed: HTTP ${response.status}`,
      );
    }

    return {
      index: index + 1,
      response,
      controller,
    };
  }),
);

console.log(`✅ All ${CONNECTION_COUNT} connections established.`);
console.log("\nReading incoming streams...\n");

const streamStart = performance.now();

const timeout = setTimeout(() => {
  for (const controller of controllers) {
    controller.abort();
  }
}, TEST_DURATION_MS);

let results: {
  connection: number;
  bytes: number;
  chunks: number;
}[];

try {
  results = await Promise.all(
    responses.map(async ({ index, response, controller }) => {
      const reader = response.body!.getReader();

      let bytes = 0;
      let chunks = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();

          if (done) break;

          bytes += value.byteLength;
          chunks++;
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          throw error;
        }
      } finally {
        reader.releaseLock();
      }

      return {
        connection: index,
        bytes,
        chunks,
      };
    }),
  );
} catch (error) {
  for (const controller of controllers) {
    controller.abort();
  }

  throw error;
} finally {
  clearTimeout(timeout);

  for (const controller of controllers) {
    controller.abort();
  }
}

const elapsed = (performance.now() - streamStart) / 1000;

const totalBytes = results.reduce(
  (total, result) => total + result.bytes,
  0,
);

const totalChunks = results.reduce(
  (total, result) => total + result.chunks,
  0,
);

console.log("\n📊 Streaming Results");
console.log("------------------------------");

for (const result of results) {
  const mb = result.bytes / 1_000_000;

  console.log(
    `Connection ${result.connection}: ` +
    `${mb.toFixed(2)} MB | ${result.chunks} chunks`,
  );
}

console.log("------------------------------");
console.log(`Connections: ${CONNECTION_COUNT}`);
console.log(`Bytes received: ${totalBytes.toLocaleString()}`);
console.log(`Chunks received: ${totalChunks.toLocaleString()}`);
console.log(`Duration: ${elapsed.toFixed(2)} seconds`);
console.log(
  `Average speed: ${(totalBytes / 1_000_000 / elapsed).toFixed(2)} MB/s`,
);

console.log("\n✅ Multi-connection streaming test completed.");
console.log("No planet file was saved to disk.");

export {};
