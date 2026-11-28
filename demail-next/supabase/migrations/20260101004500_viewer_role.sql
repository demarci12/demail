-- A read-only member role. Added on its own because a new enum value cannot be used in the transaction that adds it.
alter type public.member_role add value if not exists 'viewer';
