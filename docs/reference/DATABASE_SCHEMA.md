# Database schema

Supabase Auth supplies the account ID. PostgreSQL uses that ID for profile ownership and campaign access. The browser connects with the publishable key, and authenticated requests use the signed-in user's session.

## Profiles

`public.profiles.id` is the primary key and references `auth.users.id` with `ON DELETE CASCADE`. An Auth insert trigger creates one profile per account. The migration preserves usernames from the previous registry and backfills profiles for accounts that had no registry entry.

`username` is the unique, lowercase sign-in name. The database enforces uniqueness on its lowercase value and resolves sign-in names without regard to letter case. It is null for email-only accounts. The app's registration form still asks for a username. The username sign-in Edge Function uses the service-role-only `resolve_username_email` RPC to find the Auth address, then delegates password verification to Supabase Auth.

An authenticated user can read their own profile and update `display_name` and `avatar_url`. `display_name` is optional, trimmed, 1–40 characters, and free of control characters (`profiles_display_name_check`). Other players see it only through `get_campaign_party`. The app edits it from the account name in the header. The database manages `id`, `username`, `created_at`, and `updated_at`.

## Campaigns and membership

- `public.campaigns.owner_id` references `profiles.id` with `ON DELETE RESTRICT` and defaults to the creator's Auth ID. Campaigns have a required `name` containing at least one non-whitespace character, optional `description`, and creation and modification timestamps.
- `public.campaign_members` links campaigns and profiles in a many-to-many relationship. Each row has an ID, a `joined_at` timestamp, and an `owner` or `member` role. A campaign/profile pair is unique, and each campaign can have only one owner row.
- An insert trigger creates the owner row in the same transaction as the campaign. The migration backfills existing owner rows using each campaign's `created_at`. The application API fixes ownership at creation.
- Deleting a campaign deletes its roster. A hard delete of an Auth user deletes their profile and memberships, but is blocked while they own a campaign: transfer ownership or delete the campaign first. Removing an owner through the Admin API or Studio fails with a generic database error (`23503`) until then.
- **Ownership invariant.** Ownership is stored twice, in `campaigns.owner_id` and in the single `role = 'owner'` membership row. Two deferred constraint triggers (`campaigns_ownership_consistent`, `campaign_members_ownership_consistent`) check at commit that every affected campaign has exactly one owner row and that it belongs to `owner_id`. A violation fails with `campaign_ownership_inconsistent`, whatever the write path.

## Access rules

Row Level Security is enabled on every `public` table, including profiles, campaigns, campaign members, campaign invitations, characters, character sheets, notes, adventures, adventure invitation approvals, adventure handoffs, and dice rolls. Anonymous clients have no table access.

| Data                 | Authenticated access                                                                                                               |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Profiles             | Read your own row. Update your own display name and avatar URL.                                                                    |
| Campaigns            | Create under your own profile ID. Read campaigns you own or belong to. Edit the name and description or delete a campaign you own. |
| Campaign members     | Read the roster of a campaign you belong to. Membership writes happen only through the invitation and membership RPCs.             |
| Campaign invitations | Use the invitation RPCs for access. Direct table reads and writes are denied.                                                      |

The roster read policies use a private `SECURITY DEFINER` helper with a fixed search path. It returns campaign IDs for the authenticated caller and reads the roster with the function owner's permissions to avoid recursive RLS. Authenticated clients have read-only access to membership rows.

Authenticated members can call `get_campaign_party(p_campaign_id uuid)`, which returns the same rows as the roster plus each member's `display_name` (null when unset). It has the same member-only behaviour. The Party panel and membership copy show the display name first and the username beside it. `get_campaign_roster` keeps its original contract.

Authenticated members can also call `get_campaign_roster(p_campaign_id uuid)` to get each member’s `profile_id`, `role`, and `username`. The username is null for email-only accounts. The RPC returns an empty result for unknown or inaccessible campaigns. It checks the caller’s membership and leaves direct profile access self-only.

## Campaign invitations

- `campaign_invitations` references the campaign, inviting owner, and recipient profile. A partial unique index allows one pending invitation per recipient and campaign. Resolved rows record acceptance, decline, or cancellation and the time it happened. Deleting the campaign or a referenced profile removes its invitations.
- Owners use `send_campaign_invitation` with an existing player's case-insensitive username, `list_campaign_outgoing_invitations` to see pending recipients, and `cancel_campaign_invitation` to withdraw a pending invitation. Invites are delivered in the app and stay pending until resolved.
- Recipients use `list_my_campaign_invitations` to see pending invitations and `respond_to_campaign_invitation` to accept or decline. Only the recipient can respond. Accepting adds a regular membership in the same transaction that resolves the invitation. Pending invitations convey only the campaign name and inviter's username.

## Membership lifecycle

All three RPCs are `SECURITY DEFINER`, executable only by `authenticated`, and lock the campaign row (`FOR NO KEY UPDATE`) first, so changes to one campaign are serialized. Each runs in one transaction. Clients still cannot insert, update, or delete `campaign_members`, or update `campaigns.owner_id`.

| RPC                                                        | Who       | Effect and errors                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `leave_campaign(p_campaign_id)`                            | A member  | Deletes the caller's membership row. Unknown, inaccessible, and already-left campaigns all return `campaign_membership_unavailable`. The owner gets `campaign_leave_owner_must_transfer`.                                                                                                 |
| `remove_campaign_member(p_campaign_id, p_profile_id)`      | The owner | Deletes a `member` row. Non-owners get `42501` (`campaign_member_owner_required`). Removing yourself is `campaign_member_remove_owner`; a missing player is `campaign_member_unavailable`.                                                                                                |
| `transfer_campaign_ownership(p_campaign_id, p_profile_id)` | The owner | Immediately demotes the caller to `member`, promotes the target, and updates `owner_id`. The target must be a current member whose Auth user is not soft-deleted. Errors: `campaign_transfer_owner_required` (`42501`), `campaign_transfer_self`, `campaign_transfer_target_unavailable`. |

A null argument raises `22023`. Pending invitations stay pending after a transfer, and the new owner manages them. A removed or departed player can be invited again; they rejoin with a new membership row.

`private.handle_campaign_member_departure(campaign_id, profile_id)` runs inside leave and remove, after the membership row is deleted. It is the one place where milestones attach departure side effects. It may change state but must never delete player-owned rows. Today it clears `in_party` on the departed player's characters in that campaign (see [Characters and party](#characters-and-party)). Executable by `postgres` only.

### Retention rules for player-owned data

- Leaving or being removed deletes only the membership row. Access to campaign data depends on membership, so it ends in the same transaction.
- Player-owned tables reference the campaign and the player (`campaign_id` and `owner_id`/`author_id`, both `ON DELETE CASCADE`). They must not reference `campaign_members.id` or `(campaign_id, profile_id)`, which would either cascade the data away on departure or block leaving.
- Rejoining restores access to retained data with no migration step. The campaign owner never gains access to a departed player's private data.
- Deleting a campaign deletes everything in it. Deleting a member's account deletes that member's own data and no one else's.
- Soft-deleted Auth users (`deleted_at` set) do not fire the foreign keys. A soft-deleted owner keeps owning their campaigns, and a soft-deleted member keeps a membership row. Soft-deleted users cannot receive a transfer. Handling them fully needs a decision once an account-deletion flow exists.

## Default privileges

Migration `20261113100000_harden_default_privileges` revokes the default grants that `postgres` gave to `anon`, `authenticated`, and `service_role` on new tables, sequences, and functions in `public`, and removes the default `EXECUTE` for `PUBLIC` on new functions. New objects are therefore not reachable through the API until a migration grants access explicitly, and every migration still revokes and grants explicitly. Existing grants are unchanged. Migrations run as `postgres`, which cannot change `supabase_admin`'s own defaults in `public`; those do not apply to objects migrations create. The `storage` schema defaults are unchanged and are reviewed when Storage is first used.

