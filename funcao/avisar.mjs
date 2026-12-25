// Roda no Neon a cada 15 minutos e manda os avisos para os aparelhos, mesmo com o app fechado.
import pg from 'pg';
import webpush from 'web-push';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, idleTimeoutMillis: 5000 });
pool.on('error', (e) => console.error('conexão ociosa:', e.message));
webpush.setVapidDetails('https://anderssom.github.io/Agenda/', process.env.VAPID_PUBLICA, process.env.VAPID_PRIVADA);

const dizerFalta = (m) => m <= 0 ? 'é agora!' : m < 60 ? `faltam ${m} min` : `faltam ${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;

export default {
    async fetch(req) {
        // O Neon apaga os cabeçalhos X-Neon-* de quem vem de fora: com este, o pedido é mesmo do agendador.
        if (req.method !== 'POST' || !req.headers.get('x-neon-trigger-invocation-id')) return new Response('não', { status: 401 });
        const eventos = (await pool.query('select * from privado.avisar()')).rows;
        if (!eventos.length) return Response.json({ avisos: 0 });
        const aparelhos = (await pool.query('select * from public.aparelhos where user_id = any($1)', [eventos.map((e) => e.user_id)])).rows;
        const mortos = [], falhou = [];
        await Promise.all(eventos.map(async (e) => {
            const corpo = JSON.stringify({ id: e.id, titulo: e.titulo, texto: [e.hora ? `Hoje às ${e.hora}, ${dizerFalta(e.faltam)}` : 'Hoje', e.detalhe].filter(Boolean).join('\n') });
            const envios = await Promise.all(aparelhos.filter((a) => a.user_id === e.user_id).map((a) =>
                webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, corpo, { TTL: 900, urgency: 'high', timeout: 10000 })
                    .then(() => true, (err) => {
                        console.error('envio:', err.statusCode ?? err.message);
                        if (err.statusCode === 404 || err.statusCode === 410) mortos.push(a.endpoint);
                        return false;
                    })));
            if (!envios.includes(true)) falhou.push(e.id);   // não chegou a ninguém: tenta de novo na próxima
        }));
        if (mortos.length) await pool.query('delete from public.aparelhos where endpoint = any($1)', [mortos]);
        if (falhou.length) await pool.query('update public.eventos set avisado_em = null where id = any($1)', [falhou]);
        const r = { avisos: eventos.length - falhou.length, falharam: falhou.length, removidos: mortos.length };
        console.log(JSON.stringify(r));
        return Response.json(r);
    }
};
