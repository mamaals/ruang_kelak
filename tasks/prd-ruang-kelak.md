# PRD: Ruang Kelak

**Status:** Implementation-ready draft; unresolved product decisions are explicitly listed in Open Questions.  
**Project:** PBKK Final Project  
**Scope:** Full product, delivered incrementally  
**Target repository:** `C:\DATA\Coolyeah\SEM 5\PBKK\FP`  
**Language:** English (implementation handoff)

> This document defines requirements, not implementation. Inspect the existing repository before changing anything. Do not treat proposed technical choices or open questions as confirmed product rules. Implement stories in dependency order and validate each story before moving on.

## 1. Introduction / Overview

Ruang Kelak is a collaborative digital time capsule application that allows people to preserve personal and shared stories today and rediscover them when the appropriate time or conditions arrive.

Ordinary photo albums, notes, and shared folders preserve memories but do not provide a deliberate process for collaboratively preparing, sealing, and reopening a story. Ruang Kelak combines a structured multimedia story editor, access control, real-time collaboration, and a controlled capsule lifecycle.

A capsule is one ordered story composed of text, image, audio, and video blocks. A user can create a capsule alone or invite other people to build the same story together. Personal and collaborative capsules use the same data model; there is no separate capsule type selected at creation.

A capsule starts in `DRAFT`, can be sealed manually by its owner or automatically at a scheduled time, and becomes `UNLOCKED` when its configured opening conditions are satisfied. Once sealed, the story is immutable.

Primary users are individuals, friends, classmates, families, and other small groups who want to preserve meaningful memories for later. The product is not a generic file-sharing service, social network, or unrestricted document editor.

## 2. Goals

- Allow a registered user to create a draft capsule by entering only its name.
- Provide one shared, ordered multimedia story per capsule.
- Allow authorized collaborators to add, edit, remove, and reorder blocks while a capsule is in `DRAFT`.
- Synchronize structural edits and simultaneous text edits between connected authorized editors without requiring a page reload.
- Enforce lifecycle and access rules on the backend, including under concurrent editing and sealing.
- Support manual and automated sealing, time-based opening, and conditional opening using votes or capsule dependencies.
- Provide invitations, recipient access, reliable lifecycle notifications, and meaningful activity history.
- Expose RESTful APIs for ordinary resource management, using WebSocket only where real-time communication is needed.
- Deliver an editable, usable frontend consistent with the approved Figma direction.
- Achieve at least 70% backend code coverage as the working coursework target; verify the official rubric separately before submission.

## 3. User Stories

Stories are intentionally divided into focused units. Each UI story includes browser verification. If the named `dev-browser` skill is unavailable in the execution environment, report that limitation and use an available browser verification workflow instead; do not claim the skill was used.

### Phase 1 — Foundation and Authentication

### US-001: Initialize the application foundation
**Description:** As a developer, I need a reproducible project setup so that frontend, backend, and database development can begin safely.

**Acceptance Criteria:**
- [ ] Existing repository structure and dependencies are inspected before initialization; existing work is preserved.
- [ ] Frontend and NestJS backend start using documented commands.
- [ ] PostgreSQL is reachable and the ORM can apply the initial migration to a clean development database.
- [ ] Environment variables are documented in an example file without real secrets.
- [ ] Global request validation, CORS configuration, and a consistent REST API prefix are configured.
- [ ] Typecheck/lint passes.

### US-002: Register a user
**Description:** As a new user, I want to create an account so that I can keep my own capsules.

**Acceptance Criteria:**
- [ ] Registration accepts name, email, and password; invalid or missing values return a validation error.
- [ ] Email addresses are normalized and protected by a database uniqueness constraint.
- [ ] Passwords are stored as secure password hashes and never returned in API responses.
- [ ] Duplicate email registration returns a controlled error.
- [ ] Registration form displays validation feedback, including password confirmation on the frontend.
- [ ] Registration has a tested successful flow and failure cases.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-003: Sign in and maintain an authenticated session
**Description:** As a registered user, I want to sign in and remain authenticated so that I can access my workspace securely.

**Acceptance Criteria:**
- [ ] Valid credentials produce a short-lived JWT access token and a refresh mechanism.
- [ ] Invalid credentials return an authentication error without exposing sensitive details.
- [ ] Refresh tokens are revocable and stored as hashes if persisted server-side.
- [ ] An expired access token can be renewed using a valid refresh session.
- [ ] Logging out invalidates the relevant refresh session and clears client authentication state.
- [ ] Protected endpoints reject unauthenticated requests with HTTP 401.
- [ ] Login success routes the user to the workspace; login failures show a user-readable message.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-004: Present the public landing page
**Description:** As a visitor, I want to understand what Ruang Kelak does so that I can decide to create an account or sign in.

**Acceptance Criteria:**
- [ ] Landing page shows the Ruang Kelak wordmark, introductory headline, supporting copy, and entry actions.
- [ ] Both personal and shared creation messaging lead to authentication when the visitor is not signed in; neither requires a different database model.
- [ ] Login and registration links navigate to their respective pages.
- [ ] Landing, login, and registration use the same visual direction with distinct photographic scenes.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### Phase 2 — Capsule Workspace and CRUD

### US-005: Create a capsule using only a name
**Description:** As an authenticated user, I want to create a capsule by entering its name so that I can start writing without configuring it first.

**Acceptance Criteria:**
- [ ] Create capsule opens a dialog with exactly one required product input: capsule name.
- [ ] Empty or whitespace-only names are rejected by the frontend and backend.
- [ ] A successful request creates a capsule in `DRAFT` with the requesting user as owner.
- [ ] Seal schedule, opening configuration, and invitations are optional at creation and initially unset.
- [ ] No personal/collaborative type selection is required.
- [ ] The new capsule appears in the workspace and the user is routed to its page.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-006: View accessible capsules
**Description:** As a user, I want a workspace containing my accessible capsules so that I can find and reopen them easily.

**Acceptance Criteria:**
- [ ] Workspace displays a sidebar and a central list of capsules rather than a decorative card dashboard.
- [ ] All capsules, My capsules, and Shared with me views are available.
- [ ] List entries show name, user's role, lifecycle status, opening date or unset/conditional label, and last updated time.
- [ ] Owned capsules and explicitly shared capsules are returned only to authorized users.
- [ ] A user with no accessible capsules sees an empty state and a create action.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-007: Search, filter, sort, and paginate capsules
**Description:** As a user with multiple capsules, I want to find a specific story quickly so that my workspace remains manageable.

