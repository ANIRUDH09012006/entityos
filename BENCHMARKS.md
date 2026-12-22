# Benchmarks

No external retrieval benchmark is presented until it can be reproduced against live public endpoints under controlled credentials and rate limits.

## Reproducible local baseline

Run:

```bash
npm test
node scripts/benchmark.mjs
```

The benchmark uses repository fixtures for:

- Duplicate removal
- Name ambiguity
- Shared-affiliation matching
- Citation retention
- Deterministic report fallback
- Parallel normalization speed

The script reports measurements only. It does not infer live source success, precision, recall, or coverage from fixtures.
