-- Per-mailbox cold send window, honoured by the campaign sender next to each campaign's own window. Expand-only: the window is off by default and the previous release ignores these columns.
alter table public.mailboxes
  add column send_window_enabled boolean not null default false,
  add column send_days smallint not null default 62 check (send_days between 0 and 127),
  add column send_start time not null default '08:00',
  add column send_end time not null default '18:00',
  add constraint mailboxes_send_window_order check (send_end > send_start);
