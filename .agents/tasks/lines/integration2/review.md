# Integration 2 review

Checked: RLS on every new org table, private form-files bucket, 60 second signed links, byte-sniffed file types with a 3 MB cap, text-only notification mail, single-use HMAC opt-in link (GET never confirms), rule loop guards, suppression and unsubscribe checks, no anon or authenticated execute on trigger and cron functions. All held; 30 pglite assertions pass. No code fixes were needed.

Not fixed (small, your call):
- Any workspace member can create or enable campaign rules, while form mail settings need owner or admin. Rules can move contacts into other campaigns, so consider owner or admin only.
- A step-forward rule can restart a replied contact in a paused campaign. The send path still honors campaign status, so nothing sends until it resumes.
- demail-campaigns and the segments job are SQL jobs and write no heartbeat, so the setup health page cannot show them.
- Hungarian covers sign-in, onboarding, nav, home, contacts, unsubscribe and hosted forms only. The campaign page cards, form settings and setup health page are English.
