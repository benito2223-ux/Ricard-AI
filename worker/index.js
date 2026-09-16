// Ricard AI — Proxy CORS pour l'API Z.AI (GLM)
// api.z.ai ne renvoie pas les headers CORS sur le preflight OPTIONS,
// ce qui bloque tout appel navigateur direct. Ce Worker relaie les
// requêtes en ajoutant les headers CORS manquants.
// La clé API transite en header Authorization, jamais stockée.

const ALLOWED_ORIGINS = [
  'https://ricard-ai.surge.sh',
  'http://localhost:8765',
  'http://127.0.0.1:8765',
];

// localhost sur n'importe quel port (dev)
const LOCAL_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function corsHeaders(origin) {
  if (!ALLOWED_ORIGINS.includes(origin) && !LOCAL_RE.test(origin)) return null;
  return { ...CORS_HEADERS, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
}

const CORS_HEADERS = {
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin);

    // Preflight — toujours accepté, y compris pour une origine non autorisée : le préflight ne
    // donne accès à rien, il déclare seulement ce qui est permis. Le contrôle réel se fait sur la
    // requête POST ci-dessous, qui peut ainsi répondre un 403 *lisible* par le navigateur.
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: cors || { ...CORS_HEADERS, 'Access-Control-Allow-Origin': origin || '*', Vary: 'Origin' },
      });
    }
    if (!cors) {
      // Renvoyer les en-têtes CORS même sur un refus : sans eux, le navigateur bloque la réponse
      // et l'app ne voit qu'un « TypeError: Failed to fetch » opaque, impossible à diagnostiquer.
      // Aucun risque : la requête vers Z.AI n'est pas effectuée, on ne divulgue rien.
      return new Response(JSON.stringify({
        error: {
          code: 'ORIGIN_REFUSEE',
          message: `Origine « ${origin || '(absente)'} » non autorisée. Utilisez https://ricard-ai.surge.sh `
                 + `(le HTTP simple est refusé : la clé API ne doit pas transiter en clair).`,
        },
      }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin || '*' },
      });
    }

    // ── Route /search : actualités web relayées (accès web pour l'app, sans clé) ──
    // Les moteurs classiques (DDG, Bing HTML, Mojeek) Challenge ou servent du contenu
    // bidon aux IP datacenter. Les flux RSS, conçus pour les machines, passent et
    // renvoient des résultats pertinents : Bing News RSS + Google News RSS.
    const incoming = new URL(request.url);
    if (incoming.pathname === '/search') {
      const q = incoming.searchParams.get('q') || '';
      const jsonResp = (payload, engine) => new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          ...cors, 'Content-Type': 'application/json',
          'X-Search-Engine': engine,
          'Access-Control-Expose-Headers': 'X-Search-Engine',
        },
      });
      if (!q.trim()) return jsonResp([], 'none');
      const decode = s => String(s)
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, ' ')
        .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n));
      const clean = s => decode(String(s).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', 'Accept-Language': 'fr-FR,fr;q=0.9' };
      const parseItems = xml => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(m => {
        const it = m[1];
        const pick = t => { const x = it.match(new RegExp('<' + t + '>([\\s\\S]*?)</' + t + '>', 'i')); return x ? x[1] : ''; };
        return {
          title: clean(pick('title')),
          link: clean(pick('link')),
          snippet: clean(pick('description')),
          pubDate: clean(pick('pubDate')),
        };
      });
      // Bing News : lien apiclick.aspx?...url=https%3a%2f%2f... → décoder la vraie URL
      const unwrapBingNews = link => {
        try {
          const m = link.match(/[?&]url=([^&]+)/);
          if (m) { const dec = decodeURIComponent(m[1]); if (dec.startsWith('http')) return dec; }
        } catch {}
        return link;
      };

      try {
        const results = [];
        const seen = new Set();
        const add = (title, url, snippet) => {
          const key = clean(title).toLowerCase().slice(0, 60);
          if (!title || !url || seen.has(key)) return;
          seen.add(key);
          results.push({ title, url, snippet });
        };
        try {
          const r = await fetch('https://www.bing.com/news/search?q=' + encodeURIComponent(q) + '&format=RSS&setmkt=fr-FR', { headers: UA });
          if (r.ok) {
            for (const it of parseItems(await r.text())) {
              add(it.title, unwrapBingNews(decode(it.link)), (it.pubDate ? it.pubDate + ' — ' : '') + it.snippet);
              if (results.length >= 5) break;
            }
          }
        } catch {}
        try {
          const r = await fetch('https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=fr&gl=FR&ceid=FR:fr', { headers: UA });
          if (r.ok) {
            for (const it of parseItems(await r.text())) {
              add(it.title, decode(it.link), (it.pubDate ? it.pubDate + ' — ' : '') + it.snippet);
              if (results.length >= 6) break;
            }
          }
        } catch {}
        return jsonResp(results, results.length ? 'bing-news+gnews' : 'none');
      } catch (e) {
        return new Response(JSON.stringify({ error: e.message }), { status: 502, headers: { ...cors, 'Content-Type': 'application/json' } });
      }
    }

    // Relayage vers api.z.ai : /zai/api/paas/v4/... → https://api.z.ai/api/paas/v4/...
    const upstream = 'https://api.z.ai' + incoming.pathname.replace(/^\/zai/, '') + incoming.search;

    const headers = new Headers();
    headers.set('Authorization', request.headers.get('Authorization') || '');
    headers.set('Content-Type', request.headers.get('Content-Type') || 'application/json');

    const init = {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
    };

    const resp = await fetch(upstream, init);

    // Retourne la réponse avec les headers CORS ajoutés (streaming préservé)
    const outHeaders = new Headers(resp.headers);
    Object.entries(cors).forEach(([k, v]) => outHeaders.set(k, v));
    return new Response(resp.body, { status: resp.status, headers: outHeaders });
  },
};
