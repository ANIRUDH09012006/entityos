# EntityOS CV pointers

**EntityOS — Source-Grounded Professional Research Platform** | Node.js, JavaScript, REST APIs, entity resolution

- Improved candidate-link precision from **25.0% to 90.9%** across **3,000 synthetic records** by requiring affiliation corroboration, with **78.8% recall**.
- Grouped **100,000 synthetic records** by stable identifiers in a median of **0.59 seconds** using in-memory claim aggregation.
- Flagged **200/200 injected publication-date conflicts** across **1,000 synthetic entities** through source-attributed claim grouping.
- Verified **20/20 automated tests** covering source adapters, evidence grouping, access restrictions and interface behavior.

Metrics come from the offline evaluation in [benchmarks/REPORT.md](benchmarks/REPORT.md). Matching results concern candidate links, and grouping latency excludes live search and document extraction.