## Generated types

`implementation/frontend/src/types/database.ts` is generated. After `npm run db:migrate`, run `npm run db:types` from `implementation/backend`, then `npx prettier --write src/types/database.ts` from `implementation/frontend`. New membership code uses `Database['public']['Functions'][…]` for RPC arguments; the shared Supabase client is not yet typed with `Database`.

## Characters and party

Characters exist only inside a campaign and belong to one player. Neither can change after creation. Access depends on current membership, so a departed player's characters are kept but invisible to everyone, including the player, until they rejoin.

### Tables

- `public.characters` is the summary every current member can read: `name` (1–80 characters), optional `species`, `class_name`, `subclass` and `background` (1–60 characters each), `level` (1–20), `status` (`active`, `retired`, `deceased`), `in_party`, `sheet_visibility` (`private` or `campaign`), `portrait_path`, and `status_changed_at`, `created_at` and `updated_at`. Text is trimmed and free of control characters; empty optional fields are stored as null.
- `public.character_sheets` is the 1:1 body, created with the character and removed only by cascade: `max_hp`, `current_hp`, `temp_hp`, `armor_class`, `speed` (columns, because they change mid-session) and `sheet jsonb`, a version-1 body (abilities, saving throws, skills, attacks, features, spells, notes, alignment, experience). Derived values (modifiers, proficiency bonus, passive Perception) are computed in the client and never stored.
- The purse is three more columns on `character_sheets`, `cp`, `sp` and `gp` (see [Inventory and coins](#inventory-and-coins)).
- `characters.campaign_id` references `campaigns` and `characters.owner_id` references `profiles`, both `ON DELETE CASCADE`. Neither references `campaign_members`, per the retention rules above.

### Integrity

| Rule                                                                         | Enforced by                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| One active character per player per campaign                                 | Partial unique index `characters_one_active_per_player_idx (campaign_id, owner_id) WHERE status = 'active'`, so it holds for every write path and under concurrency                                                                                                                                                                        |
| Only an active character can be in the party                                 | `characters_party_requires_active` check                                                                                                                                                                                                                                                                                                   |
| `id`, `campaign_id` and `owner_id` never change                              | `private.guard_character_write` trigger (`character_reassignment_forbidden`), plus no column grant                                                                                                                                                                                                                                         |
| A character is created, or joins the party, only while its owner is a member | The same trigger (`character_owner_not_member`)                                                                                                                                                                                                                                                                                            |
| `status_changed_at` follows `status`                                         | The same trigger                                                                                                                                                                                                                                                                                                                           |
| Sheet structure and size                                                     | `character_sheets_sheet_check`: object of at most 64 KiB, known keys only, ability scores 1–30, known skill values, at most 30 attacks, each with a lowercase UUID `id` unique within the sheet (M03.8), via `private.character_sheet_is_valid` (pure, executable by `authenticated` because check constraints run under the writing role) |
| Vitals                                                                       | `max_hp` 1–9999, `current_hp` 0–`max_hp`, `temp_hp` 0–9999, AC 0–99, speed 0–999                                                                                                                                                                                                                                                           |

Because only one character can be active and only active characters can be in the party, a player has at most one in-party character per campaign.

### Access

RLS is enabled on both tables. `authenticated` has no insert grant, `anon` and `service_role` have none at all.

| Data                               | Authenticated access                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Character summaries (all statuses) | Read by current members of the campaign, for characters whose owner is also a current member. The campaign owner is an ordinary member here.                                                       |
| Summary edits                      | The owner updates `name`, `species`, `class_name`, `subclass`, `background`, `level`, `sheet_visibility` and `portrait_path` while a member. `status` and `in_party` change only through the RPCs. |
| Sheet read                         | The owner always; other current members only when `sheet_visibility = 'campaign'`. **The campaign owner has no override.**                                                                         |
| Sheet edit                         | The owner only, for `max_hp`, `current_hp`, `temp_hp`, `armor_class`, `speed` and `sheet`. The app saves the body with an `updated_at` filter, so a stale save matches no row.                     |
| Delete a character                 | The owner, any status. The sheet and portrait go with it.                                                                                                                                          |

### RPCs

`SECURITY DEFINER`, executable only by `authenticated`. Each locks the campaign row `FOR SHARE` (which conflicts with the membership RPCs' `FOR NO KEY UPDATE`, so character and membership changes serialize, while characters of different players run in parallel), then the character row, in that order.

| RPC                                                                                                               | Effect and errors                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_character(p_campaign_id, p_name, p_species, p_class_name, p_subclass, p_background, p_level, p_in_party)` | Creates an active character and its sheet for the caller; returns the id. `character_campaign_required` (`22023`), `character_name_invalid`, `character_details_invalid`, `character_level_invalid`, `character_campaign_unavailable` (unknown, inaccessible and departed look the same), `character_active_exists`. |
| `set_character_status(p_character_id, p_status)`                                                                  | Any move among `active`, `retired` and `deceased`; the one-active rule is the only restriction. Leaving `active` clears `in_party`; returning to `active` does not set it. Same status is a no-op. `character_unavailable`, `character_status_invalid`, `character_active_exists`.                                   |
| `set_character_in_party(p_character_id, p_in_party)`                                                              | Joins or leaves the party. Joining needs an active character (`character_not_active`). Leaving always works. `character_unavailable`.                                                                                                                                                                                |

A null argument raises `22023` (`character_required`). Errors are `P0001` unless noted.

### Party and lifecycle

- The **party** is derived, not stored: current members who own an active character with `in_party`. The Party panel joins `get_campaign_party` with the characters query in the client.
- **Leaving or removal** keeps every character and sheet and only clears `in_party` (status is unchanged). Remaining members stop seeing them, and the leaver sees nothing.
- **Rejoining** restores access to the same rows. `in_party` stays false until the owner re-joins the party. Their still-active character blocks creating another until it is retired, marked deceased or deleted.
- **Ownership transfer** changes nothing about characters, and the new owner still cannot read private sheets.
- **Deleting a campaign** deletes its characters and sheets, including a departed player's. **Deleting a member's account** deletes only their own.

### Portraits

A private Storage bucket, `character-portraits` (2 MiB; PNG, JPEG or WebP), holds one picture per upload at `<character id>/<random>.<png|jpg|webp>`. `characters.portrait_path` is constrained to that shape for its own character. A new picture gets a new name, never an overwrite. Anyone who may read the character's summary may read its portrait (it is summary-level, whatever the sheet's visibility); only the owner, while a member, adds one, and only the owner removes one. The helper `private.portrait_character_id(name)` maps an object name to its character.

## Inventory and coins

Coins and items belong to a character and follow the same access rules as its sheet. They are kept, but invisible, while the owner is not a member, and come back on rejoining.

### Tables

- `character_sheets.cp`, `sp` and `gp` are the purse: whole coins, `integer NOT NULL DEFAULT 0`, each 0–9,999,999 (`character_sheets_currency_check`). There are no electrum or platinum coins (10 cp = 1 sp, 10 sp = 1 gp; the app derives the total, it is never stored). Authenticated users can read the columns but have no write grant on them, so balances change only through `adjust_character_currency`.
- `public.character_items` holds the inventory: `id`, `character_id` (references `characters`, `ON DELETE CASCADE`), `name` (1–80 characters, trimmed, no control characters), `quantity` (0–9,999, default 1), `weight` (`numeric(7, 2)`, per item, 0–99,999.99, null when unknown), `description` (1–2,000 characters, null when empty, newlines and tabs allowed), `equipped`, `attuned`, `created_at` and `updated_at`. Index on `character_id`. `crafting_item_id` (M04) links an item to a crafting-guide catalogue item; see [Crafting](#crafting).
- `public.character_currency_log` records each applied coin change: `id`, `seq` (identity, for ordering), `character_id` (cascade), `created_at`, the net change `cp_delta`, `sp_delta`, `gp_delta` and the balances after it, `cp_after`, `sp_after`, `gp_after`. At least one delta is non-zero. Only the newest 100 rows per character are kept.

### Integrity

| Rule                                                                 | Enforced by                                                                                                                      |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| An item never moves to another character, and its `id` never changes | `private.guard_character_item_write` trigger (`item_reassignment_forbidden`), plus no column grant on `character_id` for updates |
| At most 200 items per character, under concurrency                   | The same trigger, on insert, after locking the character row (`item_limit_reached`)                                              |
| Names, quantity, weight and description bounds                       | `character_items_*_check` constraints. A weight of 100,000 or more overflows the column (`22003`) before the check runs.         |
| Balances stay within 0–9,999,999                                     | `character_sheets_currency_check`                                                                                                |
| `updated_at` follows item updates                                    | `set_updated_at` trigger                                                                                                         |
| Log rows reconcile with the purse                                    | Written by `adjust_character_currency` inside the same locked transaction as the balance change                                  |

### Access

RLS is enabled on `character_items` and `character_currency_log`; `anon`, `service_role` and `public` have no access to either.

| Data                         | Authenticated access                                                                                                                                                                                                                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Items and the coin log: read | The character's owner while a member; other current members only when `sheet_visibility = 'campaign'`. **The campaign owner has no override.**                                                                                                                                                              |
| Items: add, edit, delete     | The owner only, while a member. Insert is limited to `character_id`, `name`, `quantity`, `weight`, `description`, `equipped` and `attuned`; update to the same minus `character_id`. `id` and the timestamps are never supplied. The app edits with an `updated_at` filter, so a stale edit matches no row. |
| Coin log: write              | Nobody through the API (select only).                                                                                                                                                                                                                                                                       |
| Balances                     | Read with the sheet. Written only by `adjust_character_currency`.                                                                                                                                                                                                                                           |

### RPCs

`SECURITY DEFINER`, executable only by `authenticated`. They use the character prelude: reject null arguments, find the character (or the item's character) owned by the caller, lock the campaign row `FOR SHARE`, re-check membership in a fresh statement, then lock the target row `FOR UPDATE`. Anyone who is not the owner, a current member, or the owner of an existing row gets the same "unavailable" error, so existence is not revealed.

| RPC                                                           | Effect and errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `adjust_character_currency(p_character_id, p_cp, p_sp, p_gp)` | Adds the deltas (negative spends; a null delta counts as 0) to the locked purse and returns `cp, sp, gp, updated_at`. Several coins change together or not at all. All-zero deltas are a no-op: no write, no log row. Concurrent calls both apply, in order. Writes one `character_currency_log` row per applied change and trims to 100. `currency_required` and `currency_amount_invalid` (each delta within ±9,999,999) are `22023`; `character_unavailable`, `currency_insufficient` (any balance would go below 0) and `currency_limit_exceeded` are `P0001`. |
| `adjust_character_item_quantity(p_item_id, p_delta)`          | Adds a delta (−9,999 to 9,999) to an item's quantity and returns the new value. An item at 0 stays; deleting is separate. A zero delta writes nothing. `item_required` and `item_quantity_invalid` (bad delta) are `22023`; `item_unavailable`, `item_quantity_insufficient` and `item_quantity_invalid` (result above 9,999) are `P0001`.                                                                                                                                                                                                                         |

### Sheet token

Coins live on the sheet row, so every coin change moves `character_sheets.updated_at`, which is also the body's optimistic-concurrency token. The RPC returns the new `updated_at` and the client writes it into the sheet cache, so a body save in the same tab does not conflict. A coin change on another device makes a pending body save fail with the usual `sheet_conflict` copy, as a vitals change already does.

### Lifecycle

- **Leaving or removal** keeps items, balances and the log. The leaver can no longer read or change them, and other members stop seeing them even on a shared sheet. **Rejoining** restores access to the same rows.
- **Deleting a character** deletes its items and log. **Deleting a campaign** deletes everything in it, including a departed player's. **Deleting a member's account** deletes only their own.

## Character imports

A player can bring a character in from a document, or bring later changes into an existing one. The app parses and reviews the document; the database only adds atomicity and a record of what happened. Neither RPC grants anything a player could not already do one write at a time, and neither can change `status`, `in_party`, `sheet_visibility`, `portrait_path`, the owner, or the campaign.

### Table

`public.character_imports` records each successful import: `id`, `character_id` (references `characters`, `ON DELETE CASCADE`), `imported_by` (references `profiles`, `ON DELETE CASCADE`), `kind` (`new` or `update`), `source_label` (1–120 characters, trimmed, no control characters, null when empty), `change_count` (0 or more) and `imported_at`. Indexed by `character_id`. The source document itself is not stored.

- `change_count` is, for `new`, one for the character plus the number of items plus one if coins were added, and for `update`, the number of changes the player selected.
- Imported coin changes appear in `character_currency_log` as ordinary rows; the log has no source column.

### Access

RLS is enabled; `anon`, `service_role` and `public` have no access.

| Data                   | Authenticated access                                                                                                                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read                   | Same rule as the sheet: the owner while a member, other current members only when `sheet_visibility = 'campaign'`. **The campaign owner has no override.**                                                                       |
| Insert, update, delete | Nobody through the API (select only). Rows are written only by `private.record_character_import`, which the two RPCs call as their last step, so a failed import records nothing. The history goes away only with its character. |

### RPCs

Both are `SECURITY INVOKER` and executable only by `authenticated`: every write runs under the caller's own grants, RLS, guard triggers, caps and check constraints. Only `private.record_character_import` is `SECURITY DEFINER`; it re-checks that the caller owns the character and is a current member. Payloads are database-shaped (the client parses the document); every key and type is checked before anything is written.

| RPC                                                                             | Effect and errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `import_character(p_campaign_id, p_character, p_source_label)`                  | Creates the character (active, out of the party, private, no portrait) through `create_character`, then its vitals and body, items (at most 200) and coins (through `adjust_character_currency`, one log row), and the history row, in one transaction. Returns the new id. Any failure leaves nothing behind.                                                                                                                                                                                                                 |
| `apply_character_update(p_character_id, p_expected, p_changes, p_source_label)` | Applies the selected details, vitals, full body replacement, item adds, updates and removes, and coin targets, in one transaction, and returns the sheet's new `updated_at`. `p_expected` carries the character's, the sheet's and each targeted item's `updated_at`; any difference fails the whole update. Locks the campaign and sheet in the usual order (through `adjust_character_currency(…, 0, 0, 0)`, which changes and logs nothing), then the character row. `p_changes` may carry an informational `change_count`. |

Errors: `import_invalid` (wrong payload shape, a forbidden key, an empty `p_changes`), `import_values_invalid` (a value the table rules refuse) and `import_source_invalid` (a bad label) are `22023`. `import_conflict` (the character, sheet or an item changed after the review was loaded) and `character_unavailable` (unknown, inaccessible, someone else's, or departed) are `P0001`. Errors from the inner functions (`character_active_exists`, `character_campaign_unavailable`, `item_limit_reached`, `currency_limit_exceeded`, `currency_insufficient`) pass through unchanged.

## Notes

`public.notes` holds the journal: each note is **private** (its author only) or **shared with the campaign** (every current member reads and edits it). Access is computed from current membership, so the departure hook is unchanged.

### Table

`id`, `campaign_id` (references `campaigns`, `ON DELETE CASCADE`), `author_id` (references `profiles`, `ON DELETE CASCADE`, default `auth.uid()`), `visibility` (`private` default, or `campaign`), `title` (1–120 characters, trimmed, no control characters), `body` (0–20,000 characters, default empty; newlines and tabs allowed, other control characters not), `character_id` (optional link), `updated_by` (the last editor; `ON DELETE SET NULL`), `created_at` and `updated_at`. Indexes on `(campaign_id, updated_at desc)`, `(author_id, campaign_id)` and `character_id`.

`(character_id, campaign_id)` references `characters (id, campaign_id)` with `ON DELETE SET NULL (character_id)`: deleting a character clears only the link and keeps the note and `updated_by`.

### Integrity

| Rule                                                                    | Enforced by                                                                                                    |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `id`, `campaign_id`, `author_id` and `created_at` never change          | `private.guard_note_write` trigger (`note_reassignment_forbidden`), plus no column grant                       |
| Only the author changes `visibility`                                    | The same trigger (`note_visibility_author_only`)                                                               |
| At most 500 notes per author per campaign, under concurrency            | The same trigger on insert, after an advisory lock (`note_limit_reached`)                                      |
| A link points at a character a current member of the same campaign owns | The same trigger on a new or changed link (`note_character_unavailable`), with the foreign key as the backstop |
| `updated_by` is the caller                                              | The same trigger. Foreign-key actions (a deleted character or account) run nested and pass through untouched.  |
| Title and body bounds                                                   | `notes_title_check`, `notes_body_check`, `notes_visibility_check`                                              |
| `updated_at` follows updates                                            | `set_updated_at` trigger                                                                                       |

### Access

`anon`, `service_role` and `public` have no access. `authenticated` has select and delete, insert on `campaign_id, visibility, title, body, character_id`, and update on `visibility, title, body, character_id`.

| Action                    | Who                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Read                      | Current members read shared notes; an author reads their own while a member. **The campaign owner has no override on private notes.** |
| Create                    | A current member, as themselves.                                                                                                      |
| Edit title, body and link | Any current member for a shared note; the author for their own private note.                                                          |
| Change visibility, delete | The author only, while a member.                                                                                                      |

The app saves with an `updated_at` filter (optimistic concurrency): a stale save matches no row, and the client re-reads to tell a conflict (still readable) from a note that is gone.

### Lifecycle

- **Leaving or removal** keeps every note. The leaver reads and writes nothing; members still read and edit the leaver's shared notes but cannot delete them or make them private. **Rejoining** restores the author's access to both.
- **Deleting a campaign** deletes every note in it, including a departed author's. **Deleting a member's account** deletes their notes and clears `updated_by` on notes they edited.

## Adventures

`public.adventures` holds the map table's board. A **main** adventure is the campaign's storyline: every current member reads and edits it, and it has no participants. A **personal** or **side** adventure belongs to its **accepted participants**, each represented by one character, and is visible only to them, **the campaign owner included**, unless every accepted participant agrees to share it with the **party** (visibility `party`, read-only for party members). Participants join by proposal, approval, and invitation (M03.6, [plan](../completed/M03.6-Adventure-Collaboration.md)). Access is computed from current membership, so a departed player's access stops through RLS, and the departure hook records what that means for shared threads.

### Tables

- `adventures`: `id`, `campaign_id` (`ON DELETE CASCADE`), `created_by` (`ON DELETE CASCADE`, default `auth.uid()`), `type` (`main`, `side`, `personal`), `visibility` (`participants`, `party`, or `campaign`; a check ties it to the type, so main is always `campaign`, and `party` is for personal and side adventures only; it is derived, never written by a client), `status` (`pending` default, `in_progress`, `on_hold`, `completed`), `title` (1–120, one line), `description` (0–4,000; newlines and tabs allowed), `next_step` and `reference` (0–280, one line), `updated_by`, `status_changed_at` and `status_changed_by` (`ON DELETE SET NULL`), `archived_at`, `created_at` and `updated_at`. `(id, campaign_id)` is unique so children can pin themselves to the adventure's campaign.
- `adventure_participants`: the character that takes part, with `profile_id` its owner. Composite foreign keys to `characters (id, campaign_id)` and `characters (id, owner_id)` (both `ON DELETE CASCADE`) guarantee the character belongs to the same campaign and the owner is that character's owner. `status` is `proposed`, `invited`, `accepted`, `declined`, or `left`. `invited_by` (`ON DELETE SET NULL`), `share_consent` and `share_consent_at` (a check ties them together, and consent needs `accepted`), `responded_at` and `updated_at`. One row per `(adventure_id, character_id)`, and a partial unique index `adventure_participants_one_live_per_player_idx` allows **one live row (`proposed`, `invited`, or `accepted`) per player per adventure**.
- `adventure_invite_approvals`: `(participant_id, approver_id)` is the primary key, with `approved_at`; both keys cascade. A proposal becomes `invited` when every current accepted participant has an approval.
- `adventure_objectives`: `title` (1–200), `done`, `created_by`, `completed_by` and `completed_at` (`ON DELETE SET NULL`). `done` must agree with `completed_at`. `handoff_id` (nullable, `ON DELETE SET NULL`) links a row created by a handoff to its source (M03.9).
- `adventure_updates`: an append-only log. `author_id` (`ON DELETE CASCADE`), `body` (1–2,000; newlines and tabs allowed). `handoff_id` (nullable, `ON DELETE SET NULL`) links an update created by a handoff to its source (M03.9).

### Integrity

| Rule                                                                                                                                                                                                                                | Enforced by                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `campaign_id`, `created_by`, `created_at` and `visibility` never change                                                                                                                                                       | `private.guard_adventure_write` (`adventure_reassignment_forbidden`), plus no column grant                                                                                                                                                                                                          |
| A main adventure never becomes personal or side, or the reverse                                                                                                                                                                     | The same trigger (`adventure_type_change_forbidden`)                                                                                                                                                                                                                                                |
| An archived adventure is read-only; only its creator archives or restores it                                                                                                                                                        | The same trigger (`adventure_archived`, `adventure_archive_creator_only`). The trigger stamps `archived_at`.                                                                                                                                                                                        |
| Who last changed the status, and when; who last edited                                                                                                                                                                              | The same trigger sets `status_changed_*` and `updated_by` from the caller                                                                                                                                                                                                                           |
| At most 50 objectives per adventure, 500 updates per adventure, 200 adventures per creator per campaign, under concurrency                                                                                                          | Advisory-locked triggers and `create_adventure` (`adventure_objective_limit_reached`, `adventure_update_limit_reached`, `adventure_limit_reached`)                                                                                                                                                  |
| A ticked objective records who ticked it and when                                                                                                                                                                                   | `private.guard_adventure_objective_write`                                                                                                                                                                                                                                                           |
| Participant keys never change; a main adventure has no participants; only the allowed status transitions and consent rules happen (`proposed → invited → accepted` or `declined`, `accepted → left`, consent only while `accepted`) | `private.guard_adventure_participant_write` (`adventure_participant_transition_forbidden`, `adventure_main_has_no_participants`)                                                                                                                                                                    |
| At most 10 live participations per adventure, and one per player                                                                                                                                                                    | `propose_adventure_participant` under the adventure lock (`adventure_participant_limit_reached`, `adventure_player_already_participating`), and the partial unique index                                                                                                                            |
| A personal or side adventure with no accepted participant is deleted; otherwise it is reconciled (pending proposals may be sent, sharing may complete)                                                                              | `private.after_adventure_participant_delete`, after a participant is deleted                                                                                                                                                                                                                        |
| `visibility` follows consent: `party` exactly when the adventure is not archived and every accepted participant has consented; a client cannot set it                                                                               | `private.derived_adventure_visibility`, `private.reconcile_adventure`, `private.guard_adventure_write` (`adventure_visibility_forbidden`, `23000`), and deferred constraint triggers that fail a commit that leaves a party share without full consent (`adventure_share_consent_missing`, `23000`) |
| Archiving ends a share and clears every consent, so restoring never republishes                                                                                                                                                     | `private.after_adventure_archive_change` and `reconcile_adventure`                                                                                                                                                                                                                                  |
| Field bounds                                                                                                                                                                                                                        | The `adventures_*_check`, `adventure_objectives_*_check` and `adventure_updates_body_check` constraints                                                                                                                                                                                             |

### Access

`anon`, `service_role` and `public` have no access. `authenticated` has select on all five tables, update on `type, status, title, description, next_step, reference, archived_at` of `adventures`, insert on `(adventure_id, title)` and update on `(title, done)` and delete of objectives, and insert on `(adventure_id, body)` and delete of updates. Nothing inserts, updates, or deletes a participant or an approval directly, and nothing inserts or deletes an adventure. Policies go through helpers: `private.visible_adventure_ids()` (accepted participants, the party for `party` adventures, and every member for main), `private.writable_adventure_ids()` and `private.editable_adventure_ids()` (accepted participants, not archived), `private.participating_adventure_ids()`, and `private.current_party_campaign_ids()` (campaigns where the caller is a current member with an active, in-party character). A party member reads a shared adventure, its objectives and updates, and its **accepted** participants only. Proposed, invited, declined, and left rows and approvals are visible to accepted participants alone, so no list, count, or embed reveals a private thread or a pending invitation.

| Action                                            | Who                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read a main adventure, its objectives and updates | Any current member                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Read a personal or side adventure                 | Its accepted participants, while members. While it is shared (`party`), also party members. **The campaign owner has no override.** An archived one stays readable, read-only, by its accepted participants                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Edit details, status, objectives, and updates     | Accepted participants (anyone who can read a main adventure), unless it is archived. The party reads only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Archive or restore                                | A main adventure: its creator, and it is hidden from everyone else. A personal or side one: its creator while an accepted participant, or any accepted participant once the creator has left. Archiving ends a share and freezes pending invitations                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Delete an update                                  | Its author, while the adventure is editable                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Create                                            | `create_adventure(p_campaign_id, p_type, p_title, p_character_id, p_next_step, p_description)` only: `SECURITY DEFINER`, executable by `authenticated` only. It locks the campaign `FOR SHARE`, then the character, and inserts the adventure and its participant in one transaction. Personal and side adventures need one of the caller's own characters of any status; main takes none. Errors: `adventure_campaign_required`, `adventure_type_invalid`, `adventure_title_invalid`, `adventure_details_invalid`, `adventure_main_has_no_participants`, `adventure_character_required` (`22023`); `adventure_character_unavailable`, `adventure_campaign_unavailable`, `adventure_limit_reached` (`P0001`). |

Every collaboration RPC is `SECURITY DEFINER`, executable by `authenticated` only, and locks campaign, then character where one is involved, then adventure, and re-checks state under the lock.
| Propose | `propose_adventure_participant(p_adventure_id, p_character_id)`: an accepted participant proposes an **active** character of another current member who has no live row in it. A sole participant's proposal is `invited` at once; otherwise it is `proposed` and waits for every accepted participant's approval. Errors: `adventure_unavailable`, `adventure_character_unavailable`, `adventure_player_already_participating`, `adventure_participant_limit_reached`, `adventure_main_has_no_participants`, `adventure_archived` |
| Approve, reject, withdraw | `approve_adventure_participant(p_participant_id)`; `cancel_adventure_participant(p_participant_id)` deletes a proposed or invited row (reject or withdraw). Stale state: `adventure_proposal_unavailable` |
| Answer an invitation | `respond_to_adventure_invitation(p_participant_id, p_accept, p_keep_shared default false)`: the invited character's owner accepts (and chooses whether a shared adventure stays shared; not keeping it makes it private and clears every consent) or declines. Stale state: `adventure_invitation_unavailable` |
| Leave | `leave_adventure(p_adventure_id)`: an accepted participant but the last becomes `left`, loses their consent and approvals, and loses access at once. The last one gets `adventure_last_participant` |
| Share with the party | `set_adventure_share_consent(p_adventure_id, p_consent)`: sets or clears the caller's consent. Declining ("Not now") or stopping clears **every** consent. The adventure becomes `party` when every accepted participant consents |
| Discover requests | `list_my_adventure_invitations(p_campaign_id)` returns, for the caller's invited characters, only the title, type, character, inviter, time, and whether it is shared. `count_my_adventure_requests(p_campaign_id)` counts invitations, proposals awaiting the caller, and share requests awaiting them |

The app saves details with an `updated_at` filter (optimistic concurrency), as notes do. Status changes, objectives, and updates are small single-field writes where the last write wins.

### Lifecycle

- **Leaving or removal from the campaign** (`private.handle_campaign_member_departure`, M03.6 D9): in a thread with another accepted participant, the departing player's participation becomes `left`; a thread where they are the only accepted participant is **kept** (invisible while they are away), its share ends, and its pending proposals and invitations are deleted; proposals and invitations to the departing player's characters are deleted, as are their approvals, and each affected adventure is reconciled. Main adventures are untouched: members still read and edit them. **Rejoining** restores sole threads only, private; `left` rows stay `left` and need a new invitation.
- **Deleting a character** deletes its participations. A shared thread with other accepted participants stays and is reconciled; a thread only it was in is deleted, with its objectives and updates. The app's delete confirmation gives both counts.
- **Deleting a campaign** deletes every adventure in it. **Deleting a member's account** deletes the adventures they created (main ones included) and the updates they wrote, and clears the other attributions.

## Adventure handoffs

`public.adventure_handoffs` keeps the DM recap a player brought into an adventure, verbatim, with a record of what it applied (M03.9, [plan](../completed/M03.9-DM-Handoffs.md)). Nothing parses it: the app builds a prompt around the text, the player gives it to an outside writing assistant, and pastes back a JSON proposal that they review before anything is saved. A handoff never changes type, visibility, participants, consent, invitations, archive state, characters, sheets, or notes.

### Table

- `adventure_handoffs`: `id`, `adventure_id` and `campaign_id` (a composite foreign key to `adventures (id, campaign_id)`, `ON DELETE CASCADE`), `imported_by` (`ON DELETE CASCADE`, default `auth.uid()`), `kind` (`new` or `attach`), `source_label` (1–120, one line, null when empty), `source_text` (1–65,536 bytes, with a non-space character; newlines and tabs allowed, other control characters not), `applied` (a JSON object: `fields`, `objectives_added`, `objectives_changed`, `update`), `change_count` (0 or more) and `imported_at`. Indexed by `(adventure_id, imported_at desc)` and by `imported_by`. A source created by a change that was later deleted keeps its row; deleting the source clears `handoff_id` on the objectives and updates it created and keeps their content.

### Integrity

| Rule                                                                                                                                | Enforced by                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| At most 50 sources per adventure, under concurrency                                                                                 | `private.guard_adventure_handoff_insert` (advisory lock; `handoff_limit_reached`)                                                           |
| Clients cannot write a source or a `handoff_id`                                                                                     | No insert or update grant on the table, and no column grant on the link columns. Only `private.record_adventure_handoff` writes them        |
| A source tags only rows its importer created in the same transaction                                                                | `private.record_adventure_handoff` (`created_by` or `author_id = auth.uid()` and `created_at = now()`)                                      |
| A handoff changes only title, status, next step, reference, description, objectives (add, rename, complete, reopen), and one update | `private.handoff_changes_are_valid` allows only those keys at every level, so any other key is refused (`handoff_invalid`)                  |
| A stale review never overwrites                                                                                                     | `attach_adventure_handoff` compares `adventures.updated_at` and each targeted objective's `updated_at` under the locks (`handoff_conflict`) |

### Access

`authenticated` has select and delete on the table; `anon`, `service_role` and `public` have nothing. **Read:** anyone who can read the adventure (`private.visible_adventure_ids()`), so party members read the sources of a shared adventure while it is shared. **Delete:** the importer only, while the adventure is editable (`private.editable_adventure_ids()`), so never while archived. **Attach or start:** anyone who can edit the adventure, through the two RPCs below. The campaign owner has no override on private threads.

| Action | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Attach | `attach_adventure_handoff(p_adventure_id, p_expected, p_changes, p_source_text, p_source_label default null)`: `SECURITY INVOKER`, executable by `authenticated` only. `private.lock_handoff_target` locks the campaign `FOR SHARE`, then the adventure `FOR UPDATE`, and refuses an adventure the caller cannot edit. Every write then runs as the caller, so every existing policy, guard, check, and cap applies. An empty `p_changes` keeps the source only and ignores `p_expected` |
| Start  | `create_adventure_from_handoff(p_campaign_id, p_type, p_character_id, p_changes, p_source_text, p_source_label default null)`: `SECURITY INVOKER`. It calls `create_adventure` (so a personal or side adventure starts private to the creator's character), then applies status and reference, adds the objectives and the update, and records the source                                                                                                                                |
| Errors | `handoff_invalid`, `handoff_values_invalid`, `handoff_source_invalid` (`22023`); `handoff_conflict`, `handoff_limit_reached` (`P0001`). The adventure's own errors (`adventure_unavailable`, `adventure_archived`, `adventure_objective_limit_reached`, `adventure_limit_reached`, and the rest) pass through unchanged                                                                                                                                                                  |

### Lifecycle

A source stays when its importer leaves the campaign, and access follows the adventure like updates do. Deleting an adventure or a campaign deletes its sources. Deleting the importer's account deletes the sources they brought in, and clears `handoff_id` on what they created.

## Dice rolls

`public.dice_rolls` is the shared roll log. **The server alone chooses the faces:** clients can read rolls and call `roll_dice`, and nothing else. A roll is visible to every current member (`campaign`) or only to its roller (`self`).

### Table

`id`, `campaign_id` (references `campaigns`, `ON DELETE CASCADE`), `roller_id` (references `profiles`, `ON DELETE CASCADE`), `character_id` (optional), `visibility` (`campaign` or `self`), `source` (`tray`, `ability`, `save`, `skill`, `initiative`, `attack`, `damage`, `text`), `label` (optional, 1–80 characters), `expression` (the canonical form, such as `2d20kh1 + 5`, 1–160 characters), `terms` (the validated spec, jsonb array), `dice` (every face rolled, jsonb: one array per term of `{value, kept}`, empty for a constant), `total` and `created_at`.

Two foreign keys, `(character_id, campaign_id)` to `characters (id, campaign_id)` and `(character_id, roller_id)` to `characters (id, owner_id)`, both `ON DELETE SET NULL (character_id)`: a roll may name only the roller's own character in the campaign, and deleting the character keeps the roll and clears the link. Indexes: `(campaign_id, created_at desc)` and `(roller_id, campaign_id, created_at desc)` (the rate limit).

### Integrity and the RPC

`roll_dice(p_campaign_id, p_terms, p_visibility, p_source, p_label, p_character_id)` is `SECURITY DEFINER`, executable by `authenticated` only, and returns the stored row. The client sends a structured spec, never results. It locks the campaign `FOR SHARE`, requires current membership, and then:

| Rule                                                                                                                                                                                                              | Enforced by                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 1–20 terms; dice terms `{kind, sign, count 1–100, sides 2–1000, keep?}`; constants within ±10,000; at most 100 dice in all; no unknown keys                                                                       | `private.validate_dice_terms` (`22023`, `dice_terms_invalid`) |
| Bad visibility, source, or a label over 80 characters                                                                                                                                                             | `roll_dice` (`22023`, `dice_roll_invalid`)                    |
| Not a current member                                                                                                                                                                                              | `42501`, `not_a_member`                                       |
| A character that is not the caller's, in this campaign                                                                                                                                                            | `42501`, `character_unavailable`                              |
| At most 20 rolls in 10 seconds per roller per campaign, private rolls included, under concurrency (advisory lock)                                                                                                 | `roll_dice` (`P0001`, `dice_rate_limited`)                    |
| Faces come from `extensions.gen_random_bytes`: four bytes as an unsigned 32-bit draw, a draw in the biased tail (at or above the largest multiple of the sides) is redrawn                                        | `private.random_int`                                          |
| Keep highest or lowest orders faces by value, earliest die first on a tie; `total` is the signed sum of kept faces plus signed constants; the stored `terms` and `expression` are rebuilt from the validated spec | `private.roll_terms`                                          |
| Only the newest 300 rolls per campaign are kept                                                                                                                                                                   | `roll_dice` deletes the older ones after each insert          |

`private.random_int`, `dice_int_between`, `validate_dice_terms` and `roll_terms` are executable by no client role.

### Access

`anon`, `service_role` and `public` have no access. `authenticated` has **select only**: no insert, update, or delete. The one policy reads a roll when its campaign is one the caller belongs to and the roll is `campaign` or the caller's own. **The campaign owner has no override on private rolls.**

### Realtime

The `supabase_realtime` publication holds `dice_rolls` and, since M03.7 Phase 6, `character_sheets`, `notes`, `adventures`, `adventure_participants`, `adventure_objectives`, `adventure_updates` and (M03.9) `adventure_handoffs` and (M04) `crafting_rests`, all with default replica identity. Postgres-changes delivery checks each subscriber's select policy against the changed row, so a private roll, a private sheet, a private note, an adventure the subscriber is not in, and another campaign's rows never reach that client. The app listens for inserts and updates only: a delete event carries no row the policy has checked, so removals (and rows that stop being readable, such as a note made private) still arrive through the queries' refetch on focus. `character_sheets`, `adventure_objectives` and `adventure_updates` have no campaign column, so their events cannot be filtered by campaign; the client refetches only reads it already holds.

### Lifecycle

- **Leaving or removal** hides the log at once (access follows current membership). The member's rolls stay for the table, attributed by name, until retention removes them; rejoining restores their view.
- **Deleting a character** clears `character_id` on its rolls. **Deleting a member's account** deletes their rolls. **Deleting a campaign** deletes its log.

## Camp appearance

`public.campaign_appearances` holds each player's chosen look for their seat at the camp, per campaign: `cloak` (0–7), `skin` (0–4), `headwear` (`hood`, `hat`, `cap`, `bare`) and `pack` (`satchel`, `bedroll`, `quiver`, `none`), keyed by `(campaign_id, profile_id)`. It is cosmetic only. No row means the camp's default look, derived from the profile id.

- Both keys reference their tables with `ON DELETE CASCADE` (never `campaign_members`), so a look survives leaving and rejoining, and is removed with the campaign or the account.
- RLS is enabled. Current members read the looks of current members (a departed player's look is hidden until they rejoin). `authenticated` can select and delete (to return to the default); there is no insert or update grant.
- `set_campaign_appearance(p_campaign_id, p_cloak, p_skin, p_headwear, p_pack)` is the only write path: `SECURITY DEFINER`, executable by `authenticated` only, upserting the caller's own row after locking the campaign `FOR SHARE` as a current member. Errors: `appearance_required` and `appearance_invalid` (`22023`), `appearance_campaign_unavailable` (`P0001`, the same for unknown, inaccessible and departed), `appearance_sign_in_required` (`42501`).

## Galaxy planets

`public.galaxy_planets` stores which of a player's planets ("slots" 0, 1, 2, …) each of their campaigns occupies. The app derives a planet's position and look from its slot, so only the assignment is stored. It is per player (the same campaign can sit on different planets for different players) and cosmetic: it never grants access.

- Key `(profile_id, campaign_id)`, both `ON DELETE CASCADE` (never `campaign_members`), so a player has at most one row per campaign. `slot` is a `smallint >= 0`.
- `released_at` is null while the campaign occupies the planet. Leaving sets it and keeps the row as the rejoin preference. A partial unique index on `(profile_id, slot) where released_at is null` allows one campaign per planet, and released rows never reserve a slot.
- RLS is enabled. `authenticated` can only `select`, and the policy shows a player their own active rows for campaigns they still belong to. Released rows are never visible. There are no insert, update or delete grants.

### Triggers and RPC

- `campaign_members_assign_galaxy_planet` (AFTER INSERT) calls `private.assign_galaxy_planet`, so creation (through the owner trigger), an accepted invitation and any future membership path claim a planet in the same transaction. A rolled-back create or accept claims nothing.
- `campaign_members_release_galaxy_planet` (AFTER DELETE) sets `released_at`. It sits next to the departure hook: leave, remove and administrative deletes all release. Rows removed by a campaign or account cascade are skipped (they go with the foreign keys).
- `private.assign_galaxy_planet(profile_id, campaign_id, preferred)` is idempotent and returns the slot. For a new claim it takes the first free slot of: the preferred one, the slot remembered from an earlier membership, then the lowest unused. Nothing is ever displaced. Executable by `postgres` only.
- `move_galaxy_planet(p_campaign_id, p_slot)` moves the caller's campaign onto a free planet and returns the final slot (unchanged when the target is taken). `SECURITY DEFINER`, executable by `authenticated` only. Errors: `galaxy_planet_required` and `galaxy_planet_invalid` (`22023`, the slot must be within the six starters or the outermost planet in use), `galaxy_planet_campaign_unavailable` (`P0001`, the same for unknown, inaccessible and departed campaigns), `galaxy_planet_sign_in_required` (`42501`).
- Every write for one player holds `pg_advisory_xact_lock` on that player. Membership RPCs already hold the campaign lock when the triggers fire, and `move_galaxy_planet` takes only the advisory lock, so locks are always taken campaign first, then player.

### Lifecycle

- **Existing players** were backfilled in the migration, oldest campaign first, so their ring order is unchanged.
- **Rejoining** restores the old planet when it is free and otherwise takes the first free one.
- **Deleting a campaign or an account** deletes the affected rows and no one else's.

## Crafting

The crafting guide ("The Maker's Visions", M04) is a catalogue of items and recipes that each DM owns. **Players never read the catalogue.** They see only what their own characters hold the key materials for, through two functions. Every table below has RLS enabled and no access for `anon`, `service_role` or `public`.

### Catalogue tables (the DM's)

| Table                         | Holds                                                                                                                                                                                                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crafting_libraries`          | `owner_id` (references `profiles`, `ON DELETE CASCADE`, defaults to the caller), `name` (1–120), `description` (up to 2,000). At most 20 per owner.                                                                                                                                                       |
| `crafting_items`              | `library_id` (cascade), `slug`, `name`, `name_key` (generated `lower(btrim(name))`), `category`, `rarity`, `value_cp`, `weight`, `consumable`, `attunement`, `attunement_note`, `description`, `tags`, `source`, `harvest` (jsonb), `dm_notes`. Unique `(library_id, slug)` and `(library_id, name_key)`. |
| `crafting_recipes`            | `library_id`, `slug`, the output item and `output_quantity`, `crafting_cost_cp`, `workdays`, `tools`, `requirements`, `check_skill`, `check_dc`, `notes`, `source`, `dm_notes`. A composite foreign key keeps the output in the same library.                                                             |
| `crafting_recipe_materials`   | One line per material: `role` (`key` or `other`), `item_id`, `quantity` (1–999), `position`. 1–5 key materials and up to 20 lines per recipe.                                                                                                                                                             |
| `crafting_pack_imports`       | The import history: pack name, source label, counts added, updated and removed. The newest 100 per library are kept.                                                                                                                                                                                      |
| `campaign_crafting_libraries` | Which libraries a campaign uses: `(campaign_id, library_id)`, at most 10 per campaign.                                                                                                                                                                                                                    |

All gold values are whole copper (`value_cp`, `crafting_cost_cp`, 0–100,000,000). Packs state gold with up to two decimals and the client converts exactly. A guard trigger forbids changing `id`, `library_id` or `slug`. An item that a recipe still uses can't be deleted.

### Access

| Data                                             | Access                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Libraries, items, recipes, lines, import history | `select` for `authenticated`, and the policy allows only the library's owner. **Nobody else reads them**, including the campaign owner and the campaign's players. Library `insert` and `update` are limited to `(name, description)`. Every other catalogue write goes through `import_crafting_pack`. |
| `campaign_crafting_libraries`                    | `select` for the campaign owner. Writes only through `set_campaign_crafting_library`.                                                                                                                                                                                                                   |
| `crafting_rests`                                 | `select` for current members of the campaign (time and character count only).                                                                                                                                                                                                                           |
| `character_visions`, `character_saved_recipes`   | **No grants.** Written by `call_long_rest`, `save_vision` and `unsave_vision`, and read only through `get_character_visions`.                                                                                                                                                                           |

### Inventory link

`character_items.crafting_item_id` references `crafting_items (id)` with `ON DELETE SET NULL` (deleting a catalogue item or library clears the link and keeps the inventory item). `authenticated` can set it on insert and update. `guard_character_item_write` refuses an item that is not in a library enabled on the character's campaign (`item_catalogue_unavailable`, the same for an item that doesn't exist). A later disable keeps the link, but it stops counting.

**What counts as holding an item** (one definition, `private.crafting_held`): inventory rows with `quantity > 0` that are linked to the item, or that are unlinked and whose `lower(btrim(name))` equals the item's `name_key`. Quantities add up. A linked row never falls back to its name. Only libraries enabled on the campaign count.

### RPCs

All are `SECURITY DEFINER` with `search_path = ''`, executable by `authenticated` only, and reject null arguments (`22023`, `crafting_argument_required`) and signed-out callers (`42501`, `crafting_sign_in_required`).

| RPC                                                                     | What it does                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `import_crafting_pack(p_library_id, p_pack, p_source_label)`            | The library's owner imports a version-1 pack. It validates the whole pack, upserts items and recipes by slug, applies the optional `remove` lists, and records the import. All or nothing. Errors: `crafting_library_unavailable`, `crafting_pack_invalid` (the failing path in `detail`), `crafting_pack_reference_missing`, `crafting_name_taken`, `crafting_library_full` (2,000 items or recipes per library). |
| `delete_crafting_library(p_library_id, p_confirm)`                      | Returns `{campaigns, saved, linked_items, deleted}`. With `p_confirm = false` it only counts.                                                                                                                                                                                                                                                                                                                      |
| `set_campaign_crafting_library(p_campaign_id, p_library_id, p_enabled)` | The campaign owner enables a library they own, or disables any library on the campaign (a previous DM's stays listed and can be turned off). Errors: `crafting_campaign_owner_required` (`42501`), `campaign_unavailable`, `crafting_library_unavailable`, `crafting_campaign_library_limit`.                                                                                                                      |
| `search_crafting_items(p_character_id, p_query)`                        | Up to 8 suggestions for an item name, for the character's owner only: materials of the enabled libraries, plus the outputs of that character's own visions and saved recipes. Player-facing fields only. The query is 2–80 characters (`22023`, `crafting_query_invalid`).                                                                                                                                         |
| `call_long_rest(p_campaign_id)`                                         | The campaign owner recomputes every active character's visions and fragments for current members, in one transaction. Returns `{rest_id, called_at, character_count, library_count}` and nothing about any character. A 30-second cooldown per campaign (`crafting_rest_too_soon`). Errors: `crafting_campaign_owner_required` (`42501`), `campaign_unavailable`.                                                  |
| `get_character_visions(p_character_id)`                                 | The character's owner (a current member, any status) reads `{last_rest_at, library_count, visions, fragments, saved}` with live counts and costs. A fragment carries only an opaque id, whether it is new, the key materials held by name, and how many are missing.                                                                                                                                               |
| `save_vision` / `unsave_vision(p_character_id, p_recipe_id)`            | Save needs a current full vision (fragments can't be saved) and is capped at 200 per character (`saved_limit_reached`, `vision_unavailable`). Unsave always works. Both are idempotent.                                                                                                                                                                                                                            |

Anyone who isn't the character's owner or a current member, or who names a character that doesn't exist, gets `character_unavailable`, so existence isn't revealed. Sheet visibility makes no difference.

### Vision rules

- A character has a **vision** of a recipe when it holds at least one of **each** key material, and a **fragment** when it holds some but not all of two or more key materials. A recipe with one key material never gives a fragment.
- A rest covers **active** characters of **current members** only. Others keep what they had. Saved recipes are never touched by a rest.
- A vision is **new** while its `new_in_rest_id` is the campaign's latest rest. A fragment that becomes a vision counts as new. A vision that drops back to a fragment keeps its old marker.
- Which recipes are shown changes only at a rest. The counts, costs and still to pay are computed live on every read.
- Concurrency: a rest locks the campaign `FOR SHARE` (so membership changes wait), takes an advisory lock per campaign before the cooldown check, and reads libraries `FOR SHARE` (an import holds `FOR UPDATE`).

### Realtime

`crafting_rests` is in the `supabase_realtime` publication (inserts). The app listens for inserts on the campaign and refetches the visions it already holds. `character_items` is not published, so an inventory edit from another device shows on refetch.

### Lifecycle

- **Leaving or removal** hides a player's visions (access follows current membership) and keeps the rows. Rejoining restores them.
- **Retired and deceased characters** keep their rows and read them, and rests skip them.
- **Deleting a character** deletes its visions and saved recipes. **Deleting a campaign** deletes its rests, library links and, through its characters, visions. **Deleting a library** deletes its catalogue, visions and saved recipes, and clears inventory links. **Deleting the DM's account** deletes their libraries.
- **Ownership transfer** leaves enabled libraries enabled. The new owner can turn them off but can't browse or import into them.

## Inbox and notifications

What happened while a player was away. Planned in `docs/in-progress/M05-Inbox.md`; deviations are in its log.

### Tables

- `notification_kinds`: the catalogue. `kind`, `category` (`request`, `campaign`, `party`, `adventures`, `notes`, `crafting`), `groupable`, `survives_departure`, `mutable`. Adding a kind is one insert. Clients can only select.
- `notifications`: one row per recipient. `recipient_id`, `campaign_id` (null for things outside any campaign, such as an invitation or a deleted campaign), `kind`, `subject_type`, `subject_id`, `actor_id`, `payload` (a snapshot of at most 2 KB, always with `actor_name`), `group_count`, `created_at`, `read_at`. Clients can only select their own visible rows. Nothing writes except `private.notify`, and `read_at` changes only through the mark-read RPCs.
- `notification_preferences`: `(profile_id, campaign_id, muted_categories)`. Clients can only select their own rows.
- `campaign_overviews.next_session_reminded_for`: the `next_session_at` already reminded. Clients cannot write it.

### Rules

- **Visibility:** a row is visible to its recipient when `campaign_id` is null, the campaign is current, or its kind survives departure (`member_removed`, `ownership_transferred`, `campaign_deleted`).
- **Writing:** AFTER triggers on the source tables call `private.notify(recipients, campaign, kind, subject_type, subject_id, actor, payload)`. The actor is never a recipient. Failures are logged as warnings and never fail the action. Request kinds (`campaign_invited`, `adventure_invited`, `adventure_proposal_pending`, `adventure_share_requested`) are born read: the request itself is read live by `get_my_needs_you`.
- **Recipients:** `private.campaign_member_ids`, `private.adventure_participant_ids`, and `private.adventure_reader_ids`, which mirrors `private.visible_adventure_ids`; a test compares them for every account and adventure. A private adventure's activity, a private note or NPC, and a private sheet reach nobody else.
- **Grouping:** an unread row with the same recipient, kind, and subject from the last 6 hours is updated (`group_count + 1`) instead of inserted. Shared notes and NPCs group per author, edits per row.
- **Retention:** read rows older than 90 days, and read rows beyond the newest 200, are trimmed on write. Unread rows are never deleted.
- **Muting:** a muted category in a campaign writes nothing for that player. Requests and the three safety kinds cannot be muted.
- **Quiet writes:** objectives, updates, and details written by a handoff, or inside the transaction that created an adventure, are not reported one by one. `attach_adventure_handoff` reports once (`adventure_handoff_attached`).

### Kinds

| Category   | Kinds                                                                                                                                                                                                                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requests   | `campaign_invited`, `adventure_invited`, `adventure_proposal_pending`, `adventure_share_requested`                                                                                                                                                                                                               |
| Campaign   | `campaign_invitation_answered`, `campaign_invitation_cancelled`, `member_joined`, `member_left`, `member_removed`, `ownership_transferred`, `campaign_renamed`, `campaign_deleted`, `overview_announcement`, `overview_updated`, `next_session_scheduled`, `next_session_soon`, `camp_appearance_changed`        |
| Party      | `character_joined_party`, `character_left_party`, `character_status_changed`, `sheet_shared`                                                                                                                                                                                                                     |
| Adventures | `adventure_created_main`, `adventure_invitation_answered`, `adventure_participant_left`, `adventure_shared`, `adventure_archived`, `adventure_status_changed`, `adventure_details_edited`, `adventure_objective_added`, `adventure_objective_completed`, `adventure_update_posted`, `adventure_handoff_attached` |
| Notes      | `note_shared`, `note_edited`, `npc_shared`, `npc_edited`                                                                                                                                                                                                                                                         |
| Crafting   | `long_rest_called`, `visions_revealed` (counts only, to the character's owner), `crafting_library_changed` (no library name)                                                                                                                                                                                     |

### RPCs

| Function                                                                        | Behaviour                                                                                                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get_my_needs_you(p_campaign_id)`                                               | Pending requests, read live from their source tables. Null returns everything, including campaign invitations.                                         |
| `count_my_inbox()`                                                              | One row per campaign (and one with a null campaign) with `needs_you` and `unread`. The badge is their sum.                                             |
| `mark_notifications_read(p_ids)` / `mark_all_notifications_read(p_campaign_id)` | Mark the caller's own visible rows read. Return how many.                                                                                              |
| `set_notification_category_muted(p_campaign_id, p_category, p_muted)`           | A member mutes or unmutes `campaign`, `party`, `adventures`, `notes`, or `crafting`. Errors: `inbox_campaign_unavailable`, `inbox_preference_invalid`. |

### Realtime and reminders

`notifications` is in the `supabase_realtime` publication (inserts and updates); the app listens on one channel filtered to `recipient_id`. `private.send_session_reminders()` tells every member once, about 24 hours before `next_session_at`, and again if it is rescheduled. A pg_cron job (`m05-session-reminders`, every 15 minutes) runs it. The migration schedules the job if `pg_cron` can be created and otherwise logs a warning, so confirm the extension on the hosted project.

Apply schema changes to an existing local stack from `implementation/backend` with `npm run db:migrate`.
