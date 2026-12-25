-- Agenda: estrutura do banco com login e RLS.
-- Rode no Neon, com Auth e Data API ligados. Pode rodar mais de uma vez.

-- Só as contas desta lista podem guardar dados (veja o README).
create schema if not exists privado;
revoke all on schema privado from public;
create table if not exists privado.donos (user_id text primary key);

create table if not exists public.eventos (
    id         uuid primary key default gen_random_uuid(),
    user_id    text not null default auth.user_id() references privado.donos (user_id) on delete cascade,
    titulo     text not null check (char_length(titulo) between 1 and 200),
    detalhe    text check (char_length(detalhe) <= 1000),
    dia        date not null,
    hora       time,                                                  -- vazio = o dia todo
    cada       int not null default 60 check (cada between 15 and 720),  -- minutos entre um aviso e outro
    feito      boolean not null default false,                        -- feito = não avisa mais
    avisado_em timestamptz,
    criado_em  timestamptz not null default now()
);
create index if not exists eventos_dia_idx on public.eventos (dia) where not feito;

-- Aparelhos que recebem os avisos (inscrição do navegador).
create table if not exists public.aparelhos (
    endpoint   text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
    user_id    text not null default auth.user_id() references privado.donos (user_id) on delete cascade,
    p256dh     text not null,
    auth       text not null,
    criado_em  timestamptz not null default now()
);

-- Mudou o dia ou a hora: os avisos recomeçam.
create or replace function public.recomecar_avisos() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.avisado_em := null;
    return new;
end $$;
drop trigger if exists eventos_recomecar on public.eventos;
create trigger eventos_recomecar before update on public.eventos for each row
    when ((old.dia, old.hora, old.cada, old.feito) is distinct from (new.dia, new.hora, new.cada, new.feito))
    execute function public.recomecar_avisos();

-- Quem deve ser avisado agora. Já marca como avisado, para nunca repetir o mesmo aviso.
-- Começa às 7h (ou 2 horas antes, se o evento for cedo) e vai até a hora marcada, ou até o fim do dia.
create or replace function privado.avisar(p_agora timestamptz default now())
returns table (id uuid, user_id text, titulo text, detalhe text, hora text, faltam int)
language sql set search_path = '' as $$
    update public.eventos e set avisado_em = p_agora
    from (select p_agora at time zone 'America/Sao_Paulo' as l) a
    where not e.feito and e.dia = a.l::date
      and a.l >= least(e.dia + time '07:00', e.dia + coalesce(e.hora, time '23:59') - interval '2 hours')
      and (e.hora is null or a.l <= e.dia + e.hora + interval '2 minutes')
      and (e.avisado_em is null
           or e.avisado_em <= p_agora - make_interval(mins => e.cada) + interval '5 minutes'
           -- garante um último aviso nos 20 minutos finais
           or (e.avisado_em at time zone 'America/Sao_Paulo' < e.dia + e.hora - interval '20 minutes'
               and a.l >= e.dia + e.hora - interval '20 minutes'))
      and exists (select 1 from public.aparelhos p where p.user_id = e.user_id)
    returning e.id, e.user_id, e.titulo, e.detalhe, to_char(e.hora, 'HH24:MI'),
              ceil(extract(epoch from e.dia + e.hora - a.l) / 60)::int
$$;
revoke all on function privado.avisar(timestamptz) from public;

-- RLS: cada usuário logado só enxerga e altera os próprios dados. Visitantes: nada.
alter table public.eventos   enable row level security;
alter table public.aparelhos enable row level security;
revoke all on public.eventos, public.aparelhos from anonymous;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.eventos, public.aparelhos to authenticated;

drop policy if exists "dono do evento" on public.eventos;
create policy "dono do evento" on public.eventos for all to authenticated
    using ((select auth.user_id()) = user_id) with check ((select auth.user_id()) = user_id);
drop policy if exists "dono do aparelho" on public.aparelhos;
create policy "dono do aparelho" on public.aparelhos for all to authenticated
    using ((select auth.user_id()) = user_id) with check ((select auth.user_id()) = user_id);
