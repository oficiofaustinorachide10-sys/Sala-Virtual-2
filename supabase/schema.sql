-- ============================================================
-- AulaViva — Esquema completo PostgreSQL + RLS para Supabase
-- Execute este arquivo no Supabase SQL Editor (uma única vez).
-- ============================================================

-- 1. Perfis de usuários autenticados (Google OAuth)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  email text not null default '' check (char_length(email) <= 160),
  photo_url text check (photo_url is null or char_length(photo_url) <= 512),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Salas privadas do professor (visíveis apenas ao dono; alunos entram por código/link exato)
create table if not exists public.rooms (
  room_id text primary key check (room_id ~ '^[A-Z0-9-]{4,32}$'),
  owner_id uuid not null references auth.users (id) on delete cascade,
  owner_name text not null check (char_length(owner_name) between 1 and 80),
  discipline text not null check (char_length(discipline) between 2 and 120),
  discipline_key text not null check (char_length(discipline_key) between 2 and 120),
  lesson_number integer not null check (lesson_number >= 1),
  scheduled_at_ms bigint not null check (scheduled_at_ms > 0),
  scheduled_at_iso timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_rooms_owner_scheduled
  on public.rooms (owner_id, scheduled_at_ms desc);

-- 3. Lista de presença automática (única por sala + aluno, sem nomes duplicados)
create table if not exists public.attendance (
  id text primary key,
  room_id text not null references public.rooms (room_id) on delete cascade,
  teacher_id uuid not null references auth.users (id) on delete cascade,
  teacher_name text not null check (char_length(teacher_name) between 1 and 80),
  student_id uuid not null references auth.users (id) on delete cascade,
  student_name text not null check (char_length(student_name) between 1 and 80),
  discipline text not null check (char_length(discipline) between 2 and 120),
  discipline_key text not null check (char_length(discipline_key) between 2 and 120),
  lesson_number integer not null check (lesson_number >= 1),
  scheduled_at_ms bigint not null check (scheduled_at_ms > 0),
  total_seconds integer not null default 0 check (total_seconds between 0 and 86400),
  total_minutes integer not null default 0 check (total_minutes between 0 and 1440),
  present boolean not null default false,
  seen_by_student boolean not null default false,
  joined_at_ms bigint not null check (joined_at_ms > 0),
  last_seen_at_ms bigint not null check (last_seen_at_ms > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendance_room_student_unique unique (room_id, student_id),
  constraint attendance_teacher_not_student check (teacher_id <> student_id)
);

create index if not exists idx_attendance_teacher_scheduled
  on public.attendance (teacher_id, scheduled_at_ms desc);

create index if not exists idx_attendance_student_scheduled
  on public.attendance (student_id, scheduled_at_ms desc);

-- ============================================================
-- Row Level Security (RLS)
-- ============================================================
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.attendance enable row level security;

-- Profiles: cada usuário vê e edita apenas o próprio perfil
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Rooms: apenas o professor dono pode listar, criar, atualizar e apagar suas salas
drop policy if exists "rooms_select_owner" on public.rooms;
create policy "rooms_select_owner"
  on public.rooms for select
  to authenticated
  using (auth.uid() = owner_id);

drop policy if exists "rooms_insert_owner" on public.rooms;
create policy "rooms_insert_owner"
  on public.rooms for insert
  to authenticated
  with check (auth.uid() = owner_id);

drop policy if exists "rooms_update_owner" on public.rooms;
create policy "rooms_update_owner"
  on public.rooms for update
  to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists "rooms_delete_owner" on public.rooms;
create policy "rooms_delete_owner"
  on public.rooms for delete
  to authenticated
  using (auth.uid() = owner_id);

-- Attendance: professor vê todas da sua aula; aluno vê SOMENTE a própria linha
drop policy if exists "attendance_select_teacher_or_self" on public.attendance;
create policy "attendance_select_teacher_or_self"
  on public.attendance for select
  to authenticated
  using (auth.uid() = teacher_id or auth.uid() = student_id);

-- Sem INSERT/UPDATE direto pelo cliente na tabela attendance:
-- todas as atualizações passam pelas funções seguras (RPC) abaixo.

-- ============================================================
-- Funções RPC seguras (SECURITY DEFINER + search_path fixo)
-- ============================================================

-- Buscar sala EXATA pelo código compartilhado no link (sem expor a lista de outros professores)
create or replace function public.get_room_by_code(p_room_id text)
returns table (
  room_id text,
  owner_id uuid,
  owner_name text,
  discipline text,
  discipline_key text,
  lesson_number integer,
  scheduled_at_ms bigint,
  scheduled_at_iso timestamptz,
  status text
)
language sql
security definer
set search_path = public
stable
as $$
  select
    r.room_id,
    r.owner_id,
    r.owner_name,
    r.discipline,
    r.discipline_key,
    r.lesson_number,
    r.scheduled_at_ms,
    r.scheduled_at_iso,
    r.status
  from public.rooms r
  where r.room_id = upper(trim(p_room_id))
  limit 1;
$$;

revoke all on function public.get_room_by_code(text) from public;
grant execute on function public.get_room_by_code(text) to authenticated;

-- Registrar / atualizar presença automaticamente sem duplicar nomes e preservando maior tempo
create or replace function public.upsert_student_attendance(
  p_room_id text,
  p_student_name text,
  p_total_seconds integer,
  p_joined_at_ms bigint,
  p_last_seen_at_ms bigint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_clean_name text := left(coalesce(nullif(trim(p_student_name), ''), 'Aluno'), 80);
  v_safe_seconds integer := greatest(0, least(86400, coalesce(p_total_seconds, 0)));
  v_joined bigint := greatest(1, coalesce(p_joined_at_ms, (extract(epoch from now()) * 1000)::bigint));
  v_last bigint := greatest(v_joined, coalesce(p_last_seen_at_ms, v_joined));
  v_id text;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado.';
  end if;

  select * into v_room
  from public.rooms
  where room_id = upper(trim(p_room_id));

  if not found then
    raise exception 'Sala não encontrada.';
  end if;

  -- Professor nunca entra na própria lista de alunos
  if v_room.owner_id = v_uid then
    return;
  end if;

  v_id := v_room.room_id || '__' || v_uid::text;

  insert into public.attendance (
    id,
    room_id,
    teacher_id,
    teacher_name,
    student_id,
    student_name,
    discipline,
    discipline_key,
    lesson_number,
    scheduled_at_ms,
    total_seconds,
    total_minutes,
    present,
    seen_by_student,
    joined_at_ms,
    last_seen_at_ms,
    created_at,
    updated_at
  )
  values (
    v_id,
    v_room.room_id,
    v_room.owner_id,
    v_room.owner_name,
    v_uid,
    v_clean_name,
    v_room.discipline,
    v_room.discipline_key,
    v_room.lesson_number,
    v_room.scheduled_at_ms,
    v_safe_seconds,
    floor(v_safe_seconds / 60.0)::integer,
    v_safe_seconds >= 600,
    false,
    v_joined,
    v_last,
    now(),
    now()
  )
  on conflict (room_id, student_id) do update
  set
    student_name = v_clean_name,
    total_seconds = greatest(public.attendance.total_seconds, excluded.total_seconds),
    total_minutes = floor(greatest(public.attendance.total_seconds, excluded.total_seconds) / 60.0)::integer,
    present = greatest(public.attendance.total_seconds, excluded.total_seconds) >= 600,
    joined_at_ms = least(public.attendance.joined_at_ms, excluded.joined_at_ms),
    last_seen_at_ms = greatest(public.attendance.last_seen_at_ms, excluded.last_seen_at_ms),
    updated_at = now();
end;
$$;

revoke all on function public.upsert_student_attendance(text, text, integer, bigint, bigint) from public;
grant execute on function public.upsert_student_attendance(text, text, integer, bigint, bigint) to authenticated;

-- Aluno marca apenas a própria notificação de presença como vista
create or replace function public.mark_attendance_seen(p_attendance_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado.';
  end if;

  update public.attendance
  set seen_by_student = true,
      updated_at = now()
  where id = p_attendance_id
    and student_id = auth.uid();
end;
$$;

revoke all on function public.mark_attendance_seen(text) from public;
grant execute on function public.mark_attendance_seen(text) to authenticated;
