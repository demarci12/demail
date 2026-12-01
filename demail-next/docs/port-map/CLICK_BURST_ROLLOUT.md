# Click burst rollout

The legacy rule classifies clicks from the same message and source on different destinations within five seconds as a machine burst. A decision about the first click must wait out that window. Inserting a counted click immediately currently makes it visible to report queries, subsequence polling, campaign branches and the automation insert trigger.

## Database staging

Migration `005100` creates a transient queue that is accessible only through service-role RPCs. The queue derives workspace scope from the sent message. It stores a message-scoped source digest, a digest of the complete destination, and the same bounded destination and user-agent fields used by tracking history. Finalization atomically removes the staging rows and writes the final tracking events. It retains the original event time. The existing automation trigger receives only finalized counted clicks. Filtered browser or proxy hits may supply a burst signal while retaining their original reason.

The existing `record_tracking_event` RPC keeps its signature and immediate behavior. It shares the 200-event cap with staged events. Existing application deployments keep using this RPC. The queue contains temporary records that are deleted with their messages.

## Activation and rollback

1. Apply migration `20260101005100_tracking_click_burst_queue.sql` and re-run `supabase/setup/schedule.sql` before enabling writers. Its SQL job finalizes up to 500 clicks each minute and deletes up to 500 undrained entries older than 24 hours per run. The job keeps draining independently of the application release during rollback. Verify that the backlog stays within the scheduler budget.
2. The writer derives a separate HMAC key from the server secret and uses the trusted proxy settings to select and normalize the source address. The digest includes the message ID. Clicks without a trusted source take the immediate path. Raw addresses stay out of tracking storage and logs.
3. Migration `20260101005100_tracking_click_burst_queue.sql` lets clicked and opened conditions retry when a relevant click is staged and the branch would otherwise store a negative answer. Counted activity can still resolve the branch immediately. Subsequences query finalized tracking events, and the automation trigger runs when a final event is inserted.
4. The redirect and website endpoints use a versioned signed reference to the queued click and continue accepting old visit tokens. The database records a visit immediately and can link it to a contact after the click is counted. Filtered clicks leave visits anonymous. A candidate association can defer a negative `visited_site` branch.
5. Set `TRACKING_CLICK_BURST=true` after the serving and rollback releases understand the staged pipeline. Clearing it restores immediate click writes. Keep the queue, drainer and compatible visit-token readers until queued work settles and the one-hour visit-token lifetime has elapsed.
