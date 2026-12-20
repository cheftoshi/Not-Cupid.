-- Pack capacity reads and atomic, idempotent reward inserts are server-only.
-- Do not grant access to public or signed-in client roles. RLS stays enabled.
grant select, insert on table public.friend_match_rounds to service_role;
