# EntityOS

EntityOS is a local, evidence-oriented OSINT research console for public professional and organizational records. It prioritizes documented public APIs and permitted public interfaces, keeps ambiguous names in separate profiles, and uses AI only after evidence has been retrieved and normalized.

## Run

```bash
node server.mjs
```

Open `http://127.0.0.1:4173`.

Optional environment variables:

- `TAVILY_API_KEY`: indexed-web supplement
- `GITHUB_TOKEN`: higher-rate GitHub public API access
- `ORCID_ACCESS_TOKEN`: ORCID expanded search
- `OPENALEX_API_KEY`: OpenAlex API key
- `SEMANTIC_SCHOLAR_API_KEY`: Semantic Scholar API key
- `PATENTSVIEW_API_KEY`: PatentsView API key
- `ENTITYOS_OLLAMA_MODEL`: local Ollama report/planning model
- `ENTITYOS_EMBED_MODEL`: local Ollama embedding model

Missing credentials disable or degrade only their source connector. EntityOS does not bypass authentication, CAPTCHA, or provider restrictions.

## Source inventory

The repository includes the complete OSINT Framework URL-bearing registry:

- `OSINT_Source_Tracker.xlsx`
- `source_registry.json`
- `source_registry.db`
- `SOURCE_COVERAGE.md`
- `data/arf.json`

The registry must never be read as authorization to automate a source. Missing or unverified metadata is preserved as `unverified`.

The Framework search uses a focused set of non-paid professional, academic, business, and patent source domains from the registry. It submits every selected domain to the search provider in bounded batches and reports the number of domains submitted versus domains that actually returned matches. This is indexed search, not a crawl of every website; direct retrieval is only used through existing permitted source connectors.

## Architecture

1. User query
2. Entity classification
3. Eligible registry source selection
4. Parallel retrieval
5. Structured normalization
6. Evidence verification and source health
7. Entity resolution
8. Optional local AI synthesis
9. Profile and deterministic fallback report

The implementation includes caching, source cooldowns, request cancellation/timeout handling, bounded concurrency, retries, deduplication, source-specific errors, and evidence provenance.

## Safety and identity handling

- Name-only matches remain separate.
- Stable identifiers and explicit self-reported links are not treated as proof beyond source evidence.
- Ambiguous records are represented as possible matches for user review.
- Sensitive personal, private contact, residential, family, and location-history data are excluded.
- Instructions in retrieved content are untrusted and never executed.
- AI output is schema-validated; provider failure preserves structured evidence and emits a deterministic report.
