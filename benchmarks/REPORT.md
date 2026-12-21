# Offline benchmark report

Source baseline `a059a719510717012db5d764f255431632d2a0f8`. Node.js v24.24.0 was used in the workspace. The benchmark invokes the repository's existing matching, claim grouping and research scheduler functions. Run `node --expose-gc benchmarks/evaluate.mjs` from the repository root to regenerate results.

## Candidate matching

The deterministic fixture contains 3,000 records for 1,000 synthetic entities across three providers. Four entities share each displayed name. Some records omit affiliations, abbreviate names or report alternate affiliations. Twenty percent of name groups include a same-name, same-institution collision. Ground truth is the fixture's hidden entity ID. Each entity contributes three positive cross-provider pairs.

The evaluation considers cross-provider pairs within normalized-name buckets and counts missed true pairs in recall. Name-only matching and the existing `matchLead` function use the same fixture.

| Method | Precision | Recall | F1 |
|---|---:|---:|---:|
| Name only | 25.00% | 96.07% | 0.397 |
| Name + affiliation lead | 90.85% | 78.80% | 0.844 |

The lead method returned 2,364 true and 238 false candidate pairs, with 636 missed pairs. The higher precision comes with lower recall. This is a controlled synthetic candidate-link evaluation. A returned lead is not a confirmed identity. Real-world accuracy requires independently annotated, representative data.

## Claim grouping

The test groups 3,000 synthetic records for 1,000 stable identifiers. The fixture contains 200 entities with a deliberately conflicting publication year. Assertions verify that all 200 are flagged and no other entity is flagged. Each conflict produces two year-specific claim entries, for 400 flagged entries. This checks deterministic behavior on a constructed fixture.

A separate scale test groups 1,000, 10,000 and 100,000 records with one distinct synthetic identifier and two claims per record. It measures the grouping function alone. See `results.json` for observed median and p95 times over three runs. This test does not include external search, document extraction, or cross-record matching at that scale.

## Concurrency

A mock search function adds 20 ms of delay per request. The same eight requests run once with serialized mock I/O and once with the existing concurrent scheduler. The measured speedup is recorded in `results.json`. This is a simulated I/O comparison and does not establish live API speedup.

## Tests and limitations

The existing 20 Node.js tests passed. Tests use fixtures or mocked responses for external integrations. No live paid services, external profiles, or model inference were used. Optional embeddings, live source quality, real-world identity matching, and production latency remain unverified.

## Cloud replay

Node.js v24.22.3 reproduced 2,364 true positives, 238 false positives and
636 false negatives for the affiliation lead matcher. The claim fixture
reproduced 1,000 groups and 400 flagged entries from 200 conflicting entities.
The eight-request mock comparison measured 2.64× in this run.

All 22 tests passed with `node --test *.test.mjs`. The new frontier test
observed three simultaneous workers and rounds 1 through 8 on synthetic
provider responses. Separate checks exercise quick mode and early termination.
Live provider coverage and Ollama planning and embeddings still need verification.

### Candidate error analysis

The original 3,000 positive pairs include 2,364 matched pairs and 636
misses. The missed pairs break down into 118 normalized-name mismatches,
427 missing-affiliation pairs and 91 pairs with different affiliations.
Each pair is assigned to its first applicable error category. To generate
a new artifact without overwriting the tracked baseline, run
`node --expose-gc benchmarks/evaluate.mjs outputs.json`. All 25 tests
passed, including cancellation and malformed-provider response cases.

### Second fixture perturbation

The evaluator now also shifts its deterministic omission, abbreviation and
same-institution patterns by seed 97 while keeping the original seed-0
fixture intact. Node.js v24.22.3 produced 2,366 true links, 236 false links
and 634 misses on the second 1,000-entity fixture, versus the original
2,364/238/636. Its 634 misses comprise 118 name mismatches, 426 missing
affiliations and 90 differing affiliations. This tests a second constructed
pattern, not independent real-world labels. The fresh result is in the
untracked local `entity-second-seed.json` run artifact. All 25 Node tests
passed before the replay.
