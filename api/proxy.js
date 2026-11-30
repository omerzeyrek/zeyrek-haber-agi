const FEEDS = {
  spor: [
    { name: 'TRT Haber Spor', url: 'https://www.trthaber.com/spor_articles.rss' },
    { name: 'BBC Türkçe', url: 'https://feeds.bbci.co.uk/turkce/rss.xml' }
  ],
  siyaset: [
    { name: 'TRT Haber Gündem', url: 'https://www.trthaber.com/gundem_articles.rss' },
    { name: 'BBC Türkçe', url: 'https://feeds.bbci.co.uk/turkce/rss.xml' }
  ],
  dunya: [
    { name: 'TRT Haber Dünya', url: 'https://www.trthaber.com/dunya_articles.rss' },
    { name: 'BBC Türkçe', url: 'https://feeds.bbci.co.uk/turkce/rss.xml' }
  ],
  ekonomi: [
    { name: 'TRT Haber Ekonomi', url: 'https://www.trthaber.com/ekonomi_articles.rss' },
    { name: 'BBC Türkçe', url: 'https://feeds.bbci.co.uk/turkce/rss.xml' }
  ],
  teknoloji: [
    { name: 'TRT Haber Bilim Teknoloji', url: 'https://www.trthaber.com/bilim_teknoloji_articles.rss' },
    { name: 'BBC Türkçe', url: 'https://feeds.bbci.co.uk/turkce/rss.xml' }
  ],
  magazin: [
    { name: 'TRT Haber Kültür Sanat', url: 'https://www.trthaber.com/kultur_sanat_articles.rss' },
    { name: 'TRT Haber Yaşam', url: 'https://www.trthaber.com/yasam_articles.rss' }
  ]
};

function decodeXml(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRss(xml, fallbackSource) {
  const items = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];

  for (const block of itemMatches) {
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch = block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i);
    const dateMatch = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);

    const title = decodeXml(titleMatch ? titleMatch[1] : '');
    const link = decodeXml(linkMatch ? linkMatch[1] : '');
    const summary = decodeXml(descMatch ? descMatch[1] : '');
    const pubDate = dateMatch ? dateMatch[1].trim() : '';

    if (title.length > 10 && /^https?:\/\//i.test(link)) {
      items.push({
        t: title,
        s: summary || 'Ayrıntılar için haber kaynağına gidin.',
        src: fallbackSource,
        l: link,
        pubDate
      });
    }
  }
  return items;
}

async function fetchWithTimeout(url, ms = 6000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ZeyrekHaberBot/1.0)',
        Accept: 'application/rss+xml, application/xml, text/xml, */*'
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(id);
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const { type = 'news', cat = 'spor' } = req.query || {};

    if (type === 'trends') {
      const token = process.env.X_BEARER_TOKEN;
      if (!token) {
        return res.status(200).json({
          ok: false,
          reason: 'X_BEARER_TOKEN tanımlı değil.',
          trends: []
        });
      }
      const woeid = process.env.X_WOEID || '23424969';
      const xRes = await fetch(`https://api.x.com/2/trends/by/woeid/${woeid}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!xRes.ok) {
        return res.status(200).json({
          ok: false,
          reason: `X API yanıt vermedi (${xRes.status}).`,
          trends: []
        });
      }
      const xData = await xRes.json();
      const list = (xData.data || []).slice(0, 10).map((t) => t.trend_name || t.name).filter(Boolean);
      return res.status(200).json({ ok: true, trends: list });
    }

    const sources = FEEDS[cat];
    if (!sources) {
      return res.status(400).json({ error: 'Geçersiz kategori', items: [] });
    }

    const results = await Promise.allSettled(
      sources.map(async (src) => {
        const xml = await fetchWithTimeout(src.url, 6000);
        return parseRss(xml, src.name);
      })
    );

    const allItems = [];
    for (const r of results) {
      if (r.status === 'fulfilled') {
        allItems.push(...r.value);
      }
    }

    return res.status(200).json({
      ok: allItems.length > 0,
      cat,
      items: allItems.slice(0, 10)
    });
  } catch (err) {
    return res.status(200).json({
      ok: false,
      error: err?.message || 'Bilinmeyen sunucu hatası',
      items: []
    });
  }
}
