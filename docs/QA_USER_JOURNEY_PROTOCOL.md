# User Journey Verification Protocol

Date: 2026-03-13
Scope: Admin user detail page and API endpoint `/api/admin/users/:id`
Owner: Product and QA

## 1. Objective

Validate that per-user journey metrics are accurate, complete, and stable for:
- chat activity
- arena solo sessions
- arena multiplayer sessions
- abandonment and queue behavior
- activity recency

This protocol validates both:
- backend payload correctness
- admin UI rendering correctness

## 2. Preconditions

- Environment available: local, staging, or production
- A Super Admin account with access to `/admin/users/:id`
- At least 1 test user ID to validate
- Optional: direct database read access (Supabase SQL editor)

## 3. Metrics under verification

From `journey` in API payload:
- `last_seen_at`
- `inactive_days`
- `first_message_at`
- `last_message_at`
- `chat_messages_count`
- `chat_conversations_count`
- `arena_sessions_total`
- `arena_sessions_completed`
- `arena_multiplayer_total`
- `arena_multiplayer_completed`
- `arena_multiplayer_abandoned`
- `arena_multiplayer_waiting`
- `arena_multiplayer_active`
- `arena_abandon_rate_percent`
- `avg_queue_seconds`
- `avg_match_duration_seconds`
- `total_match_duration_seconds`
- `avg_score_difference`
- `game_modes_played`
- `last_game_at`
- `top_topics`

## 4. Functional test scenarios

### Scenario A: Chat-only user

1. Pick a user with chat messages and no arena activity.
2. Open `/admin/users/:id`.
3. Verify:
   - `chat_messages_count > 0`
   - `chat_conversations_count > 0`
   - `arena_sessions_total = 0`
   - `arena_multiplayer_total = 0`
   - `first_message_at` and `last_message_at` are not null

Expected result: no arena metrics should falsely increment.

### Scenario B: Arena solo user

1. User plays at least 2 solo arena sessions.
2. One session is completed.
3. Open admin user detail.
4. Verify:
   - `arena_sessions_total >= 2`
   - `arena_sessions_completed >= 1`
   - `top_topics` contains played topics

Expected result: solo activity is reflected even if multiplayer is zero.

### Scenario C: Multiplayer completed and abandoned

1. User plays 1 completed multiplayer match.
2. User then abandons 1 multiplayer match.
3. Open admin user detail.
4. Verify:
   - `arena_multiplayer_total >= 2`
   - `arena_multiplayer_completed >= 1`
   - `arena_multiplayer_abandoned >= 1`
   - `arena_abandon_rate_percent` matches ratio

Expected formula:
`abandon_rate = abandoned / total * 100`

### Scenario D: Queue and duration timing

1. User enters queue at least once.
2. Ensure one match has real start/end timestamps.
3. Verify:
   - `avg_queue_seconds > 0` when queue data exists
   - `avg_match_duration_seconds > 0` when match duration exists
   - `total_match_duration_seconds >= avg_match_duration_seconds`

Expected result: values are numeric and non-negative.

### Scenario E: Recency logic

1. Trigger a recent user event (chat message or arena activity).
2. Refresh admin user detail.
3. Verify:
   - `last_seen_at` updates to newest event source
   - `inactive_days` decreases accordingly

Expected source priority:
max(last_sign_in, admin_state.last_activity_at, last_chat_message, last_game_activity)

## 5. API verification steps

1. In browser devtools on `/admin/users/:id`, inspect network call:
   - `GET /api/admin/users/:id`
2. Confirm response contains:
   - `journey` object
   - `timeline` array
   - `totals` object
3. Confirm no 5xx error.
4. Confirm route still enforces admin auth:
   - unauthenticated request must return unauthorized

## 6. SQL cross-check queries

Replace `:user_id` with target UUID.

### 6.1 Chat counts

```sql
select count(*) as chat_messages_count
from public.messages
where user_id = ':user_id';

select count(*) as chat_conversations_count
from public.conversations
where user_id = ':user_id';

select min(created_at) as first_message_at,
       max(created_at) as last_message_at
from public.messages
where user_id = ':user_id';
```

### 6.2 Arena solo

```sql
select count(*) as arena_sessions_total,
       count(*) filter (where lower(status) = 'completed') as arena_sessions_completed
from public.arena_sessions
where user_id = ':user_id';
```

### 6.3 Arena multiplayer

```sql
select
  count(*) as arena_multiplayer_total,
  count(*) filter (
    where lower(status) = 'finished'
      and player_two_id is not null
      and coalesce(was_abandoned, false) = false
  ) as arena_multiplayer_completed,
  count(*) filter (
    where coalesce(was_abandoned, false) = true
       or lower(status) = 'abandoned'
  ) as arena_multiplayer_abandoned,
  count(*) filter (where lower(status) = 'waiting') as arena_multiplayer_waiting,
  count(*) filter (where lower(status) in ('active', 'revealing')) as arena_multiplayer_active
from public.arena_multiplayer_rooms
where player_one_id = ':user_id' or player_two_id = ':user_id';
```

### 6.4 Queue and match durations

```sql
with rows as (
  select
    coalesce(queue_duration_seconds, 0) as queue_s,
    extract(
      epoch from (
        coalesce(match_end_time, finished_at, updated_at)
        -
        coalesce(match_start_time, started_at, created_at)
      )
    ) as match_s
  from public.arena_multiplayer_rooms
  where player_one_id = ':user_id' or player_two_id = ':user_id'
)
select
  avg(nullif(queue_s, 0)) as avg_queue_seconds,
  avg(case when match_s > 0 then match_s end) as avg_match_duration_seconds,
  sum(case when match_s > 0 then match_s else 0 end) as total_match_duration_seconds
from rows;
```

## 7. UI verification checklist

On `/admin/users/:id`:
- User journey section is visible
- No crash when user has zero arena activity
- No crash when user has zero chat activity
- Top topics displays `-` when empty
- Game modes displays `-` when empty
- Timeline renders rows and remains sorted newest first

## 8. Pass criteria

A validation run is PASS only if:
- API returns 200 for admin and unauthorized for non-admin
- all journey fields are present and typed correctly
- UI shows values without rendering error
- SQL source values match API values for test user
- no build/lint/type regression

## 9. Current engineering verification status

Completed in this branch:
- targeted lint on modified files: PASS
- TypeScript strict check (`tsc --noEmit`): PASS
- production build (`next build`): PASS

Pending for full functional sign-off:
- run scenarios A-E with real user data
- compare API payload vs SQL for at least 3 user profiles
  - chat-only user
  - arena-active user
  - mixed user with at least one abandoned multiplayer match