**Acceptance Criteria:**
- [ ] REST list endpoint supports a title search, lifecycle status filter, ownership/shared filter, sort, and pagination.
- [ ] Filtering occurs only over capsules the requesting user may discover.
- [ ] Server validates pagination and sorting parameters, and returns pagination metadata.
- [ ] Frontend search, status filter, and sorting update the list; no matches show an empty state.
- [ ] Pagination works with the active search and filters.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-008: Open and rename an owned draft capsule
**Description:** As an owner, I want to open and rename my draft capsule so that I can organize the story as it develops.

**Acceptance Criteria:**
- [ ] Clicking an accessible capsule opens its dedicated page.
- [ ] Draft capsule page displays title, lifecycle status, story area, sharing controls, and timing settings available to the current role.
- [ ] Owner can rename a draft using a validated non-empty title.
- [ ] Unauthorized users cannot read or rename the capsule through direct API requests.
- [ ] Rename behavior after sealing is disallowed by the initial conservative policy, pending any later metadata exception.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-009: Delete an owned draft capsule
**Description:** As an owner, I want to remove a draft I no longer need so that I can keep my workspace organized.

**Acceptance Criteria:**
- [ ] Owner can request deletion of a `DRAFT` capsule from its management UI.
- [ ] A confirmation dialog clearly identifies the capsule before deletion.
- [ ] Non-owners and unauthorized users cannot delete it.
- [ ] Sealed or unlocked capsule deletion is not exposed in this release pending retention decisions.
- [ ] Deletion makes the capsule inaccessible and schedules cleanup of unreferenced media according to the chosen retention policy.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### Phase 3 — Story Editor and Multimedia

### US-010: Display the shared story as ordered blocks
**Description:** As an authorized editor, I want to see the contents of a capsule as one ordered story so that the memories can be arranged together.

**Acceptance Criteria:**
- [ ] A capsule contains zero or more blocks ordered by a persistent position or rank.
- [ ] Text, image, audio, and video block renderers are distinct and supported.
- [ ] A new empty draft shows a clear add-block entry point.
- [ ] Reloading the page restores saved block identities, contents, and order.
- [ ] Block data is scoped to its parent capsule; unauthorized requests are rejected.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-011: Add and edit text blocks
**Description:** As a draft editor, I want to write text memories so that I can tell a story in my own words.

**Acceptance Criteria:**
- [ ] An authorized owner or collaborator can insert a text block with a unique stable ID.
- [ ] Text can be entered, edited, and saved; reload restores acknowledged saved content.
- [ ] Text blocks cannot reference a media asset as their main payload.
- [ ] Creator attribution is preserved when another collaborator edits a block.
- [ ] Sealed/unlocked capsules reject text creation and editing at the backend.
- [ ] Initial single-user persistence works before adding real-time text collaboration.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-012: Upload and add image blocks
**Description:** As a draft editor, I want to add a photo to the story so that I can preserve a visual memory.

**Acceptance Criteria:**
- [ ] Image upload validates supported media types and configured size limits on the server.
- [ ] Each image block references exactly one image asset, with an optional caption.
- [ ] A block becomes part of the story only after upload validation and authorized database attachment succeed.
- [ ] Image preview and upload progress/failure feedback are shown.
- [ ] Unauthorized users cannot access private image files by guessing an ID or URL.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-013: Upload and play audio blocks
**Description:** As a draft editor, I want to add a voice recording so that the story preserves how people sounded.

**Acceptance Criteria:**
- [ ] Audio upload validates file type and configured size limits.
- [ ] Each audio block references exactly one audio asset and may have an optional caption.
- [ ] An authorized reader can play and pause the audio within its block when lifecycle permissions allow.
- [ ] Failed uploads do not create invalid blocks.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-014: Upload and play video blocks
**Description:** As a draft editor, I want to add a video so that the story can preserve moving memories.

**Acceptance Criteria:**
- [ ] Video upload validates supported formats and configured size limits.
- [ ] Each video block references exactly one video asset and may have an optional caption.
- [ ] An authorized reader can play and pause the video when lifecycle permissions allow.
- [ ] Upload errors are shown without corrupting the existing story.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-015: Reorder blocks
**Description:** As a draft editor, I want to rearrange blocks so that the shared story has a meaningful sequence.

**Acceptance Criteria:**
- [ ] An authorized editor can move a block to another position using an accessible interaction (drag-and-drop with a keyboard or equivalent alternative).
- [ ] Reorder requests identify the target block and intended destination, not merely an unvalidated stale array of positions.
- [ ] Backend validates capsule membership, existence of the block and destination, and draft status.
- [ ] The change is persisted transactionally and returned as the authoritative order.
- [ ] Concurrent valid reorder operations are serialized using the capsule's concurrency control; for competing moves of the same block, the last successfully processed move wins.
- [ ] Every existing block remains present exactly once after reordering; media captions move with their blocks.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-016: Remove or edit another collaborator's block
**Description:** As an authorized draft collaborator, I want to edit or remove any block in the shared story so that we can curate it together.

**Acceptance Criteria:**
- [ ] Authorized draft editors can edit another editor's block and delete it, regardless of creator attribution.
- [ ] UI confirms destructive block deletion before committing it.
- [ ] Backend rejects later updates to a deleted block; it must not be recreated by a delayed collaboration message.
- [ ] Unreferenced media is eligible for cleanup; removing a block must not remove media still referenced by valid content.
- [ ] Non-editors and editors of non-draft capsules cannot delete or modify blocks.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### Phase 4 — Sharing and Authorization

### US-017: Invite a collaborator from inside a capsule
**Description:** As a capsule owner, I want to invite another person to the existing capsule so that we can write a shared story.

**Acceptance Criteria:**
- [ ] Sharing controls are located inside the capsule page, not in the create-capsule dialog.
- [ ] Owner can issue a collaborator invitation tied to the intended capsule and recipient identity.
- [ ] Invitation has a trackable state (at minimum pending, accepted, or declined; expiry/revocation may also be modeled).
- [ ] Invitation tokens, if used, are unguessable and stored securely; acceptance is bound to the intended user.
- [ ] Creating an invitation queues an email notification and exposes its pending state.
- [ ] Non-owners cannot create invitations under the initial owner-managed policy.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-018: Accept or decline a collaborator invitation
**Description:** As an invited person, I want to accept or decline an invitation so that I control which capsules I join.

