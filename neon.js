'use strict';

// Conversa com o Neon: login por código no e-mail (Neon Auth) e dados (Data API, padrão PostgREST).
// Não há chave aqui: quem protege os dados são o login e as regras de banco/schema.sql.
function criarBanco(urlLogin, urlDados) {
    let token = null;   // JWT curto (uns 15 min); a sessão de verdade fica num cookie que o JavaScript não lê
    let vence = 0;

    async function login(caminho, corpo) {
        const r = await fetch(urlLogin + caminho, {
            method: corpo ? 'POST' : 'GET',
            credentials: 'include',
            headers: corpo ? { 'Content-Type': 'application/json' } : {},
            body: corpo && JSON.stringify(corpo),
            signal: AbortSignal.timeout(20000)
        });
        const dados = await r.json().catch(() => null);
        if (!r.ok) throw Object.assign(new Error(dados?.message || `erro ${r.status}`), { status: r.status, codigo: dados?.code });
        return dados;
    }

    function guardar(novo) {
        token = novo;
        vence = novo ? JSON.parse(atob(novo.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 : 0;
    }

    let renovando = null;
    async function credencial() {
        if (token && vence - Date.now() > 60000) return token;
        renovando ??= login('/token').then((r) => guardar(r.token)).finally(() => { renovando = null; });
        await renovando;
        return token;
    }

    // Uma consulta: banco.de('tarefas').ler('*').ordem('ordem'). Devolve { data, error }, nunca lança erro.
    function de(tabela) {
        const busca = new URLSearchParams();
        const cabecalhos = {};
        let metodo = 'GET', corpo, unico = false;
        const passo = (acao) => (...a) => { acao(...a); return consulta; };
        const consulta = {
            ler: passo((colunas) => busca.set('select', colunas.replaceAll(' ', ''))),
            ordem: passo((coluna) => busca.set('order', coluna + '.asc')),
            igual: passo((coluna, valor) => busca.set(coluna, 'eq.' + valor)),
            primeiro: passo(() => { unico = true; busca.set('limit', '1'); }),
            criar: passo((linha, seExistir) => {
                metodo = 'POST'; corpo = linha;
                if (seExistir === 'ignorar') cabecalhos.Prefer = 'resolution=ignore-duplicates';
            }),
            mudar: passo((dados) => { metodo = 'PATCH'; corpo = dados; }),
            apagar: passo(() => { metodo = 'DELETE'; }),
            then: (ok, falha) => enviar().then(ok, falha)
        };
        async function enviar() {
            try {
                const r = await fetch(`${urlDados}/${tabela}?${busca}`, {
                    method: metodo,
                    headers: { ...cabecalhos, Authorization: 'Bearer ' + await credencial(), ...(corpo && { 'Content-Type': 'application/json' }) },
                    body: corpo && JSON.stringify(corpo),
                    signal: AbortSignal.timeout(20000)
                });
                const texto = await r.text();
                const data = texto ? JSON.parse(texto) : null;
                if (!r.ok) throw Object.assign(new Error(data?.message || `erro ${r.status}`), { status: r.status });
                return { data: unico ? data[0] ?? null : data, error: null };
            } catch (error) {
                return { data: null, error };
            }
        }
        return consulta;
    }

    return {
        de,
        // Quem está logado, ou null. Lança erro se não houver conexão.
        usuario: async () => (await login('/get-session'))?.user ?? null,
        pedirCodigo: (email) => login('/email-otp/send-verification-otp', { email, type: 'sign-in' }),
        entrar: async (email, codigo) => (await login('/sign-in/email-otp', { email, otp: codigo })).user,
        sair: async () => { await login('/sign-out', {}); guardar(null); }
    };
}
