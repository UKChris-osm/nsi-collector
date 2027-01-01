
/**
 * NSI Collector - Planet Fetch
 *
 * Tests streaming access to an OSM planet PBF file
 * hosted on AWS S3.
 *
 * No files are written to disk.
 */

const PLANET_URL =
  "https://osm-planet-eu-central-1.s3.eu-central-1.amazonaws.com/planet/pbf/2026/planet-261228.osm.pbf";

const TEST_DURATION_MS = 5000;

console.log("🌍 NSI Collector - Planet Streaming Test");
console.log("\nSource:", PLANET_URL);
console.log("Test duration:", TEST_DURATION_MS / 1000, "seconds");

console.log("\nConnecting to AWS...");

const startTime = performance.now();

const response = await fetch(PLANET_URL);

if (!response.ok || !response.body) {
  console.error(`❌ HTTP Error: ${response.status}`);
  process.exitCode = 1;
} else {
  console.log(`✅ HTTP Status: ${response.status}`);
  console.log("\nReading incoming stream...\n");

  const reader = response.body.getReader();

  let totalBytes = 0;
  let chunkCount = 0;

  const streamStart = performance.now();

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;
      chunkCount++;

      const elapsed = (performance.now() - streamStart) / 1000;
      const mbReceived = totalBytes / 1_000_000;
      const mbPerSecond = elapsed > 0 ? mbReceived / elapsed : 0;

      console.log(
        `Received: ${mbReceived.toFixed(2)} MB | ` +
        `Chunks: ${chunkCount} | ` +
        `Speed: ${mbPerSecond.toFixed(2)} MB/s`,
      );

      if (performance.now() - streamStart >= TEST_DURATION_MS) {
        console.log("\n⏹️ Test duration reached.");
        break;
      }
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }

  const elapsed = (performance.now() - streamStart) / 1000;

  console.log("\n📊 Streaming Results");
  console.log("------------------------------");
  console.log(`Bytes received: ${totalBytes.toLocaleString()}`);
  console.log(`Chunks received: ${chunkCount}`);
  console.log(`Duration: ${elapsed.toFixed(2)} seconds`);
  console.log(
    `Average speed: ${(totalBytes / 1_000_000 / elapsed).toFixed(2)} MB/s`,
  );

  console.log("\n✅ Streaming test completed.");
  console.log("No planet file was saved to disk.");
}

export {};