**Acceptance Criteria:**
- [ ] Invitations addressed to the signed-in user appear in the Invitations view.
- [ ] Accepting a valid draft collaborator invitation creates or activates membership exactly once.
- [ ] Declining does not grant capsule editing rights.
- [ ] A second acceptance attempt does not create duplicate membership records.
- [ ] The invited user cannot accept an invitation intended for another identity.
- [ ] A pending draft-edit invitation cannot grant editing access after sealing.
- [ ] Accepted capsule appears under Shared with me.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-019: Manage active membership
**Description:** As an owner or collaborator, I want to manage participation so that only current authorized members can edit the shared story.

**Acceptance Criteria:**
- [ ] Owner can view active collaborators and remove a collaborator while the capsule is a draft.
- [ ] A collaborator can leave a capsule.
- [ ] A departing collaborator loses editing rights, including on an already-open WebSocket connection.
- [ ] Existing blocks contributed by a departing collaborator remain in the story.
- [ ] The owner cannot accidentally leave the capsule without an approved ownership-transfer or deletion workflow; ownership transfer is not in scope.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-020: Designate capsule recipients
**Description:** As an owner, I want to designate people who may receive the story when it opens so that it can be addressed to myself or others.

**Acceptance Criteria:**
- [ ] Owner can manage intended recipients from the capsule page during draft configuration.
- [ ] Recipient access is distinct from collaborator editing access.
- [ ] Being designated a recipient does not grant the right to add, edit, delete, or reorder blocks.
- [ ] Recipient-only access to story content is denied before opening under the proposed privacy default.
- [ ] Access after opening follows the confirmed recipient/editor visibility policy in Open Question 1.
- [ ] Repeated recipient designation does not create duplicate access grants.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### Phase 5 — Real-time Collaboration

### US-021: Broadcast structural changes to connected editors
**Description:** As a collaborator, I want to see another person's additions, removals, and reordering without reloading so that we work on the same current story.

**Acceptance Criteria:**
- [ ] Authenticated users can join only WebSocket rooms for capsules they are authorized to access.
- [ ] A successful REST mutation broadcasts the committed block creation, deletion, edit, or ordering change to authorized connected clients.
- [ ] Rejected or rolled-back operations do not broadcast success events.
- [ ] Clients that reconnect reload or reconcile the authoritative persisted state.
- [ ] Two separate browser sessions demonstrate synchronized structural changes.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-022: Support simultaneous text editing
**Description:** As a collaborator, I want to type in the same text block as another person so that our changes are merged instead of overwriting each other.

**Acceptance Criteria:**
- [ ] Use a CRDT-based text synchronization mechanism (Yjs is the proposed library) for collaborative text blocks.
- [ ] Two authorized browsers can edit different parts of the same text block concurrently and converge to the same result.
- [ ] Text is updated locally and synchronized through authenticated WebSocket messages.
- [ ] Server checks active membership, capsule status, and block existence for every accepted update.
- [ ] Acknowledged text updates persist across a backend restart.
- [ ] Updates targeting a deleted block or non-draft capsule are rejected, including delayed updates after reconnection.
- [ ] Client handles rejected changes by restoring or reconciling the authoritative state and displaying a clear explanation.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-023: Show basic collaboration presence
**Description:** As an editor, I want to know whether other people are currently in the story so that the collaboration feels shared.

**Acceptance Criteria:**
- [ ] Capsule editor shows connected authorized collaborators or their presence indicators.
- [ ] Presence is ephemeral and updated when a user joins, leaves, or disconnects.
- [ ] A user who loses membership is removed from the room and cannot continue editing.
- [ ] No private content or presence information is broadcast to unauthorized clients.
- [ ] Advanced cursor tracking is optional, not a release blocker.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### Phase 6 — Sealing and Opening Lifecycle

### US-024: Configure sealing and opening inside the capsule
**Description:** As an owner, I want to configure when a capsule is sealed and opened so that I can decide the timing after creating the story.

**Acceptance Criteria:**
- [ ] Draft capsule page provides a settings area for optional scheduled sealing and opening configuration.
- [ ] Owner can set, change, or clear the scheduled sealing time while the capsule is a draft.
- [ ] Owner can configure a time-based opening condition or an approved compound policy.
- [ ] Backend validates timestamps and rejects impossible or contradictory time configurations; dates are stored timezone-aware and displayed in the user's timezone.
- [ ] Settings do not appear as required fields in the initial create dialog.
- [ ] Non-owners cannot modify lifecycle configuration.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-025: Seal a capsule manually
**Description:** As an owner, I want to seal a capsule without requiring collaborator approval so that I can preserve its final story.

**Acceptance Criteria:**
- [ ] Owner can initiate sealing of a draft after seeing a confirmation that editing will stop permanently.
- [ ] Backend validates the configured sealing prerequisites (Open Question 3).
- [ ] All previously accepted and acknowledged edits are durably included in the sealed story.
- [ ] Sealing and edits use a shared concurrency-control boundary, so no new content edit can commit after the capsule's `SEALED` transition.
- [ ] Successful sealing records the actual sealing timestamp and changes status exactly once.
- [ ] Clients receive a lifecycle event and the editor becomes disabled; backend rejects edits independently of UI state.
- [ ] An in-progress upload does not postpone sealing; any later attachment request is rejected and unreferenced uploaded data is cleaned up.
- [ ] Repeated sealing requests are safely handled without duplicate side effects.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-026: Seal a capsule automatically
**Description:** As an owner, I want the capsule to seal at a scheduled time so that the story can be preserved without my manual intervention.

**Acceptance Criteria:**
- [ ] A durable database-backed schedule identifies drafts whose configured seal time is due.
- [ ] Scheduler invokes the same authorized-domain sealing operation as manual sealing, with a system actor rather than an owner request.
- [ ] Due schedules are recovered after application downtime; completed capsules are not sealed twice.
- [ ] Concurrent scheduled and manual sealing cannot produce two transitions or duplicate notifications.
- [ ] A capsule with invalid/missing required configuration remains in a controlled state rather than being silently sealed; failure is recorded and surfaced to its owner.
- [ ] Typecheck/lint passes.

