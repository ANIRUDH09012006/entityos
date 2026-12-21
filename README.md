# EntityOS

A local professional-source research workspace built with Node.js. EntityOS searches supported public sources, organizes source-attributed claims, and exposes candidate links for review. Records with matching names remain separate unless a stable identifier or an explicit source link supports grouping.

## Architecture

- `server.mjs` serves the local interface and research endpoints.
- `frontier.mjs` schedules bounded research rounds with up to three concurrent workers, deduplicates source results, and groups evidence with provenance and conflicting-date flags.
- `research.mjs`, `additional.mjs`, and `web-search.mjs` implement source connectors, normalization, caching, and rate limits.
- `matching.mjs` suggests cross-source candidates based on name and affiliation. Optional local Ollama embeddings can rank leads.
- `documents.mjs` extracts bounded excerpts from supported Wikipedia and arXiv sources. PDF extraction requires `pdftotext`.
- `enrich.mjs` and `portraits.mjs` handle source-attributed profile images and restricted-source responses.
- `dist/tavily.html` contains the local interface.

## Run locally

Node.js 24 was used for the benchmark. No package installation is needed for the core server or offline tests.

```bash
node server.mjs
```

Open http://127.0.0.1:4173. Set `ENTITYOS_PORT` to change the port. Public academic connectors have upstream availability and rate limits. Optional credentials enable additional sources. Set them in your local environment and keep them out of Git.

| Environment variable | Purpose |
|---|---|
| `TAVILY_API_KEY` | Indexed web search |
| `ORCID_ACCESS_TOKEN` | ORCID public search |
| `PATENTSVIEW_API_KEY` | PatentsView |
| `GITHUB_TOKEN`, `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY` | Optional provider credentials |
| `ENTITYOS_OLLAMA_MODEL`, `ENTITYOS_EMBED_MODEL` | Optional local Ollama planning and embedding models |

Ollama features require a running local Ollama instance and installed models. The application does not independently verify identity from a name or affiliation. Use public professional sources responsibly and respect each provider's terms.

## Reproduce the offline evaluation

```bash
node --test *.test.mjs
node --expose-gc benchmarks/evaluate.mjs
```

The benchmark writes `benchmarks/results.json`. See [benchmark methodology and results](benchmarks/REPORT.md) and [CV pointers](CV_POINTERS.md). All benchmark records are synthetic. Timings depend on the machine and runtime. Live provider availability, search coverage and optional Ollama inference were not evaluated.

### Summarize candidate evidence with Ollama

Set `ENTITYOS_OLLAMA_MODEL=qwen2.5:0.5b` and
`ENTITYOS_EMBED_MODEL=all-minilm` after installing the models in a local
Ollama service. Once an iterative run completes, **Summarize candidate
evidence** selects excerpts for that candidate. Ollama returns only the
indices of existing claims. Each displayed excerpt keeps its source
links and evidence status. If Ollama is unavailable, the view shows the
first available excerpts and labels the fallback.

A cloud smoke check with Ollama 0.40.25 ran extractive selection and
embedding similarity on synthetic records. Both exercised real local model
calls. This test establishes that the code path runs with these models.
Live provider coverage and real-world identity accuracy need separate data.

To check one permitted academic connector without retaining returned records,
run `node scripts/smoke-provider.mjs Crossref` or
`node scripts/smoke-provider.mjs DBLP`. The command prints only aggregated
counts and status. Crossref returned ten attributed records in the
public-author smoke test with shallow relevance-ranked pagination. The DBLP
endpoint returned a non-JSON browser challenge from this cloud host, so
that live check remains unavailable.
