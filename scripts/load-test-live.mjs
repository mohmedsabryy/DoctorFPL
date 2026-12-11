/**
 * Lightweight concurrency & ETag (`304 Not Modified`) load verifier for
 * `/api/live/tick` or `https://cdn.doctorfpl.com/live/gw{gw}/tick.json`.
 *
 * Usage:
 *   node scripts/load-test-live.mjs http://localhost:3000/api/live/tick?gw=14 200 50
 */

const targetUrl =
  process.argv[2] || "http://localhost:3000/api/live/tick";
const totalRequests = Number(process.argv[3] || "100");
const concurrency = Number(process.argv[4] || "25");

async function main() {
  console.log(
    `\nDoctorFPL Live Tick Load Test\nTarget: ${targetUrl}\nRequests: ${totalRequests} | Concurrency: ${concurrency}\n`
  );

  // 1. Cold/initial request to capture ETag & payload size
  const t0 = performance.now();
  const initial = await fetch(targetUrl);
  const initialBody = await initial.text();
  const initialMs = performance.now() - t0;
  const etag = initial.headers.get("etag");
  const cacheControl = initial.headers.get("cache-control");

  console.log(
    `Initial: HTTP ${initial.status} | ${initialMs.toFixed(1)}ms | ${(
      Buffer.byteLength(initialBody) / 1024
    ).toFixed(1)} KB | ETag=${etag ?? "none"} | Cache-Control=${cacheControl ?? "none"}`
  );

  if (!initial.ok) {
    process.exitCode = 1;
    return;
  }

  // 2. Concurrent burst with ETag (simulating live browser polls)
  const latencies = [];
  let status200 = 0;
  let status304 = 0;
  let errors = 0;
  let cursor = 0;

  const startAll = performance.now();
  const workers = Array.from({ length: concurrency }, async () => {
    while (cursor < totalRequests) {
      cursor += 1;
      const start = performance.now();
      try {
        const res = await fetch(targetUrl, {
          headers: etag ? { "If-None-Match": etag } : {},
        });
        await res.arrayBuffer();
        latencies.push(performance.now() - start);
        if (res.status === 304) status304 += 1;
        else if (res.status === 200) status200 += 1;
        else errors += 1;
      } catch {
        errors += 1;
      }
    }
  });
  await Promise.all(workers);
  const totalSec = (performance.now() - startAll) / 1000;

  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] ?? 0;

  console.log(
    `\nCompleted ${totalRequests} requests in ${totalSec.toFixed(2)}s (${(
      totalRequests / totalSec
    ).toFixed(1)} req/s)`
  );
  console.log(
    `Status: 304=${status304} | 200=${status200} | errors=${errors}`
  );
  console.log(
    `Latency: p50=${p50.toFixed(1)}ms | p95=${p95.toFixed(1)}ms | p99=${p99.toFixed(1)}ms\n`
  );

  if (errors > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
