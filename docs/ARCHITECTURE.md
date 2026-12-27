# Architecture

OnlineTournament separates the **generic tournament core** from sport-specific rules.

The [EP1 architecture and operating rules](ENTWICKLUNGSPAKET_1.md) define the event boundary, number allocation, lease and recovery protocol for version 0.2.3.

[EP2](ENTWICKLUNGSPAKET_2.md) keeps the V2 protocol and adds an optional lease estimate to reads and a revision and hash check to explicit handovers. The server validates current physical tables and player occupancy inside the event transaction. The engine can keep separate competition-local slots. A doubles entry uses two identity keys. A registration key combines competition ID, participant ID and partner position.

## Layers

1. **Web UI** – React + TypeScript, responsive for desktop, tablet and mobile.
2. **Tournament Engine** – deterministic pure functions for standings, Swiss pairing, bracket creation, withdrawals and scheduling.
3. **Sport Rules** – first module: table tennis (`bestOf`, set to 11, win by 2).
4. **Persistence** – one dashboard uses a guest or account-scoped IndexedDB store selected from the session. Account changes enter a local journal and synchronize with Supabase PostgreSQL using revision checks, immutable operation receipts and exclusive event leases. Explicit guest adoption copies a whole event with new internal IDs and preserves match numbers.
5. **Live views** – conditional capability polling. Public detail projections are consented and revision-bound; no subscription to private tables.

## Important design decisions

- A tournament consists of one or more **competitions** (e.g. singles, doubles).
- Each competition consists of ordered **stages**. This enables groups → knockout and Swiss → knockout without hard-coded combinations.
- Persons and participants are separate. A person may play singles, doubles, both or neither.
- A doubles pair is one participant with two participant members.
- Table locations use `venue -> area -> play_table`. `area` is a logical grouping such as main court / side court.
- Rest time is a soft scheduling constraint. Strict table restrictions remain possible.
- A withdrawn participant remains in tournament history. Future matches become walkovers; confirmed matches remain unchanged.
- Local match codes are separate from the online player capability. Online player reports are proposals until the director adopts them.
- Device checkpoints belong to the active profile. Recovery can preserve free guest IDs, create a separate copy or resume an account event after validating its operation history.

## GitHub Pages

The app uses `HashRouter` and Vite `base: './'` so it can be hosted below a repository path without server-side route rewrites.

The earlier normalized Supabase schema and multi-role design are archived planning material, not the deployed online API. See [Access model](ACCESS_MODEL.md) and [Acceptance test](ONLINE_ACCEPTANCE_TEST.md).
