alter table public.mailboxes
  drop constraint mailboxes_warmup_tag_check,
  add constraint mailboxes_warmup_tag_check check (
    warmup_filter_tag is null or (
      char_length(warmup_filter_tag) between 6 and 40
      and warmup_filter_tag collate "C" ~ '^[A-Za-z0-9 _-]+$'
      and warmup_filter_tag = btrim(warmup_filter_tag)
      and strpos(warmup_filter_tag, '  ') = 0
    )
  ) not valid;