### US-027: Open a capsule when its time condition is satisfied
**Description:** As an authorized recipient, I want a sealed capsule to open when its configured time arrives so that I can rediscover the story.

**Acceptance Criteria:**
- [ ] Before the opening condition is met, story content and media are not disclosed through API responses or media URLs to users who lack lifecycle read permission.
- [ ] Only `SEALED` capsules can transition to `UNLOCKED`.
- [ ] When the configured time condition is satisfied, the backend records the actual opening timestamp and transitions exactly once.
- [ ] An opening missed during downtime is processed after restart.
- [ ] Opening never restores editing rights.
- [ ] Typecheck/lint passes.

### US-028: Evaluate voting-based opening conditions
**Description:** As an owner, I want to add an approval condition so that opening a shared story can depend on a group decision.

**Acceptance Criteria:**
- [ ] Owner can configure a voting condition with a defined threshold and eligible electorate before sealing.
- [ ] Voting eligibility and timing are resolved according to Open Question 2 before implementation.
- [ ] An eligible voter can submit an approval at most once per condition; repeated requests are idempotent.
- [ ] Ineligible users cannot vote through direct API or WebSocket requests.
- [ ] The backend evaluates the persisted votes against the threshold and re-evaluates the capsule's complete opening policy.
- [ ] Concurrent votes cannot cause duplicate opening transitions.
- [ ] UI displays condition progress and voting action only to the appropriate users.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-029: Evaluate capsule dependencies and compound opening policies
**Description:** As an owner, I want to make a capsule open only when specified conditions are satisfied so that connected memories can be revealed deliberately.

**Acceptance Criteria:**
- [ ] Opening policies support time, approval threshold, and dependency conditions, combined with explicit AND/OR groups; nesting is supported as the proposed scope.
- [ ] A dependency is satisfied when its referenced capsule reaches `UNLOCKED`.
- [ ] Dependency configuration rejects self-references, cycles, and references the user is not authorized to select.
- [ ] Policy evaluation produces deterministic results from persisted facts; the client cannot force opening by submitting a computed boolean.
- [ ] Policy is validated before sealing and cannot be edited after sealing under the initial immutable policy.
- [ ] The evaluator rechecks dependent sealed capsules when relevant events occur and through a reconciliation job after downtime.
- [ ] UI shows the policy and condition progress without exposing unauthorized dependent-capsule contents.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### Phase 7 — Notifications and Opening Experience

### US-030: Deliver reliable lifecycle email notifications
**Description:** As a capsule participant or recipient, I want to receive relevant notifications so that I do not miss invitations, sealing events, or opening moments.

**Acceptance Criteria:**
- [ ] Invitation, successful sealing, and successful opening generate persisted notification jobs for their eligible audiences.
- [ ] The business transition and its notification job are durably coordinated (for example, a transactional outbox).
- [ ] Failed email delivery is retried with configurable backoff and recorded attempt counts.
- [ ] Each logical notification has an idempotency key; retries do not create duplicate job records.
- [ ] Email provider failures do not roll back an already committed capsule transition.
- [ ] Test mail transport can verify notification content and retries without sending real emails.
- [ ] Typecheck/lint passes.

### US-031: Experience a read-only opening ritual
**Description:** As an authorized reader of an unlocked capsule, I want a meaningful reveal of the story so that opening it feels like a special moment.

**Acceptance Criteria:**
- [ ] Authorized readers can open the unlocked capsule and read its full ordered story.
- [ ] First entry offers a restrained reveal animation or opening ritual with a skip/reduced-motion alternative.
- [ ] The ritual is purely presentational and does not control server-side unlocking or permission checks.
- [ ] Text, photos, playable audio, and playable video remain available in read-only mode.
- [ ] The same story can be revisited without requiring another unlock operation.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### US-032: View meaningful capsule activity history
**Description:** As an authorized capsule participant, I want to view important changes so that I understand what happened to the shared story.

**Acceptance Criteria:**
- [ ] Log meaningful actions such as capsule creation, block add/remove/reorder, membership change, schedule/policy change, seal, vote, and unlock.
- [ ] Entries record capsule, actor or system actor, action, timestamp, and minimal relevant metadata.
- [ ] History is paginated and visible only to authorized roles under the lifecycle visibility policy.
- [ ] No raw JWTs, invitation secrets, full private text content, or per-keystroke updates are recorded in the activity feed.
- [ ] History is read-only; restore/undo is not offered.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

### Phase 8 — Integration and Final Verification

### US-033: Verify API security, persistence, and concurrency
**Description:** As a developer, I want automated integration and end-to-end tests so that the product can be demonstrated reliably and defended during assessment.

**Acceptance Criteria:**
- [ ] Unit tests cover lifecycle transitions, authorization, policy evaluation, and reorder logic.
- [ ] REST E2E tests cover authentication, ownership, membership, capsule CRUD, search/filter/pagination, media authorization, and invalid requests.
- [ ] Collaboration tests cover concurrent typing, reconnect, deleted-block rejection, and membership revocation.
- [ ] Concurrent edit/seal tests demonstrate that acknowledged edits persist and later edits cannot commit; upload/seal and manual/scheduled sealing races are tested.
- [ ] Scheduler tests cover downtime recovery, idempotency, and notification retries.
- [ ] Backend coverage report is generated with at least 70% coverage as the working target; the official metric/rubric is verified separately.
- [ ] Typecheck/lint and the documented automated test commands pass.

### US-034: Verify the complete user journey and documentation
**Description:** As a project evaluator, I want a reproducible demonstration so that I can understand and verify the application from login to opening a capsule.

**Acceptance Criteria:**
- [ ] README documents prerequisites, environment setup, migrations, start commands, test commands, mail/file configuration, and demo data setup.
- [ ] API documentation describes routes, authentication, request bodies, responses, and expected errors.
- [ ] Data model and lifecycle/concurrency documentation reflect implemented behavior rather than outdated assumptions.
- [ ] Demonstration covers a single-user capsule and a shared capsule using separate accounts.
- [ ] UI has loading, empty, error, and permission-denied states for primary journeys.
- [ ] Desktop layouts are checked; narrow screens remain usable without a dedicated mobile application.
- [ ] Typecheck/lint passes.
- [ ] Verify in browser using dev-browser skill.

