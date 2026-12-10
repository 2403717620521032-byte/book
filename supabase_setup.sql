-- =====================================================================
-- BookSwap database setup for Supabase.
-- Supabase dashboard -> SQL Editor -> New query -> paste ALL of this -> Run
-- =====================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  city text,
  created_at timestamptz default now()
);

-- Phone numbers live in a separate table so they can be hidden until a swap is accepted
create table if not exists public.private_phones (
  id uuid primary key references public.profiles(id) on delete cascade,
  phone text not null
);

create table if not exists public.books (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null,
  author text not null,
  category text default 'Other',
  description text,
  book_condition text default 'Good',
  status text not null default 'available' check (status in ('available','swapped')),
  created_at timestamptz default now()
);

create table if not exists public.swap_requests (
  id bigint generated always as identity primary key,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  book_id bigint not null references public.books(id) on delete cascade,          -- book the requester wants
  offered_book_id bigint not null references public.books(id) on delete cascade,  -- book the requester offers
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  created_at timestamptz default now()
);

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  swap_id bigint not null references public.swap_requests(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 2000),
  is_read boolean not null default false,
  created_at timestamptz default now()
);
create index if not exists messages_swap_idx on public.messages(swap_id, id);
create index if not exists swaps_owner_idx on public.swap_requests(owner_id);
create index if not exists swaps_req_idx on public.swap_requests(requester_id);

-- Create profile + private phone automatically when someone signs up
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, name, city)
    values (new.id, coalesce(nullif(new.raw_user_meta_data->>'name',''), 'User'), new.raw_user_meta_data->>'city');
  insert into public.private_phones(id, phone)
    values (new.id, coalesce(new.raw_user_meta_data->>'phone',''));
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------- Row Level Security ----------------------
alter table public.profiles       enable row level security;
alter table public.private_phones enable row level security;
alter table public.books          enable row level security;
alter table public.swap_requests  enable row level security;
alter table public.messages       enable row level security;

drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists phones_insert on public.private_phones;
create policy phones_insert on public.private_phones for insert to authenticated with check (id = auth.uid());
drop policy if exists phones_update on public.private_phones;
create policy phones_update on public.private_phones for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (true);

-- A phone number is visible only to its owner, or to the other person in an ACCEPTED swap
drop policy if exists phones_read on public.private_phones;
create policy phones_read on public.private_phones for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from public.swap_requests s
    where s.status = 'accepted' and (
      (s.requester_id = auth.uid() and s.owner_id = private_phones.id) or
      (s.owner_id = auth.uid() and s.requester_id = private_phones.id))));

drop policy if exists books_read on public.books;
create policy books_read on public.books for select to authenticated using (true);
drop policy if exists books_insert on public.books;
create policy books_insert on public.books for insert to authenticated with check (user_id = auth.uid() and status = 'available');
drop policy if exists books_update on public.books;
create policy books_update on public.books for update to authenticated
  using (user_id = auth.uid() and status = 'available') with check (user_id = auth.uid() and status = 'available');
drop policy if exists books_delete on public.books;
create policy books_delete on public.books for delete to authenticated using (user_id = auth.uid() and status = 'available');

drop policy if exists swaps_read on public.swap_requests;
create policy swaps_read on public.swap_requests for select to authenticated
  using (requester_id = auth.uid() or owner_id = auth.uid());

drop policy if exists msgs_read on public.messages;
create policy msgs_read on public.messages for select to authenticated using (
  exists (select 1 from public.swap_requests s where s.id = messages.swap_id
          and (s.requester_id = auth.uid() or s.owner_id = auth.uid())));
drop policy if exists msgs_insert on public.messages;
create policy msgs_insert on public.messages for insert to authenticated with check (
  sender_id = auth.uid() and exists (
    select 1 from public.swap_requests s where s.id = swap_id and s.status <> 'rejected'
          and (s.requester_id = auth.uid() or s.owner_id = auth.uid())));

