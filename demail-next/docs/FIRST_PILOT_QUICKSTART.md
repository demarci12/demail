# Demail pilot quickstart

[Magyar útmutató](FIRST_PILOT_QUICKSTART.hu.md)

Use the workspace invitation, supported mailbox provider, sending limit, and support contact supplied with your pilot agreement. Start with recipients you control so you can verify delivery and stop behavior before uploading the pilot audience.

## Connect your mailbox

1. Sign in, select your pilot workspace, and open **Mailboxes**. A workspace owner or administrator completes the connection.
2. Select your agreed provider. Complete Google or Microsoft consent with the mailbox you want to send from. If your pilot uses SMTP and IMAP, enter the credentials directly in Demail.
3. Return to **Mailboxes** and confirm your sender is active. Send a test from the campaign editor to an inbox you control. Check that the message arrives with the expected sender and reply address.

## Prepare a draft

1. In **Contacts**, import a small CSV with an email column and any fields used in your copy, such as first name. Review the created, updated, skipped, and invalid counts.
2. In **Campaigns**, create a draft. Add your first email, a wait, and an optional follow-up. Preview personalization with a controlled contact. Select the connected sender and verify the send window and timezone.
3. Enroll the controlled contacts. Review the sender, audience, and sequence before launch. Have the authorized workspace member approve launch from the dashboard.

## Set up with an MCP client

Use a Streamable HTTP MCP client with custom authorization headers. An owner or administrator can create a scoped key under **Settings → API**. Configure the client URL as `https://<your-pilot-host>/api/mcp` and store the key in the client's credential settings as the bearer token. Typical setup uses `mailboxes:read`, `campaigns:write`, and `contacts:read`. Add contact or suppression write access only if the workflow needs those mutations.

Start with `mailbox_readiness` and confirm the workspace matches. Look for `campaign_sender_available` on readiness and on the selected mailbox in `list_mailboxes`. If `campaign_sender_issue` is `health_paused`, review **Deliverability** and repeat the check after recovery. Only use the suggested `campaign_sender_id` after confirming the provider permits your intended use. Resend cannot send campaigns, including through SMTP. If readiness returns a connection handoff, complete that step in Demail or at the provider, then run readiness again. The agent can help prepare the draft, assign senders, enroll contacts, and run `inspect_campaign_launch`. Use the same idempotency key and arguments when retrying the same write.

## Check the sender and permission settings

Look for a warning under the campaign name or check sender_issue in `list_campaigns`. Review the sender in Deliverability if its health is paused. If countries are restricted, an owner or administrator must record a permission decision, country and evidence reference for each recipient. Check every unfinished variant and verify numeric claims against their sources before launch.

A workspace owner can use **Settings → Security → Pause all campaigns** to stop new reservations. Messages in progress may still arrive. Saving country or DNS settings leaves the pause in place. Review all active campaigns before selecting **Release workspace pause**.

## Verify the run

- Reply from a controlled inbox and find that reply in **Unibox**. Verify that stop-on-reply prevents the next follow-up when enabled.
- Use the unsubscribe link from a separate controlled inbox and confirm the follow-up stops.
- Compare the campaign's sent, reply, and bounce results with the events you observed. The MCP `get_campaign_outcomes` tool uses an explicit UTC date window. Currently unsubscribed contacts are shown separately as a snapshot of the audience.
- Pause the campaign if delivery, personalization, or stop behavior differs from what you expected. If a send needs review, keep the campaign paused and contact your pilot support lead with the campaign ID and approximate time. Keep credentials, bearer tokens, and message bodies out of the report.
- Use the contacts export when you need a copy of the workspace's contact list.

## Keep a list out of campaigns while reviewing its source

In the CSV or Excel review step, enable **Record the source and email permission for new contacts**. Enter the source and select **Keep unsubscribed pending review**. Existing contacts retain their current subscription. To stop sending to an existing address, use Suppression.

In the dashboard, leave opt-out blocking enabled to permanently suppress those addresses before importing other rows. Pause waits for the current batch. After closing the tab, use the same account and workspace, reselect the identical CSV or XLSX, repeat the mapping, label, opt-out and origin choices, then click **Import**. Saved batches are skipped. Changed settings create a separate import. A completed file shows its saved counts. **Import again** reapplies all rows and can overwrite newer edits. If the label was removed or renamed, restarting uses the original name and leaves earlier changes intact. Verification runs separately after the import.

For repeated addresses within a file, choose **Merge later nonempty values** (default), **Keep the first row** or **Keep the last row**. An opt-out anywhere excludes that address across the file. Download the rejected CSV to review invalid addresses and oversized fields. Correct the original file before retrying. The report contains mapped contact data, so handle it like the original.

Use **Import ID** with MCP `get_contact_import` or REST `GET /api/v1/contact-imports/{id}` and `contacts:read` to check committed counts. An incomplete upload may still be running in another tab. A completed upload does not indicate whether email verification finished. Explicit restarts replace the previous ID.

For MCP, call `preview_contacts_csv` with `contacts:write` before importing. Send up to 500 records with a header, and optionally pass one target for every column in file order. For example, a file with headers `Recipient,Name,City` can use `["email","full_name","custom"]`. Review the counts and the ordered targets. The eligible count precedes workspace suppression and existing-contact checks. A row marked as opted out excludes that address across the file. The tool does not add existing contacts to the blocklist.

Optional `duplicate_policy` accepts `merge`, `first` or `last` and requires preview. Use the same CSV, targets, duplicate policy and origin with the returned `preview_id` and a new `idempotency_key` for `import_contacts_csv`. Explicit targets require a matching preview. After a timeout, retry with identical arguments. If you edit the file, mapping or origin, preview again and use a new key. Legacy calls without explicit targets can still import recognized headers directly.

For MCP, provide the following optional argument alongside the CSV and idempotency key in `import_contacts_csv`.

```json
{
  "origin": {
    "source": "Budapest event registration",
    "collected_on": "2026-12-01",
    "country": "HU",
    "permission": "review"
  }
}
```

Retry with identical arguments. For a different batch use a fresh key. Check `import_origin` and `subscribed` with `get_contact` or the contact page. Only use `consent` or `other` when you have documented permission for the entire batch. Include a short `reference` pointing to evidence held separately. Keep personal notes and credentials out of these fields.

## Review your paid period

In **Settings → Billing**, review the messages sent, contacts who replied and meetings booked during your paid period. A workspace owner can indicate whether they want to continue and update that answer until the period ends. Feedback has no effect on billing or sending. To purchase another period, request a new invoice once the previous order has been closed.

## Review a label change across contact pages

Filter Contacts, then open the label control above the table. Select an existing label, choose add or remove, and preview the counts before applying. This affects the filtered list across pages. Use the checkbox toolbar for individual rows. Check any workspace automations that react to label changes before applying.

With a `contacts:write` key, call `preview_filtered_label` with `label_id`, `operation` (`add` or `remove`) and `filters` such as `{"company":"Example","subscribed":"yes"}`. Optional `exclude` contains matching contact IDs to omit. Check `matched`, `selected` and `would_change`. The limit is 1,000 matches before exclusions. Send the same arguments with the returned `preview_id` and a fresh `idempotency_key` to `apply_filtered_label`. Check `changed` or retry a timed-out request with identical arguments and key. After a stale selection error, repeat preview and review with a new key.