## 4. Functional Requirements

### Authentication and access

- **FR-1:** The system must support account registration, login, access token refresh, and logout.
- **FR-2:** Every protected HTTP request and WebSocket operation must authenticate its actor and verify resource-specific authorization on the server.
- **FR-3:** Password hashes, session secrets, and private media storage keys must not be exposed unnecessarily in responses or logs.
- **FR-4:** A capsule must have exactly one owner and may have zero or more collaborators and recipients. Recipient designation alone must not grant edit permission.
- **FR-5:** The same user may be both a contributor and a designated recipient; role permissions must be calculated consistently rather than inferred from labels alone.

### Capsule management

- **FR-6:** Creation must require only a valid title; a new capsule must start in `DRAFT` and assign ownership to its creator.
- **FR-7:** Personal and shared capsules must use the same capsule model. Shared participation is determined by active collaborator membership, not a separate type column or workflow.
- **FR-8:** Owners must be able to open, rename, and delete their draft capsules; deletion must be confirmed. Deletion of non-draft capsules is out of scope pending a retention policy.
- **FR-9:** The system must list only capsules discoverable by the current user and support search, filtering, sorting, and pagination.
- **FR-10:** Capsule settings and sharing controls must be contained within the dedicated capsule page, not its initial creation dialog.

### Story blocks and media

- **FR-11:** Each capsule must contain one ordered shared story consisting of zero or more blocks.
- **FR-12:** Supported block types must be `TEXT`, `IMAGE`, `AUDIO`, and `VIDEO`.
- **FR-13:** A text block must hold text without a main media asset; a media block must reference exactly one asset of the matching media type and may contain a caption.
- **FR-14:** Active draft editors must be able to create, edit, delete, and reorder any block in the shared story, including blocks created by other editors.
- **FR-15:** Every block must have a stable identifier, capsule reference, creator attribution, and persisted ordering information.
- **FR-16:** File uploads must be validated and attached only after successful upload and authorization checks; file delivery must enforce current capsule lifecycle and membership permissions.
- **FR-17:** Failed or abandoned attachments must not leave permanently accessible orphan files; temporary/unreferenced assets must be cleaned up safely.
- **FR-18:** Text and captions must be rendered safely; untrusted markup must not execute arbitrary scripts.

### Invitations and participation

- **FR-19:** The owner must be able to send invitations and manage collaborators inside a draft capsule.
- **FR-20:** Invitations must be bound to the intended capsule and invited identity and must support an idempotent acceptance flow.
- **FR-21:** A collaborator must be able to leave; owner-managed removal must revoke future access according to current permissions.
- **FR-22:** Existing contributions must remain in the story when their creator leaves or is removed.
- **FR-23:** The owner must be able to designate recipients separately from editing rights. Detailed lifecycle visibility follows the resolved Open Question 1.

### Real-time collaboration

- **FR-24:** Structural changes must be persisted by the backend and broadcast to authorized connected clients only after a successful commit.
- **FR-25:** Simultaneous text edits must merge and converge without replacing another user's entire text by last-arriving string.
- **FR-26:** The backend must reject edits to missing blocks, inaccessible capsules, or capsules no longer in `DRAFT`, regardless of whether the client uses REST or WebSocket.
- **FR-27:** Concurrent structural operations must maintain a valid unique story order. Competing moves of the same block use the last successful server-serialized move.
- **FR-28:** Reconnecting clients must reconcile saved state and must not bypass lifecycle permissions by replaying offline updates.

### Lifecycle and conditional opening

- **FR-29:** Valid lifecycle transitions are `DRAFT -> SEALED -> UNLOCKED`. Reverse transitions and post-seal story editing are not allowed.
- **FR-30:** Only the owner may request manual sealing. No collaborator vote or consent is required to seal.
- **FR-31:** Automated sealing must be supported using an optional persisted schedule; manual and scheduled sealing must use the same domain operation.
- **FR-32:** All acknowledged edits before sealing must be preserved. Sealing must serialize against edits, block deletion, reorder, media attachment, and other competing state transitions.
- **FR-33:** An unfinished upload must not block sealing. An attachment that is not accepted before the seal must be rejected and cleaned up.
- **FR-34:** The actual seal/open times must be stored separately from configured schedule values.
- **FR-35:** The system must allow time-based opening and support approval-threshold and capsule-dependency conditions, with explicit AND/OR composition.
- **FR-36:** Opening conditions must be validated and evaluated by the backend; self-dependencies and cycles must be rejected.
- **FR-37:** Opening must occur only from `SEALED` when the configured policy is satisfied; transition and side effects must be idempotent.
- **FR-38:** A missed due operation must be recoverable after restart. Policy dependencies must be re-evaluated when the referenced lifecycle changes.
- **FR-39:** The frontend must reflect server lifecycle changes, but hiding controls is not a substitute for backend enforcement.

### Notifications and audit

- **FR-40:** Invitation, seal, and opening events must produce relevant email notifications with persisted delivery status and retry handling.
- **FR-41:** Notification failures must not corrupt or reverse the capsule's committed lifecycle state.
- **FR-42:** The system must maintain a lightweight, authorized activity feed of meaningful actions without storing every keystroke or full version history.
- **FR-43:** Unlocked stories must be read-only and playable/viewable by eligible readers through a deliberate opening experience.

## 5. Non-Goals (Out of Scope)

- No separate personal-capsule and collaborative-capsule models.
- No photo galleries or multiple files within a single media block.
- No full rich-text document suite, spreadsheet, drawing canvas, or arbitrary file manager; use a focused multimedia story editor.
- No AI-generated stories, recommendations, or automatic memory creation.
- No public social feed, public capsule marketplace, or anonymous public sharing.
- No owner-transfer workflow, account-deletion workflow, or deletion of sealed/unlocked stories until retention decisions are specified.
- No unsealing or editing after sealing; no full revision history, rollback, or cross-user undo system.
- No custom soundtrack or music library in this release.
- No native mobile application; responsive web usability is sufficient.
- No payment, subscription, analytics platform, or production-scale distributed architecture.
- No claim of end-to-end encryption, zero-knowledge storage, or tamper-proof cryptographic sealing. The initial privacy model relies on server-side authorization, controlled file access, and immutable application lifecycle rules.

