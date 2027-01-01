#!/usr/bin/env bun

/**
 * Test connectivity to the OpenStreetMap planet AWS bucket.
 *
 * This only requests a small S3 bucket listing.
 * It does NOT download any planet data.
 */

const BUCKET = "osm-planet-eu-central-1";
const REGION = "eu-central-1";

const BUCKET_URL = new URL(`https://${BUCKET}.s3.${REGION}.amazonaws.com/`);

BUCKET_URL.searchParams.set("list-type", "2");
BUCKET_URL.searchParams.set("delimiter", "/");
BUCKET_URL.searchParams.set("max-keys", "1000");
BUCKET_URL.searchParams.set("prefix", "planet/pbf/2026/");

function decodeXml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

async function main(): Promise<void> {
  console.log("🌍 NSI Collector - AWS Planet Connection Test");
  console.log("");
  console.log(`Bucket: ${BUCKET}`);
  console.log(`Region: ${REGION}`);
  console.log("Requesting bucket listing...");
  console.log("");

  const started = performance.now();

  try {
    const response = await fetch(BUCKET_URL, {
      signal: AbortSignal.timeout(15_000),
    });

    const elapsed = ((performance.now() - started) / 1000).toFixed(2);

    console.log(`HTTP Status: ${response.status}`);
    console.log(`Response Time: ${elapsed}s`);
    console.log("");

    if (!response.ok) {
      const error = await response.text();
      console.error("❌ AWS request failed:");
      console.error(error.slice(0, 1000));
      process.exitCode = 1;
      return;
    }

    const xml = await response.text();

    console.log("✅ Successfully connected to AWS!");
    console.log("");
    console.log("Available directories:");

    const prefixes = [...xml.matchAll(
      /<CommonPrefixes>\s*<Prefix>(.*?)<\/Prefix>\s*<\/CommonPrefixes>/gs
    )];

    if (prefixes.length === 0) {
      console.log("  No directories returned.");
    } else {
      for (const match of prefixes) {
        console.log(`  📁 ${decodeXml(match[1]!)}`);
      }
    }

    console.log("");
    console.log("Available files:");

    const keys = [...xml.matchAll(
      /<Contents>(.*?)<\/Contents>/gs
    )];

    if (keys.length === 0) {
      console.log("  No files returned at this level.");
    } else {
      for (const match of keys) {
        const key = match[1]!.match(/<Key>(.*?)<\/Key>/s);
        const size = match[1]!.match(/<Size>(.*?)<\/Size>/s);

        if (key) {
          const bytes = Number(size?.[1] ?? 0);
          const gb = (bytes / 1_000_000_000).toFixed(2);

          console.log(`  📄 ${decodeXml(key[1]!)} (${gb} GB)`);
        }
      }
    }

    console.log("");
    console.log("Request completed successfully.");
    console.log(`AWS Request ID: ${response.headers.get("x-amz-request-id") ?? "Unavailable"}`);
    console.log(`Listing response: ${new TextEncoder().encode(xml).length} bytes`);
    console.log("");
    console.log("No planet data was downloaded. 🎉");

  } catch (error) {
    console.error("❌ AWS connection failed:");

    if (error instanceof Error) {
      console.error(error.message);
    } else {
      console.error(error);
    }

    process.exitCode = 1;
  }
}

await main();

export {};
