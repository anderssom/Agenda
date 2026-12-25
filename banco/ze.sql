-- Opcional: deixa o robô Zé marcar compromissos. A chave dele só cria: não lê, não muda e não apaga.
-- Para registrar uma chave (guarde só o hash):
--   insert into privado.ze select sha256(convert_to('CHAVE', 'UTF8')), user_id from privado.donos;
create table if not exists privado.ze (
    chave_hash bytea primary key,
    user_id    text not null references privado.donos (user_id) on delete cascade
);

-- p_quando: "2027-01-05" (o dia todo) ou data e hora em UTC, "2027-01-05T13:00:00.000Z"
create or replace function public.ze_criar(p_chave text, p_titulo text, p_quando text)
returns json language plpgsql security definer set search_path = '' as $$
declare
    dono text;
    l    timestamp;
begin
    select user_id into dono from privado.ze where chave_hash = sha256(convert_to(p_chave, 'UTF8'));
    if dono is null then raise exception 'chave recusada' using errcode = '42501'; end if;
    if char_length(trim(coalesce(p_titulo, ''))) not between 1 and 200 then raise exception 'nome invalido'; end if;
    if p_quando !~ '^\d{4}-\d\d-\d\d(T\d\d:\d\d:\d\d(\.\d+)?Z)?$' then raise exception 'faltou o dia'; end if;
    if (select count(*) from public.eventos where user_id = dono and criado_em > now() - interval '1 day') >= 100 then
        raise exception 'limite do dia atingido';
    end if;
    l := case when char_length(p_quando) = 10 then p_quando::timestamp
              else p_quando::timestamptz at time zone 'America/Sao_Paulo' end;
    insert into public.eventos (user_id, titulo, dia, hora)
    values (dono, trim(p_titulo), l::date, case when char_length(p_quando) > 10 then l::time end);
    return json_build_object('ok', true);
end $$;
revoke all on function public.ze_criar(text, text, text) from public;
grant usage on schema public to anonymous;
grant execute on function public.ze_criar(text, text, text) to anonymous;