## 6. Design Considerations

### Figma references

Use the existing Ruang Kelak Figma file as the source of visual direction. Inspect the current frames before implementing; the design may have been edited since this PRD was written.

- Landing (refined): https://www.figma.com/design/5bHnyFMlfPS0xTltJhE8ij/Apapun-itu?node-id=146-72
- Landing (earlier refined reference): https://www.figma.com/design/5bHnyFMlfPS0xTltJhE8ij/Apapun-itu?node-id=86-40
- Login: https://www.figma.com/design/5bHnyFMlfPS0xTltJhE8ij/Apapun-itu?node-id=85-16
- Registration: https://www.figma.com/design/5bHnyFMlfPS0xTltJhE8ij/Apapun-itu?node-id=85-18
- Workspace: https://www.figma.com/design/5bHnyFMlfPS0xTltJhE8ij/Apapun-itu?node-id=157-17
- Create capsule dialog: https://www.figma.com/design/5bHnyFMlfPS0xTltJhE8ij/Apapun-itu?node-id=157-143

### Visual identity

- Product name: **Ruang Kelak**. Existing wordmark: `ruang kelak.`
- Proposed Indonesian tagline: “Untuk segala hal yang belum waktunya disampaikan.”
- Mood: warm, nostalgic, sentimental, artistic; an album combined with a precious vault.
- Typography: Cormorant Garamond for brand/letter accents, Lora for headings and storytelling, DM Sans for functional UI.
- Modular scale: base 16 px, ratio 1.25 (12.8, 16, 20, 25, 31.25, 39.06, 48.83, 61.04, 76.29, 95.37 px as appropriate). Do not use the largest heading sizes in compact workspace controls.
- Palette references: parchment `#F7F0E6`, warm cream `#FFFAF3`, muted tan `#C7B4A0`, ink `#352718`, muted brown `#745640`, and dark CTA `#351D12`. Inspect the Figma file for exact current styles.
- Public screens may use Polaroid-style photography, letters, and audio motifs. Dashboard/editor should be visually restrained and efficient.
- Use distinct but coherent warm analog photographs: landing = shared candid memory; login = reflecting on an old photo/letter; registration = beginning to assemble memories. Use available authorized assets; do not reuse the same photo across all three pages.
- Reuse existing Figma components, nested Auto Layout relationships, spacing, and typography. Do not flatten screens into images.
- If Taste Skill is available in the implementing agent's environment, it may be used for visual refinement. It must not override the established product identity or requirements. Do not silently install third-party plugins or claim access to a skill that is unavailable.

### User flow and screen structure

1. Public landing -> login/register -> authenticated workspace.
2. Workspace: left sidebar (All capsules, My capsules, Shared with me, Invitations; account controls) and central capsule list with search/filter/sort/pagination and Create capsule.
3. Create capsule dialog: name only -> create -> enter new draft capsule.
4. Capsule page: persistent title/status, one ordered story editor, add-block controls, and owner-specific settings/invitation actions.
5. Capsule settings: scheduled sealing and opening policy configuration; sharing and recipient management remain inside the capsule page.
6. Sealed view: editor disabled, display lifecycle status and condition progress without leaking locked story content.
7. Unlocked view: read-only story with a restrained opening ritual.

The capsule editor, sealed screen, and opening screen have not yet received finalized Figma mockups. Their layout is provisional; implement the minimum coherent interface and preserve the above interaction rules. Desktop dashboard design is already established, while narrow-screen adaptation still requires verification.

## 7. Technical Considerations

### 7.1 Proposed stack and repository organization

These are working implementation choices, not immutable product requirements. Preserve an existing compatible project rather than reinitializing it blindly.

| Layer | Proposed choice |
|---|---|
| Frontend | Next.js + TypeScript + Tailwind CSS |
| Backend | NestJS + TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Authentication | JWT access token + revocable refresh sessions |
| File storage | Private local storage for initial development; storage adapter may support S3-compatible storage later |
| Realtime | NestJS WebSocket Gateway (Socket.IO or compatible transport) |
| Collaborative text | Yjs, using a per-text-block collaborative document |
| Scheduling | NestJS Schedule or equivalent durable database-backed job reconciliation |
| Email | Mail transport abstraction with a local/test transport and configured SMTP/provider |
| Tests | Jest + Supertest, plus multi-client collaboration and browser tests |
| Package management | pnpm |

Suggested layout: `backend/`, `frontend/`, `docs/`, `tasks/`, `docker-compose.yml`, root `.gitignore`, and root `README.md`. Use a simple modular monolith for the backend. Avoid adding a separate distributed service or queue infrastructure unless justified by an implemented requirement.

### 7.2 Conceptual data model (proposed, not a finalized migration)

Use relational integrity for capsule identity, membership, permissions, lifecycle, and block ordering. Keep collaborative state persistence consistent with the structured story.

| Entity | Key data and relationships |
|---|---|
| `users` | ID, unique email, name, password hash, timestamps |
| `refresh_tokens` | User FK, token hash, expiration, revocation/session data |
| `capsules` | ID, owner FK, title, status, optional scheduled seal time, actual sealed/opened timestamps, created/updated times; canonical opening policy reference |
| `capsule_members` | Capsule FK, user FK, membership status, joined/left timestamps; unique capsule/user pair |
| `capsule_recipients` | Capsule FK, recipient identity/user FK, grant state; unique effective recipient grant |
| `invitations` | Capsule FK, intended identity, inviter FK, role/purpose, state, token hash if applicable, timestamps |
| `memory_blocks` | ID, capsule FK, creator FK, type, text/caption payload, optional media reference, order/rank, timestamps |
| `media_assets` | ID, storage key, MIME type, size, uploader, attachment/cleanup state; private storage location |
| `document_states` | Text block FK (unique), durable Yjs binary state, revision or persistence metadata |
| `unlock_policies` | Capsule FK (unique), canonical root expression/condition tree |
| `unlock_conditions` | Policy FK, optional parent/group reference, type, typed parameters, referenced capsule or time/threshold |
| `approvals` | Condition FK, eligible user FK, approval state/timestamp; unique condition/user pair |
| `activity_logs` | Capsule FK, actor/system, action, safe metadata, timestamp |
| `notifications` | Recipient, event/capsule reference, idempotency key, delivery state, attempts, next retry, timestamps |