-- ---------------------- Safe server-side actions ----------------------
create or replace function public.create_swap(p_book bigint, p_offered bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare b public.books; o public.books; sid bigint;
begin
  if auth.uid() is null then raise exception 'Please login'; end if;
  select * into b from public.books where id = p_book and status = 'available';
  if not found then raise exception 'This book is no longer available'; end if;
  if b.user_id = auth.uid() then raise exception 'You cannot request your own book'; end if;
  select * into o from public.books where id = p_offered and user_id = auth.uid() and status = 'available';
  if not found then raise exception 'Choose one of your available books to offer'; end if;
  if exists (select 1 from public.swap_requests where requester_id = auth.uid() and book_id = p_book and status = 'pending') then
    raise exception 'You already have a pending request for this book';
  end if;
  insert into public.swap_requests(requester_id, owner_id, book_id, offered_book_id)
    values (auth.uid(), b.user_id, p_book, p_offered) returning id into sid;
  insert into public.messages(swap_id, sender_id, message)
    values (sid, auth.uid(), 'Hi! I''d like to swap my book "' || o.title || '" for "' || b.title || '".');
  return sid;
end $$;

create or replace function public.accept_swap(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare s public.swap_requests;
begin
  select * into s from public.swap_requests where id = p_id and owner_id = auth.uid() and status = 'pending' for update;
  if not found then raise exception 'Request not found or already handled'; end if;
  perform 1 from public.books where id in (s.book_id, s.offered_book_id) for update;
  if (select count(*) from public.books where id in (s.book_id, s.offered_book_id) and status = 'available') < 2 then
    update public.swap_requests set status = 'rejected' where id = p_id;
    insert into public.messages(swap_id, sender_id, message) values (p_id, auth.uid(), '❌ One of the books is no longer available.');
    return;
  end if;
  update public.swap_requests set status = 'accepted' where id = p_id;
  update public.books set status = 'swapped' where id in (s.book_id, s.offered_book_id);
  update public.swap_requests set status = 'rejected'
    where status = 'pending' and id <> p_id
      and (book_id in (s.book_id, s.offered_book_id) or offered_book_id in (s.book_id, s.offered_book_id));
  insert into public.messages(swap_id, sender_id, message)
    values (p_id, auth.uid(), '✅ Swap accepted! Our mobile numbers are now visible. Let''s arrange the exchange.');
end $$;

create or replace function public.reject_swap(p_id bigint, p_cancel boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.swap_requests set status = 'rejected'
    where id = p_id and status = 'pending'
      and ((not p_cancel and owner_id = auth.uid()) or (p_cancel and requester_id = auth.uid()));
  if found then
    insert into public.messages(swap_id, sender_id, message)
      values (p_id, auth.uid(), case when p_cancel then '❌ Request cancelled.' else '❌ Request declined.' end);
  end if;
end $$;

create or replace function public.mark_read(p_swap bigint) returns void
language sql security definer set search_path = public as $$
  update public.messages m set is_read = true
  where m.swap_id = p_swap and m.sender_id <> auth.uid() and m.is_read = false
    and exists (select 1 from public.swap_requests s where s.id = p_swap
                and (s.requester_id = auth.uid() or s.owner_id = auth.uid()));
$$;

revoke all on function public.create_swap(bigint,bigint) from public;
revoke all on function public.accept_swap(bigint) from public;
revoke all on function public.reject_swap(bigint,boolean) from public;
revoke all on function public.mark_read(bigint) from public;
grant execute on function public.create_swap(bigint,bigint) to authenticated;
grant execute on function public.accept_swap(bigint) to authenticated;
grant execute on function public.reject_swap(bigint,boolean) to authenticated;
grant execute on function public.mark_read(bigint) to authenticated;

-- ---------------- Fix for old accounts: create missing profile rows ----------------
insert into public.profiles(id, name, city)
  select u.id, coalesce(nullif(u.raw_user_meta_data->>'name',''), 'User'), u.raw_user_meta_data->>'city'
  from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);
insert into public.private_phones(id, phone)
  select u.id, coalesce(u.raw_user_meta_data->>'phone','')
  from auth.users u where not exists (select 1 from public.private_phones p where p.id = u.id);

-- ---------------- REQUIRED: explicit grants (Supabase no longer exposes new tables automatically) ----------------
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.private_phones to authenticated;
grant select, insert, delete on public.books to authenticated;
grant update (title, author, category, description, book_condition) on public.books to authenticated;
grant select on public.swap_requests to authenticated;
grant select, insert on public.messages to authenticated;
grant usage, select on all sequences in schema public to authenticated;

notify pgrst, 'reload schema';
