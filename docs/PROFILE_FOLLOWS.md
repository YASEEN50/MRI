# Profile follows (doctor + facility)

Owner decision 2026-12-23: best practical implementation, not a minimal
one, without turning MRI into a social network (no comments, no group
messages, no follower lists).

## Model

- `profile_follows`: one row per follower → doctor **or** facility
  (`targetType` + exactly one of `doctorId`/`facilityId`, enforced by a
  CHECK constraint). Unique pairs prevent duplicate follows.
  `notificationsMuted` is the per-target mute.
- `follow_notification_settings`: per-user global mute plus separate
  toggles for new publications and new appointment openings.
- `publication_likes`: one like per user per publication;
  `publications.likeCount` is kept in sync transactionally.

Migration `20261223170000_profile_follows_and_publication_likes` is
additive only (three new tables, one enum) and applies with the normal
production build (`vercel-build:migrate`).

## Behavior

- Follow button on doctor/facility public pages and list cards, and on
  the publication author card: Follow / Following ✓ / Unfollow on
  hover, optimistic with rollback, login redirect preserving the
  destination, self-follow prevented server-side and hidden in UI.
- Follower count is public on profiles and cards. The doctor/facility
  dashboard shows aggregate impact only (total, new in 7/30 days with
  growth %, publication likes/views). Follower names and health data
  are never exposed.
- Patient page `/dashboard/client/following`: followed profiles with
  search, sort (recent/name/rating), latest publication, quick booking,
  per-target mute and unfollow; a feed of publications from followed
  doctors and from doctors of followed facilities, newest first, with
  real likes; notification settings (global mute, publications,
  availability).
- Notifications: approving a publication notifies the doctor's
  followers and followers of facilities the doctor actively works at,
  deduped per publication. Saving availability notifies followers only
  when slots are newly opened (added/extended/reactivated), capped to
  one notification per target per follower per 24 hours. Global,
  per-kind and per-target mutes are all honored.

## Stale-navigation 404 recovery (2026-12-23)

Transient 404 on "Instant" in Pi Browser after a Jitsi call, around a
fresh deployment. Diagnosis by Google Gemini (stale router cache / RSC
build mismatch in a long-lived webview session), reviewed and narrowed:
the 404 page hard-reloads once per session only for known app routes
(`StaleNavigationRecovery`), and stale chunk errors reload once per
minute (`ChunkErrorRecovery`). Genuine unknown URLs are untouched.
Rules and tests: `src/lib/navigation/stale-recovery-rules.ts`.