Exact field names, foreign key deletion behavior, indexes, and normalization are implementation design tasks. Ensure one source of truth for ownership (avoid a conflicting owner record in memberships), and avoid storing contradictory opening times both in capsule metadata and policy conditions. If a simple `unlock_at` display value is exposed, derive it from the canonical opening configuration or explicitly maintain it as a validated projection.

A media block references one media asset, not an array. The FK/cardinality and type checks must be enforced consistently. For text blocks, the durable Yjs state is authoritative for collaborative text once enabled; any plain-text projection is read-only derived data and must not be independently overwritten. Database remains authoritative for block existence, permissions, order, and lifecycle. The final exact PDM remains to be reviewed before generating migrations beyond the foundation.

### 7.3 API and domain boundaries

Indicative REST resources (route naming can be adjusted consistently):

| Method | Route | Purpose |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Authentication |
| GET | `/users/me` | Current profile |
| GET, POST | `/capsules` | Search/list and create |
| GET, PATCH, DELETE | `/capsules/:capsuleId` | Details, rename draft, delete draft |
| GET, POST | `/capsules/:capsuleId/blocks` | Read ordered story (authorized) and add block |
| PATCH, DELETE | `/capsules/:capsuleId/blocks/:blockId` | Edit/delete allowed block content |
| POST | `/capsules/:capsuleId/blocks/reorder` | Move block to validated destination |
| POST | `/capsules/:capsuleId/media` | Upload/prepare private media attachment |
| GET | `/media/:assetId` | Authorized media access |
| GET, POST | `/capsules/:capsuleId/invitations` | View/create invitations |
| GET | `/invitations` | Current user's incoming invitations |
| POST | `/invitations/:invitationId/accept`, `/decline` | Invitation response (decline uses the same invitation path prefix) |
| GET, DELETE | `/capsules/:capsuleId/members[/:memberId]` | List/manage membership |
| GET, POST, DELETE | `/capsules/:capsuleId/recipients[/:recipientId]` | Manage recipient grants |
| PATCH | `/capsules/:capsuleId/settings` | Schedule and opening configuration |
| POST | `/capsules/:capsuleId/seal` | Manual seal command |
| POST | `/capsules/:capsuleId/conditions/:conditionId/approvals` | Approval submission |
| GET | `/capsules/:capsuleId/activity` | Authorized activity feed |

Use appropriate HTTP status codes, DTO validation, and consistent errors. Return 401 for unauthenticated requests; use a consistent 403/404 policy for forbidden private resources; use a conflict response (e.g. 409) for invalid lifecycle mutations. A direct URL to a private asset must never bypass the backend's authorization decision.

WebSocket messages are for authenticated room membership, text synchronization, presence, and committed structural/lifecycle events. REST controllers, WebSocket gateway, and scheduler must call shared domain services instead of reimplementing the same business rules separately. Once Yjs is enabled, do not expose an independent REST text-replacement endpoint that can overwrite CRDT-managed content; use the same persistence boundary for any supported text operation.

### 7.4 Concurrency and atomic sealing

A database transaction groups multiple operations so they commit or roll back together. A row-level lock serializes operations that compete over the same capsule. Both are needed to enforce lifecycle rules under concurrency; a status check outside the protected transaction is not enough.

Use a shared capsule mutation boundary for every content or lifecycle operation. A PostgreSQL capsule-row lock (e.g. `SELECT ... FOR UPDATE` inside a transaction) is a proposed mechanism. If Yjs state is maintained in memory, synchronize its update processing and durable persistence with this same boundary; database locking alone does not lock an in-memory Yjs document.

Required observable semantics:

- An edit that has been accepted and acknowledged by the server before sealing is durably preserved.
- An operation that obtains the mutation boundary after sealing sees the new status and is rejected if it would change story content.
- The server must not acknowledge an edit as saved before it is durably persisted.
- A failed transaction must not leave an in-memory document in a state that is later broadcast or persisted as an accepted edit.
- Structural events and lifecycle success events are emitted only after successful persistence.
- Reordering moves are validated against the current order while holding the mutation boundary. Use a simple integer sequence or rank scheme initially; optimize only when justified. Do not accept a stale full-list overwrite that drops new blocks.
- In-progress media upload can finish transferring bytes, but database attachment after sealing is forbidden. Cleanup runs separately because file storage is not covered by the database transaction.

Test these semantics with independent clients and intentionally concurrent requests. Use a single backend instance for the initial deployment unless a multi-instance coordination strategy is explicitly implemented.

### 7.5 Scheduler and policy evaluation

The database is the durable source for due schedules and opening conditions. A periodic reconciliation job must query overdue work after startup and retry safely. An optional in-memory timer may improve responsiveness but cannot be the only scheduling mechanism.

Example policy (illustrative, not a mandatory default):

```text
AND
  TIME: on or after 2030-06-22T00:00:00+07:00
  OR
    APPROVAL: 3 eligible approvals
    DEPENDENCY: Capsule X is UNLOCKED
```

The server evaluates the expression using current persisted facts. A time-only policy is the simplest useful case. Votes and dependencies extend this behavior; implement them after basic sealing/opening passes. Store actual state transitions and notification/outbox records idempotently. Do not change an already sealed policy to circumvent the opening conditions.

### 7.6 Security and performance

- Validate access separately for metadata discovery, draft content editing, sealed content, unlocked reading, media, activity, and voting.
- Use least privilege and secure token handling. Rate-limit authentication and invitation endpoints where practical.
- Validate uploads by type/size/content as appropriate; avoid user-controlled filesystem paths. Store private assets outside public static paths, or use carefully scoped expiring URLs.
- Do not persist full binary video data in PostgreSQL as the default architecture; store metadata and references.
- Use explicit indexes for owner/member/recipient lookups, list filtering, story order, due schedules, and notification retries; verify actual query needs before migration.
- Avoid acknowledging unsaved edits, leaking sealed contents via cache/media URLs, or storing secrets in logs.
- Keep the architecture understandable and testable for a university project; defer distributed scalability beyond the initial single-instance design.

### 7.7 Delivery sequence and definition of done

