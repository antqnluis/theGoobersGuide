# M06 — DM Screen and Co-DM: Implementation Plan

## Status

**Proposed (2026-12-19). Awaiting review.** No code has changed. Renumbered from M05 on 2026-12-19: it now follows [M05 — Inbox and Notifications](M05-Inbox.md) and uses it to notify DMs (catalogue entry A40). The product scope below was agreed with the user on 2026-12-19. The [review questions](#questions-to-settle-in-review) must be settled before Phase 1. This plan builds on [M03.1 — Membership Lifecycle](../completed/M03.1-Membership-Lifecycle.md), [M03.3 — Inventory and Currency](../completed/M03.3-Inventory-and-Currency.md) (B10, D1), [M03.4 — Notes](../completed/M03.4-Notes.md), and [M04 — Crafting Guide](../completed/M04-Crafting-Guide.md). Where they disagree with this plan, [DATABASE_SCHEMA.md](../reference/DATABASE_SCHEMA.md) describes the system as built.

Evidence was gathered on 2026-12-19 with read-only operations only: the migrations up to `20261219100000_add_prepared_spells_and_slot_casts.sql`, `src/features/campaigns/camp/campLayout.ts`, `CampaignCamp.tsx`, `CampaignWorkspacePage.tsx`, `src/features/crafting/VisionsDm.tsx`, `src/features/notes/`, `src/features/npcs/`, and `PRODUCT.md`.

## Overview and objectives

Today every DM power belongs to `campaigns.owner_id` alone, and it is scattered: the long rest and libraries sit in the Visions area's DM tab, the overview is edited in place, and there is no place for the DM's secrets. Many tables share the DM's work with a second person.

M06 delivers:

1. **A co-DM.** The campaign's creator (its owner) may pick one current member as co-DM. The co-DM keeps playing their own character.
2. **The DM screen**: a new camp area, seen only by the owner and the co-DM, that gathers the DM's controls:
   - **Call a long rest** (moved from the Visions DM tab).
   - **Crafting libraries**: enable, disable, browse, and import (moved from the Visions DM tab).
   - **Campaign overview**: location, chapter, situation, next session, and the rest of the overview fields.
   - **DM-only notes and NPCs**: secrets readable only by the owner and the co-DM.
3. **Backend authority for both DMs.** Every rule is enforced in PostgreSQL (RLS and RPCs), not by hiding UI.
4. **Tests:** multi-account local-stack tests (owner, co-DM, player, departed player), unit and component tests, and a mocked browser spec.

Out of scope: party vitals on the screen, DM edits to player sheets (see [S1](#questions-to-settle-in-review)), multiple co-DMs, and anything that gives a DM access to private sheets, inventories, visions, or private adventures.

## Inherited rules (no change)

| Source        | Rule                                                                                     | Consequence for M06                                                                                   |
| ------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| AGENTS.md     | RLS on every exposed table. Frontend checks are not authorization.                       | The DM screen's visibility is a convenience. Every action re-checks DM status in the database (D3).   |
| PRODUCT.md    | The DM stays authoritative; imported or proposed material is reviewed before it is kept. | Any future DM-to-sheet path is a proposal the player reviews, never a silent write (S1).              |
| M03.3 B10, D1 | Campaign ownership grants no access to private sheets or items.                          | Being owner or co-DM grants nothing on sheets, inventories, visions, or private adventures (D7).      |
| M03.1 §6      | Departure keeps data and revokes access.                                                 | A co-DM who leaves or is removed stops being co-DM automatically (D1) and loses DM-only content (D6). |
| M04 C6, W16   | The DM learns nothing about private inventories from a rest.                             | Unchanged for the co-DM: `call_long_rest` still returns only counts.                                  |
| M04 C13       | 30-second rest cooldown per campaign.                                                    | Shared between both DMs, so they cannot double-call a rest.                                           |

## Agreed product decisions (2026-12-19)

| #   | Decision                                                                                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **The creator plus one person of their choosing** can see and use the DM screen.                                                                                |
| P2  | **The co-DM can do everything on the DM screen.** Members, invitations, ownership transfer, campaign rename/delete, and choosing the co-DM stay with the owner. |
| P3  | **The co-DM keeps playing.** They remain an ordinary member with characters.                                                                                    |
| P4  | **The screen holds:** long rest, crafting libraries, campaign overview, DM-only notes and NPCs.                                                                 |

## Proposed technical decisions

| #   | Question                                   | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Where is the co-DM stored?                 | **`campaigns.co_dm_id uuid null`**, with a composite foreign key `(id, co_dm_id) → campaign_members (campaign_id, profile_id) on delete set null (co_dm_id)` (PostgreSQL 17 supports column-list `set null`). Leaving or being removed clears it with no new code. `campaign_members.role` stays `owner`/`member`, so `leave_campaign`, `remove_campaign_member`, and `transfer_campaign_ownership` keep their `role = 'member'` checks. Check constraint `co_dm_id is distinct from owner_id`.                                                                                                                                                                                                                                                                        |
| D2  | How is the co-DM set?                      | **`set_campaign_co_dm(p_campaign_id, p_profile_id)`** (SECURITY DEFINER, owner only; `null` clears). The target must be a current member who is not the owner and whose account isn't deleted. Locks the campaign `FOR NO KEY UPDATE` like other membership changes. `co_dm_id` gets **no column grant**, so the existing `name, description` update grant can't touch it. **`step_down_as_co_dm(p_campaign_id)`** lets the co-DM clear themselves. Errors: `campaign_co_dm_owner_required`, `campaign_co_dm_target_unavailable`, `campaign_co_dm_self`.                                                                                                                                                                                                               |
| D3  | One definition of "DM"                     | **`private.is_campaign_dm(p_campaign_id)`** and **`private.current_dm_campaign_ids()`** (SECURITY DEFINER, `stable`): the caller is the owner or the co-DM **and** a current member. Every policy and RPC below uses only these.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D4  | Which existing checks change?              | `call_long_rest` and `set_campaign_crafting_library`: owner → DM. `campaign_overviews` insert/update policies: owner → DM. New error code `campaign_dm_required` replaces `crafting_campaign_owner_required` for these (the frontend `errorCopy` keeps the old code for safety). Membership RPCs are unchanged (owner only).                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D5  | Crafting libraries with two DMs            | Libraries still belong to a person (M04 W8). **Import** only into your own libraries. **Enable** your own libraries on a campaign where you are DM. **Disable** any library on that campaign. **Browse** (read-only) any library enabled on a campaign where you are DM, so the owner can see what the co-DM enabled and the reverse. This relaxes M04 C15 for current DMs only; a departed DM's libraries stay enabled and browseable by the remaining DMs.                                                                                                                                                                                                                                                                                                           |
| D6  | DM-only notes and NPCs                     | `notes.visibility` and `npcs.visibility` gain a third value, **`dm`**. A `dm` row is read and written by current DMs only, whoever wrote it. Only a DM can set or clear `dm`; the existing author-only rule still governs `private` ↔ `campaign`. A former co-DM loses access to `dm` rows, including ones they wrote, because they are campaign secrets, not personal notes. Players get no hint that `dm` rows exist (counts and Realtime both filter by the select policy). The 500-note cap counts `dm` rows against their author as today.                                                                                                                                                                                                                        |
| D7  | Sheets and private data                    | **No change.** No policy on characters, sheets, items, visions, adventures, or dice mentions DM status.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D8  | Ownership transfer                         | If the new owner was the co-DM, `co_dm_id` is cleared in the same transaction (the check constraint would fail otherwise). The previous owner becomes an ordinary member and is **not** made co-DM automatically; the new owner can pick them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D9  | How do clients learn about a co-DM change? | Add `campaigns` to `supabase_realtime` (updates; the existing member select policy filters delivery). `useCampaignLive` invalidates the campaign query, so the DM screen appears or disappears without a reload. Revoked access is enforced by the database regardless.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D10 | Where is the screen in camp?               | A new location **`dm-screen`** ("DM screen", place: _Folding screen_) beside the Steward's wagon. `CampLocation.ownerOnly: boolean` becomes **`access: 'all'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 'dm' | 'owner'`**; settings stays `owner`. The Visions area keeps the player view only; its DM tab moves to the screen. A placeholder sprite ships in Phase 0 through the existing `scripts/camp-art` pipeline; final art is a follow-up. |
| D11 | Who picks the co-DM in the UI?             | A **Co-DM** row in the Party members list (owner only): "Make co-DM" per member, "Remove co-DM", and a badge on the co-DM. The co-DM sees "Step down" there.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D12 | Can a DM see the camp as a player would?   | **Yes: a "View as member" switch for the owner and the co-DM**, each on their own device. When on, the camp and workspace render as for an ordinary member: the DM screen and Steward's wagon are hidden, overview fields are read-only, `dm` notes and NPCs are filtered out of lists, counts, and live updates, and owner-only party-member controls are hidden. It is **a display mode, not a permission change**: the database still treats them as a DM, so it never grants anything a member lacks, and it does not let them see another player's private data. The preference is stored per user and campaign in `localStorage` (UI state only). A banner "Viewing as a member — Switch back" stays visible while it is on, so it can't be left on by accident. |

### Questions to settle in review

| #   | Question                                                                                   | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Alternatives                                                                                            |
| --- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| S1  | **Should a DM be able to update a player's sheet when it doesn't match the DM's records?** | **Not directly, and not in M06.** A direct edit breaks M03.3 B10 (the DM can't even read a private sheet) and PRODUCT.md's "reviewed before incorporated" rule. Recommended follow-up (**M06.1 Sheet corrections**): a DM sends a _correction_ (field, proposed value, reason, e.g. "HP max 42 → 38, per level-up roll"), without reading the sheet. The player sees it as a pending card on their character, reviews the diff against their sheet, and accepts or declines. Accepting writes through the normal sheet path and the change stays labelled "Corrected by DM". | (a) DMs edit any sheet directly with an audit log; (b) DMs edit only campaign-shared sheets; (c) never. |
| S2  | Does becoming co-DM need the member's acceptance?                                          | **No.** The owner picks, and the co-DM can step down at any time (D2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Invitation the member accepts first.                                                                    |
| S3  | Can a former co-DM still read `dm` notes they wrote?                                       | **No** (D6).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Authors keep read-only access to their own `dm` rows.                                                   |
| S4  | Can DMs browse each other's libraries?                                                     | **Yes, read-only, when enabled on a campaign they DM** (D5).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Keep M04 C15: each DM sees only their own libraries.                                                    |

## 1. Current implementation audit

| Object                                            | Today                                                                        | M06 change                                                |
| ------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------- |
| `campaign_members.role`                           | `owner` / `member`, one owner per campaign                                   | None (D1)                                                 |
| `campaigns` update grant                          | `name, description`                                                          | `co_dm_id` added with no grant; table joins Realtime (D9) |
| `call_long_rest`, `set_campaign_crafting_library` | `v_owner_id is distinct from caller_id` → `crafting_campaign_owner_required` | `private.is_campaign_dm` (D4)                             |
| Library browse RPCs (M04)                         | Library owner only                                                           | Also DMs of a campaign the library is enabled on (D5)     |
| `campaign_overviews` policies                     | `campaigns.owner_id = auth.uid()`                                            | DM (D4)                                                   |
| `notes`, `npcs`                                   | `visibility in ('private', 'campaign')`; author-only visibility change       | Add `dm` (D6)                                             |
| `campLayout.ts`                                   | `ownerOnly` boolean; settings is the only owner area                         | `access` enum, new `dm-screen` (D10)                      |
| `CampaignWorkspacePage.tsx`                       | `isOwner` derived from `owner_id`                                            | Adds `isDm` (owner or co-DM)                              |
| `VisionsDm.tsx`                                   | DM tab inside the Visions area                                               | Moves into the DM screen                                  |

## 2. Schema and RPCs

One additive migration per phase, timestamp-prefixed under `implementation/backend/supabase/migrations/`:

1. `…_add_campaign_co_dm.sql`: `campaigns.co_dm_id`, composite FK, check constraint, `is_campaign_dm`, `current_dm_campaign_ids`, `set_campaign_co_dm`, `step_down_as_co_dm`, the transfer change (D8), and Realtime (D9).
2. `…_dm_powers.sql`: replace `call_long_rest` and `set_campaign_crafting_library` bodies, widen library browse (D5), and replace the overview policies.
3. `…_add_dm_visibility.sql`: widen the `notes` and `npcs` visibility checks, policies, and guard triggers (D6).

`get_campaign_roster` gains an `is_co_dm boolean` column so the UI needs no second query.

## 3. Authorization matrix

| Actor                          | Set co-DM      | Rest | Libraries                                      | Overview | `dm` notes/NPCs  | Members, invites, transfer | Private sheets |
| ------------------------------ | -------------- | ---- | ---------------------------------------------- | -------- | ---------------- | -------------------------- | -------------- |
| Owner                          | Yes            | Yes  | Own: all; others enabled here: browse, disable | Edit     | Read, write      | Yes                        | No             |
| Co-DM                          | Step down only | Yes  | Same as owner                                  | Edit     | Read, write      | No                         | No             |
| Member                         | No             | No   | No                                             | Read     | None (invisible) | Leave only                 | Own only       |
| Departed player / former co-DM | No             | No   | No                                             | No       | No               | No                         | No             |
| `anon`                         | No             | No   | No                                             | No       | No               | No                         | No             |

## 4. Frontend

Files (`src/features/dm-screen/` unless noted):

- `DmScreen.tsx`: the area, with ribbon tabs **Rest**, **Libraries**, **Overview**, **Secrets** (reusing `RibbonTabs`).
- `DmRestPanel.tsx`: rest button, cooldown, last rest time and count (logic moved from `VisionsDm.tsx`).
- `DmSecrets.tsx`: `dm` notes and NPCs, reusing `NoteEditor`, `NpcEditor`, and `VisibilityChip` with a third "DM only" option shown to DMs.
- `campaigns/CampaignPartyMembers.tsx`: co-DM controls (D11).
- `campaigns/camp/campLayout.ts`, `CampaignCamp.tsx`: `access` enum and the new location.
- `dmScreenQueries.ts`, `dmScreenService.ts`: `setCoDm`, `stepDownAsCoDm`.
- `useDmViewMode.ts`: the D12 switch (`isDm`, `viewAsMember`, `toggle`), consumed by `CampaignWorkspacePage.tsx`; `effectiveIsDm = isDm && !viewAsMember` and `effectiveIsOwner` replace the raw flags for rendering only.
- `ViewAsMemberBanner.tsx`: the D12 banner and toggle, also reachable from the DM screen header.

Every panel has loading, empty, success, and error states. If DM status is revoked while the screen is open, the next action fails with `campaign_dm_required`, the screen closes, and a toast explains why.

## 5. Testing

- **Local stack** (`e2e/local-supabase-dm-screen.spec.ts`, added to `test:local-supabase`): owner sets co-DM; co-DM calls a rest, enables their library, edits the overview, writes a `dm` note; a player cannot read `dm` rows by direct table query or Realtime, cannot call RPCs, cannot set `co_dm_id` through a plain update; co-DM leaves → `co_dm_id` is null and `dm` rows vanish for them; transfer to co-DM clears it; co-DM still cannot read a private sheet.
- **Unit:** `campLayout` access filtering, error copy, roster mapping, `useDmViewMode` persistence per user and campaign.
- **Component:** `DmScreen`, co-DM controls, visibility chip with `dm`.
- **Mocked browser:** `e2e/dm-screen.spec.ts`.

## 6. Phases

| Phase | Work                                                                                                             | Verification                       |
| ----- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 0     | Baseline: run the suites, placeholder sprite, `access` enum refactor with no behaviour change                    | lint, format, build, unit          |
| 1     | Co-DM schema and RPCs (migration 1), roster column, co-DM UI                                                     | + local-stack tests for D1, D2, D8 |
| 2     | DM powers (migration 2); move rest and libraries into the screen; overview tab                                   | + local-stack tests for D4, D5     |
| 3     | `dm` visibility (migration 3); Secrets tab                                                                       | + local-stack tests for D6         |
| 4     | "View as member" (D12); Realtime (D9), revoked-access handling, mocked browser spec, `DATABASE_SCHEMA.md` update | full suites                        |

## 7. Acceptance criteria

1. Only the owner and the current co-DM see the DM screen, and only they can perform its actions; direct API calls by anyone else fail.
2. The co-DM can do everything on the screen and nothing in members, invitations, or transfer.
3. A co-DM who leaves, is removed, steps down, or receives ownership is no longer co-DM in the same transaction.
4. No DM gains any read or write on private sheets, inventories, visions, or private adventures.
5. Players cannot detect `dm` notes or NPCs through queries, counts, or Realtime.
6. With "View as member" on, a DM sees the same camp a member sees (no DM screen, no wagon, no `dm` rows, read-only overview), and switching back restores everything without a reload.

## 8. Risks

- **Composite FK with column-list `set null`** is PostgreSQL 15+; the local stack runs 17. The hosted project must be checked before deploy.
- **Moving the Visions DM tab** changes where the owner finds the rest button; the Visions area shows a one-line pointer to the DM screen for DMs during the transition.
- **`dm` visibility on existing guard triggers**: the note and NPC guards compare visibility on update; Phase 3 must update both guards and their tests together.
