---
status: deprecated
supersedes: ADR-0028
---

# The recorder keeps element continuity across a recording in core's identity ledger

A recording takes many snapshots of a page, and each snapshot names elements by refs of its own. To say that an element in one snapshot is the one an earlier snapshot showed, and to compare two snapshots element by element, the recorder needs one record of which refs stood for which element.

We decided that core's Structural Observation Session keeps that record: one identity ledger per page, derived by reconciling consecutive observations in recording order. Every observed ref is an alias of an identity that follows its node across snapshots; removals and ambiguities are explicit unresolved states; and each identity records the Visit and the action after which it appeared or disappeared. Continuity runs across a page's same-document Visits. A Structural Ref stays capture-scoped, and continuity belongs to the session.

ayme's runtime keeps continuity in its In-page Module, which holds each element it names (ADR-0049).

## Considered options

- Alias maps in the recorder: a second reconciliation chain beside core's, which no other user of core could share.
- A fresh ledger per Visit: an element seen before a same-document navigation would be unknown after it, and the recording would lose it there.
- The ledger in ayme's runtime as well: the runtime already holds the elements, and reconciling snapshots would answer the same question less exactly.
- One ledger per page in core, across Visits (chosen).

## Consequences

- The recorder names each element by the first ref it had, and compares snapshots by identity, from one ledger.
- Aliases and identities live as long as the recording keeps the page, until a retention rule exists.
- Resolution stays best effort: a structurally equivalent replacement can become the current target although it is a different DOM element.