1. Foundation/authentication (US-001–004).
2. Capsule workspace/CRUD (US-005–009).
3. Story and media (US-010–016).
4. Invitation and roles (US-017–020).
5. Real-time synchronization (US-021–023).
6. Lifecycle and conditional policies (US-024–029).
7. Notifications and opening experience (US-030–032).
8. Integration, coverage, documentation, and demo (US-033–034).

Run relevant tests in every phase rather than postponing all testing. The implementation agent should report completed story IDs, files changed, commands executed, test results, and any blockers or design deviations. The unresolved rules in Section 9 must be decided before implementing their dependent behavior; earlier stories can proceed independently.

## 8. Success Metrics

These are release acceptance targets and testable product outcomes, not claims about measured production behavior.

| Metric | Target / verification |
|---|---|
| Capsule creation friction | Exactly one required capsule-specific input; a valid name creates a draft without schedule or sharing configuration |
| Story persistence | All four supported block types and order survive reload; every acknowledged edit is recoverable after restart |
| Collaboration | Two independent authorized browser sessions converge on the same story order and text after concurrent edits; no manual reload required for live structural events |
| Lifecycle integrity | Concurrent edit/seal, upload/seal, and duplicate seal/unlock tests pass with zero post-seal story writes or duplicate lifecycle transitions |
| Access control | Negative tests pass for unauthenticated requests, unrelated users, recipient-only writes, revoked memberships, and premature content access |
| Scheduled processing | Due seal/unlock operation is handled on the next configured reconciliation cycle under normal operation and recovered after downtime |
| Notifications | Failed delivery retries are demonstrated; duplicate scheduler events do not create duplicate logical notification jobs |
| Search and navigation | Search, status filtering, sorting, pagination, create dialog, and invitation workflow pass browser verification |
| Backend test coverage | At least 70% as a working target; verify official coverage definition and submission requirements |
| Reproducibility | Another developer can follow README, initialize a clean database, start both applications, run tests, and execute the demo |

## 9. Open Questions

### Clarifications already resolved in product discussions

- One photo per image block; the consistent model is one file per media block.
- Both manual and automated sealing are supported.
- Personal and collaborative capsules use one entity and one lifecycle.
- Creation asks only for a name; scheduling and invitations are configured inside the capsule.
- Draft collaborators can modify or delete other collaborators' blocks; their contributions survive departure.
- Owner may seal unilaterally while others are editing; later edits/attachments are rejected.
- Last successfully processed competing move of the same block wins.
- REST is required; real-time communication and collaborative text synchronization supplement REST.
- Lightweight activity history is included; full restore/version history is not.

### Remaining decisions (answer using lettered options)

**1. Who can read the story after sealing and after unlocking?**

   A. While sealed, nobody among users can read the story; after unlocking, both active editors/owner and designated recipients can read it.  
   B. While sealed, owner can still read but cannot edit; after unlocking, active editors/owner and designated recipients can read.  
   C. While sealed, nobody can read; after unlocking, only explicitly designated recipients can read, including the owner/editor only if designated.  
   D. Other: specify a role-by-status matrix.

   **Proposed default:** A. Resolve before implementing US-020, US-025, US-027, and US-031.

**2. Who can vote on approval-based unlocking, and when?**

   A. Owner and active collaborators at seal time form a fixed electorate; voting opens only after sealing.  
   B. Designated recipients at seal time form the fixed electorate; voting opens only after sealing.  
   C. Owner chooses eligible people explicitly from editors/recipients before sealing.  
   D. Other: specify eligibility, timing, and whether approvals may be changed.

   **Proposed default:** A, with one irrevocable approval per eligible voter per condition for the initial implementation. Resolve before US-028; define what happens to a voter who later leaves and validate that the threshold is achievable.

**3. What prerequisites are required before manual or automated sealing?**

   A. At least one saved block and a valid configured opening policy; a draft may exist without either, but it cannot seal.  
   B. A valid opening policy is sufficient, even if the story is empty.  
   C. Any draft can seal, even without an opening policy; a separate opening policy may be assigned later (this requires revisiting post-seal policy immutability).  
   D. Other: specify prerequisites, including how invalid scheduled seals are handled.

   **Proposed default:** A. Resolve before US-024–026. The owner remains free to seal without collaborator approval.

**4. Should voting/dependency conditions ever permit opening earlier than a configured date?**

   A. A configured opening date is always a minimum time; any voting/dependency conditions are additional gates.  
   B. The configured AND/OR expression determines the result; an OR branch can permit opening earlier if the owner explicitly configured it.  
   C. Time, voting, and dependency are separate modes; do not support compound policies in the first release.  
   D. Other: specify the policy semantics.

   **Proposed default:** B, with clear UI wording about early opening and explicit owner confirmation. Resolve before US-029. The broader compound-policy scope is proposed, not permission to invent an unconfirmed early-opening rule.

### Deferred engineering/product decisions

- Recipient onboarding for addresses without an existing account; use a secure identity-bound invitation flow if required.
- Exact media size limits, supported codecs/formats, and storage cleanup grace period; configure and document before media implementation.
- Whether recipient invitation acceptance is required or designation alone is sufficient; decide before external recipient rollout.
- Account deletion and treatment of contributed memories; intentionally out of scope until a retention policy is approved.
- Exact mail recipient sets and email copy for each lifecycle event, subject to the final role/visibility policy.
- Final database migration design and Yjs persistence implementation; verify concurrency semantics before claiming atomic sealing is complete.
- Final editor visual design and interaction details beyond the block-based layout.
- Official course deliverables and precise coverage metric; verify the assignment source separately.

## PRD Checklist

- [x] Previously answered product questions incorporated.
- [x] Remaining critical questions presented with lettered options; proposed defaults clearly marked as unconfirmed.
- [x] User stories numbered, focused, and paired with verifiable acceptance criteria.
- [x] Every UI story includes browser verification.
- [x] Functional requirements numbered and scoped.
- [x] Non-goals, design references, technical considerations, success metrics, and open questions included.
- [x] No implementation performed by this PRD.
- [x] Markdown handoff named `tasks/prd-ruang-kelak.md`.
- [ ] Remaining product decisions approved by the owner before their dependent stories are implemented.
- [ ] Existing local repository and official coursework rubric inspected by the implementing agent.
