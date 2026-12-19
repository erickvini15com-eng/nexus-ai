-- ============================================================
-- NEXUS Intelligence Premium — estrutura inicial
-- Contas (Supabase Auth), dados por usuário e chaves de IA.
-- Rode no Supabase Dashboard → SQL Editor, ou via CLI:
--   supabase db push
-- ============================================================

-- ---------- perfis ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- dados do aplicativo por usuário ----------
-- Um registro por usuário com o estado do app (projetos, lançamentos,
-- relatórios e configurações) em JSON. A chave de IA do usuário NÃO
-- fica aqui.
create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------- chaves de IA dos usuários (BYOK) ----------
-- A chave é guardada CRIPTOGRAFADA pela Edge Function nexus-ai.
-- Nenhuma policy para anon/authenticated: o navegador nunca lê nem
-- escreve nesta tabela. Só a Edge Function (service_role) acessa.
create table if not exists public.ai_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('anthropic', 'openai', 'gemini', 'compat')),
  encrypted_key text not null,        -- base64(iv || ciphertext), AES-256-GCM
  key_hint text,                      -- ex.: '••••1234', para exibição
  model text,
  base_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

-- ---------- updated_at automático ----------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists user_data_set_updated_at on public.user_data;
create trigger user_data_set_updated_at
  before update on public.user_data
  for each row execute function public.set_updated_at();

drop trigger if exists ai_keys_set_updated_at on public.ai_keys;
create trigger ai_keys_set_updated_at
  before update on public.ai_keys
  for each row execute function public.set_updated_at();

-- ---------- perfil automático ao criar conta ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  insert into public.user_data (user_id, payload)
  values (new.id, '{}'::jsonb)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.user_data enable row level security;
alter table public.ai_keys enable row level security;

-- profiles: cada usuário só vê e edita o próprio perfil
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

-- user_data: cada usuário só acessa os próprios dados
drop policy if exists "user_data_select_own" on public.user_data;
create policy "user_data_select_own" on public.user_data
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "user_data_insert_own" on public.user_data;
create policy "user_data_insert_own" on public.user_data
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "user_data_update_own" on public.user_data;
create policy "user_data_update_own" on public.user_data
  for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "user_data_delete_own" on public.user_data;
create policy "user_data_delete_own" on public.user_data
  for delete to authenticated using (auth.uid() = user_id);

-- ai_keys: intencionalmente SEM policies para anon/authenticated.
-- Com RLS ativado e nenhuma policy, o acesso pelo navegador é negado.
-- Apenas a Edge Function nexus-ai (service_role) lê/escreve aqui.

-- ---------- permissões ----------
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.user_data to authenticated;
-- ai_keys: nenhum grant para anon/authenticated.
revoke all on public.ai_keys from anon, authenticated;
