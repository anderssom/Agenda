'use strict';

// Endereços do projeto no Neon. Se trocar de projeto, atualize também o CSP do index.html.
const banco = criarBanco(
    'https://ep-broad-sound-bmwvbfuu.neonauth.c-18.us-east-1.aws.neon.tech/neondb/auth',
    'https://ep-broad-sound-bmwvbfuu.apirest.c-18.us-east-1.aws.neon.tech/neondb/rest/v1'
);
const CHAVE_AVISOS = 'BMbicVv1N75V0Yn2a3AKwWpJn75aT8fTsCVMPahP45hP5PkhPmOtZIJcJ8-Sg-JVYxIpzKBXPY0Ob1lNEVjeDzA';   // pública; a privada fica só na função do Neon

let usuario = null;
let eventos = [];
let carregado = false;  // nunca grava nada se o carregamento falhou
let erroCarga = false;
let editando = null;    // id do compromisso no formulário, ou null para criar
let verAntigos = false;
let concluir = new URLSearchParams(location.search).get('feito');   // veio do botão "Feito" do aviso
if (concluir) history.replaceState(null, '', location.pathname);

// ---------- utilidades ----------

const $ = (id) => document.getElementById(id);

// Cria elementos sem innerHTML: texto do usuário vira sempre texto, nunca HTML.
function el(tag, attrs = {}, ...filhos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...filhos.flat().filter((f) => f !== null && f !== undefined && f !== false));
    return e;
}
const icone = (classes) => el('i', { class: classes, 'aria-hidden': 'true' });
const botaoIcone = (rotulo, classes, acao, extra = 'hover:text-white') =>
    el('button', { type: 'button', title: rotulo, 'aria-label': rotulo, onclick: acao, class: `text-slate-400 ${extra} p-2 transition` }, icone(classes));

// Hoje no fuso daqui, como AAAA-MM-DD
const diaDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function dizerDia(dia) {
    const d = new Date(dia + 'T00:00'), hoje = new Date();
    const dias = Math.round((d - new Date(hoje).setHours(0, 0, 0, 0)) / 86400000);
    const data = d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: d.getFullYear() === hoje.getFullYear() ? undefined : 'numeric' });
    return dias === 0 ? 'Hoje' : dias === 1 ? `Amanhã, ${data}` : dias > 1 ? `${data} (em ${dias} dias)` : data;
}
const passou = (e) => new Date(`${e.dia}T${e.hora ?? '23:59:59'}`) < new Date();

function mostrarStatus(texto, tipo, clicavel = false) {
    const s = $('sync-status');
    s.textContent = texto;
    s.className = 'text-[10px] font-medium text-left ' + { ok: 'text-emerald-400', aviso: 'text-amber-400', erro: 'text-rose-400 underline' }[tipo];
    s.disabled = !clicavel;
}

// ---------- gravação em fila ----------

let fila = Promise.resolve();
let pendentes = 0;

// As gravações vão uma de cada vez, na ordem em que aconteceram.
function gravar(descricao, operacao) {
    pendentes++;
    mostrarStatus('● Salvando...', 'aviso');
    fila = fila.then(async () => {
        try {
            const { error } = await operacao();
            if (error) throw error;
            if (--pendentes === 0 && carregado) mostrarStatus('● Sincronizado', 'ok');
        } catch (err) {
            pendentes--;
            carregado = false;   // a tela já não bate com o banco: trava até recarregar
            console.error(`Erro ao ${descricao}:`, err);
            mostrarStatus(`● Não consegui ${descricao}. Toque para recarregar`, 'erro', true);
        }
    });
    return fila;
}

function exigirCarregado() {
    if (carregado) return true;
    mostrarStatus('● Sem conexão com os dados. Toque para tentar de novo', 'erro', true);
    return false;
}

// ---------- carregamento ----------

