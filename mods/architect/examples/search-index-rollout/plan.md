# Product search moves to a search index in reversible stages

> Goal: product search answers in under 200 ms at the 95th percentile without a big-bang switch.

## Decisions
### D1: How does the index learn that a product changed?
- (recommended) An outbox table written in the same transaction as the product: no change is ever lost; every write path must go through ProductService.
- Change data capture from the Postgres WAL: no application change, but a connector to run and monitor.
- A nightly full rebuild only: the least code, but results are up to a day stale.

## Views
### What changes: Search reads from an index the indexer keeps current
```d2
direction: down
shopper: Shopper {class: person}
search: search-api {class: [service; changed]}
svc: ProductService {class: [service; changed]}
products: products {class: store}
outbox: product_outbox {class: [queue; new]}
indexer: product-indexer {class: [service; new]}
index: search index {class: [store; new]}
shopper -> search: searches for "red shoes"
search -> products: scans with ILIKE {class: removed}
search -> index: queries ranked matches {class: new}
svc -> products: saves product
svc -> outbox: records change in same transaction {class: new}
outbox -> indexer: feeds changes in order to {class: new}
indexer -> index: upserts document {class: new}
```

### How it rolls out: Traffic moves to the index in four reversible stages
Each stage is a value of the `search.backend` setting, so going back is one setting change, not a deploy.
```d2
direction: down
dark: "1. dark\nindex built, no reads"
compare: "2. compare\nboth queried, SQL answers"
canary: "3. canary\n10% of reads from index"
full: "4. full\nall reads from index"
dark -> compare: advances when backfill count matches products
compare -> canary: advances when top-10 overlap stays above 90% for a week
canary -> full: advances when p95 stays under 200 ms for three days
rollback: Every stage falls back by setting search.backend to sql {shape: text; near: bottom-center}
```

### What order: The index is complete before any read uses it
```d2
direction: down
a: PR A {
  s1: 1. product_outbox writes
  s2: 2. product-indexer and backfill
}
b: PR B {s3: 3. compare mode in search-api}
c: PR C {s4: 4. canary and full switch}
d: PR D {s5: 5. ILIKE query removed}
a.s1 -> a.s2: provides the changes to index
a.s2 -> b.s3: provides a complete index
b.s3 -> c.s4: proves results match
c.s4 -> d.s5: makes the SQL path unused
```

## Steps
1. Write a product_outbox row in every ProductService save
   - touches: svc, outbox, (svc -> outbox)[0]
   - pr: A
2. Add product-indexer and a one-off backfill of every product
   - depends: 1
   - touches: indexer, index, (outbox -> indexer)[0], (indexer -> index)[0], dark
   - pr: A
3. Query both backends in search-api and log how far the top 10 differ
   - depends: 2
   - touches: search, (search -> index)[0], compare
   - pr: B
4. Read from the index for 10%, then all, of searches
   - depends: 3
   - touches: search, canary, full
   - pr: C
5. Delete the ILIKE query and the trigram index on products
   - depends: 4
   - touches: (search -> products)[0]
   - pr: D
   Only after a week at stage 4 with no fallback.

## Risks
- The indexer falls behind during a bulk price import: alert when the oldest unread outbox row is older than 60 seconds; search stays correct, only stale.
- Ranking differs enough to annoy shoppers: stage 2 measures overlap before a single shopper sees index results.