async function carregar() {
    const dono = usuario?.id;
    if (!dono) return;
    carregado = false;
    erroCarga = false;
    mostrarStatus('● Conectando...', 'aviso');
    try {
        const { data, error } = await banco.de('eventos').ler('*').ordem('dia');
        if (error) throw error;
        if (usuario?.id !== dono) return;
        eventos = data;
        carregado = true;
        mostrarStatus('● Sincronizado', 'ok');
        if (concluir) { const e = eventos.find((x) => x.id === concluir); concluir = null; if (e && !e.feito) mudar(e, { feito: true }, 'concluir'); }
        verAvisos();
    } catch (err) {
        if (err.status === 401) return aplicarUsuario(null);   // a sessão venceu
        console.error('Erro ao carregar:', err);
        erroCarga = true;
        mostrarStatus('● Erro de conexão. Toque para tentar de novo', 'erro', true);
    }
    renderizar();
}

// ---------- renderização ----------

function renderizar() {
    if (!carregado) {
        $('lista').replaceChildren(el('p', { class: 'py-8 text-center text-sm text-slate-400' },
            erroCarga ? 'Não foi possível carregar a agenda. Toque no aviso do topo para tentar de novo.' : 'Carregando...'));
        return;
    }
    const ordem = [...eventos].sort((a, b) => (a.dia + (a.hora ?? '')).localeCompare(b.dia + (b.hora ?? '')));
    const vindo = ordem.filter((e) => !e.feito && !passou(e)), antigos = ordem.filter((e) => e.feito || passou(e)).reverse();
    const dias = [...new Set(vindo.map((e) => e.dia))];
    $('lista').replaceChildren(
        ...(vindo.length ? dias.map((dia) => el('section', {},
            el('h2', { class: `text-sm font-semibold mb-2 first-letter:uppercase ${dia === diaDe(new Date()) ? 'text-amber-400' : 'text-slate-300'}` }, dizerDia(dia)),
            el('div', { class: 'space-y-2' }, vindo.filter((e) => e.dia === dia).map(linha))))
            : [el('p', { class: 'py-8 text-center text-sm text-slate-400' }, 'Nenhum compromisso marcado.')]),
        antigos.length ? el('section', {},
            el('button', { type: 'button', 'aria-expanded': String(verAntigos), class: 'text-sm text-slate-400 hover:text-slate-200 py-2', onclick: () => { verAntigos = !verAntigos; renderizar(); } },
                icone(`fa-solid fa-chevron-${verAntigos ? 'down' : 'right'} mr-2 text-xs`), `Anteriores (${antigos.length})`),
            verAntigos && el('div', { class: 'space-y-2 mt-1' }, antigos.map(linha))) : ''
    );
}

function linha(e) {
    const velho = e.feito || passou(e);
    return el('article', { class: `flex items-start gap-3 bg-slate-900 border rounded-xl p-4 ${editando === e.id ? 'border-emerald-600' : 'border-slate-800'} ${velho ? 'opacity-70' : ''}` },
        el('input', { type: 'checkbox', class: 'marca mt-1 !h-5 !w-5', checked: e.feito, 'aria-label': `Feito: ${e.titulo}`, title: 'Feito (para os avisos)', onchange: () => mudar(e, { feito: !e.feito }, 'concluir') }),
        el('div', { class: 'min-w-0 flex-1' },
            el('p', { class: `font-medium break-words ${e.feito ? 'line-through text-slate-400' : ''}` }, e.titulo),
            el('p', { class: 'text-sm text-indigo-300 mt-0.5' }, (velho ? dizerDia(e.dia) + ', ' : '') + (e.hora ? 'às ' + e.hora.slice(0, 5) : 'o dia todo')),
            e.detalhe && el('p', { class: 'text-sm text-slate-400 mt-1 break-words whitespace-pre-line' }, e.detalhe)),
        el('div', { class: 'flex shrink-0' },
            botaoIcone(`Editar ${e.titulo}`, 'fa-solid fa-pen', () => editar(e)),
            botaoIcone(`Excluir ${e.titulo}`, 'fa-solid fa-trash', () => excluir(e), 'hover:text-red-400')));
}

// ---------- compromissos ----------

function mudar(e, dados, descricao) {
    if (!exigirCarregado()) return renderizar();
    Object.assign(e, dados);
    renderizar();
    gravar(descricao, () => banco.de('eventos').mudar(dados).igual('id', e.id));
}

function excluir(e) {
    if (!exigirCarregado() || !confirm(`Excluir "${e.titulo}"?`)) return;
    eventos = eventos.filter((x) => x !== e);
    if (editando === e.id) limparFormulario();
    renderizar();
    gravar('excluir o compromisso', () => banco.de('eventos').apagar().igual('id', e.id));
}

function editar(e) {
    editando = e.id;
    $('ev-titulo').value = e.titulo;
    $('ev-dia').value = e.dia;
    $('ev-hora').value = e.hora?.slice(0, 5) ?? '';
    $('ev-detalhe').value = e.detalhe ?? '';
    $('ev-cada').value = String(e.cada);
    $('form-titulo').textContent = 'Editar compromisso';
    $('btn-salvar').textContent = 'Salvar';
    $('btn-cancelar').classList.remove('hidden');
    explicar();
    renderizar();
    $('form-evento').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function limparFormulario() {
    editando = null;
    $('form-evento').reset();
    $('form-titulo').textContent = 'Novo compromisso';
    $('btn-salvar').textContent = 'Agendar';
    $('btn-cancelar').classList.add('hidden');
    explicar();
}

function explicar() {
    const h = $('ev-hora').value, cedo = h && h < '09:00';
    $('ev-explica').textContent = `Os avisos começam ${cedo ? '2 horas antes' : 'às 7h do dia'} e vão até ${h ? 'as ' + h : 'o fim do dia'}, ou até você marcar como feito.`;
}

function salvar(ev) {
    ev.preventDefault();
    if (!exigirCarregado()) return;
    const dados = {
        titulo: $('ev-titulo').value.trim(), dia: $('ev-dia').value, hora: $('ev-hora').value || null,
        detalhe: $('ev-detalhe').value.trim() || null, cada: +$('ev-cada').value
    };
    if (!dados.titulo) return;
    const e = eventos.find((x) => x.id === editando);
    if (passou(dados) && (!e || e.dia !== dados.dia || (e.hora?.slice(0, 5) ?? null) !== dados.hora)
        && !confirm('Esse dia e hora já passaram, então não haverá avisos. Salvar assim mesmo?')) return;
    limparFormulario();
    if (e) return mudar(e, dados, 'salvar o compromisso');
    const novo = { id: crypto.randomUUID(), feito: false, ...dados };
    eventos.push(novo);
    renderizar();
    gravar('criar o compromisso', () => banco.de('eventos').criar(novo));
}

// ---------- avisos ----------

const podeAvisar = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const iphone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Mostra o cartão se este aparelho ainda não recebe avisos. Se já recebe, confere a inscrição.
async function verAvisos() {
    const recado = (texto, botao) => {
        $('cartao-avisos').classList.toggle('hidden', !texto);
        $('avisos-texto').textContent = texto;
        $('btn-avisos').classList.toggle('hidden', !botao);
    };
    if (!podeAvisar) return recado(iphone
        ? 'Para receber avisos no iPhone: toque em Compartilhar, depois em "Adicionar à Tela de Início", e abra a Agenda por lá.'
        : 'Este navegador não recebe avisos. Abra a Agenda no Chrome.', false);
    if (Notification.permission === 'denied') return recado('Os avisos estão bloqueados. Libere as notificações da Agenda nas configurações do navegador e abra o app de novo.', false);
    if (Notification.permission === 'default') return recado('Este aparelho ainda não recebe os avisos dos compromissos.', true);
    try {
        await inscrever();
        recado('', false);
    } catch (err) {
        console.error('Erro ao ligar os avisos:', err);
        recado('Não consegui ligar os avisos neste aparelho. Toque para tentar de novo.', true);
    }
}

async function inscrever() {
    const { pushManager } = await navigator.serviceWorker.ready;
    const i = await pushManager.getSubscription()
        ?? await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: CHAVE_AVISOS });
    const { endpoint, keys } = i.toJSON();
    const { error } = await banco.de('aparelhos').criar({ endpoint, p256dh: keys.p256dh, auth: keys.auth }, 'ignorar');
    if (error) throw error;
}

async function ligarAvisos() {
    $('btn-avisos').disabled = true;
    const antes = Notification.permission;
    await Notification.requestPermission();
    await verAvisos();
    $('btn-avisos').disabled = false;
    if (antes !== 'granted' && $('cartao-avisos').classList.contains('hidden')) {
        (await navigator.serviceWorker.ready).showNotification('Avisos ligados', { body: 'É assim que a Agenda vai avisar você.', icon: 'assets/icone-192.png', tag: 'agenda' });
    }
}

async function desligarAvisos() {
    const i = podeAvisar && await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (!i) return;
    const { error } = await banco.de('aparelhos').apagar().igual('endpoint', i.endpoint);
    if (error) throw error;
    await i.unsubscribe();
}

// ---------- login ----------

async function pedirCodigo(e) {
    e.preventDefault();
    const msg = $('login-msg');
    msg.textContent = 'Enviando...';
    try {
        await banco.pedirCodigo($('login-email').value.trim());
        msg.textContent = 'Pronto! Digite abaixo o código enviado para o seu e-mail.';
        $('form-codigo').classList.remove('hidden');
        $('login-codigo').focus();
    } catch (err) {
        msg.textContent = err.status === 429 ? 'Muitos pedidos. Espere um minuto e tente de novo.' : 'Não foi possível enviar: ' + err.message;
    }
}

async function entrarComCodigo(e) {
    e.preventDefault();
    try {
        aplicarUsuario(await banco.entrar($('login-email').value.trim(), $('login-codigo').value.trim()));
        $('form-codigo').reset();
        $('form-codigo').classList.add('hidden');
        $('login-msg').textContent = '';
    } catch (err) {
        $('login-msg').textContent = err.status ? 'Código inválido ou expirado.' : 'Sem conexão. Tente de novo.';
    }
}

async function sair() {
    if (!confirm('Sair? Este aparelho deixa de receber os avisos.')) return;
    try { await desligarAvisos(); await banco.sair(); aplicarUsuario(null); } catch { mostrarStatus('● Sem conexão: não consegui sair', 'erro'); }
}

// Descobre quem está logado. Sem conexão, mostra o app travado em vez de pedir login à toa.
async function iniciar() {
    if (usuario) return carregar();
    mostrarTela(true);   // o banco pode levar alguns segundos para acordar
    erroCarga = false;
    mostrarStatus('● Conectando...', 'aviso');
    renderizar();
    try {
        aplicarUsuario(await banco.usuario());
    } catch (err) {
        console.error('Erro ao verificar o login:', err);
        mostrarTela(true);
        erroCarga = true;
        mostrarStatus('● Sem conexão. Toque para tentar de novo', 'erro', true);
        renderizar();
    }
}

function mostrarTela(dentro) {
    for (const [id, mostrar] of [['tela-login', !dentro], ['app', dentro]]) {
        $(id).classList.toggle('hidden', !mostrar);
        $(id).classList.toggle('flex', mostrar);
    }
}

function aplicarUsuario(novo) {
    const mudou = novo?.id !== usuario?.id;
    usuario = novo;
    mostrarTela(!!usuario);
    if (!mudou) return;
    eventos = []; carregado = false;
    limparFormulario();
    renderizar();
    carregar();
}

// ---------- ligações ----------

$('form-evento').addEventListener('submit', salvar);
$('ev-hora').addEventListener('input', explicar);
$('btn-cancelar').addEventListener('click', () => { limparFormulario(); renderizar(); });
$('btn-avisos').addEventListener('click', ligarAvisos);
$('form-login').addEventListener('submit', pedirCodigo);
$('form-codigo').addEventListener('submit', entrarComCodigo);
$('btn-sair').addEventListener('click', sair);
$('sync-status').addEventListener('click', iniciar);

// Ao voltar para o app, busca o que mudou em outros aparelhos.
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && carregado && pendentes === 0 && !editando) carregar();
});

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(console.error);
    navigator.serviceWorker.addEventListener('message', (m) => {   // botão "Feito" do aviso, com o app aberto
        const e = eventos.find((x) => x.id === m.data?.feito);
        if (e && !e.feito) mudar(e, { feito: true }, 'concluir');
    });
}

explicar();
iniciar();
