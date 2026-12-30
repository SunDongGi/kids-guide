(() => {
  const real = window.fetch.bind(window);
  const KEY = 'kids-guide-records';
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const empty = () => ({ settings: { region: '', allergens: [], otherAllergens: '' }, checklist: {}, notes: {}, customCards: [], overrides: {}, hiddenIds: [], hiddenPlaces: [], saved: [], spots: [] });
  window.fetch = async (url, options = {}) => {
    if (url === '/api/data') {
      const data = await (await real('data.json')).json();
      let records = empty();
      try { records = { ...records, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
      return reply({ ...data, records, version: 'local', broken: false, images: [], thumbs: {} });
    }
    if (url === '/api/records' && options.method === 'PUT') {
      try { localStorage.setItem(KEY, JSON.stringify(JSON.parse(options.body).records)); } catch { return reply({ error: '이 브라우저에는 저장할 수 없어요.' }, 500); }
      return reply({ version: 'local' });
    }
    if (url === '/api/events') return reply({ events: (await (await real('data.json')).json()).events });
    return reply({ error: '보기 버전에서는 지원하지 않아요.' }, 404);
  };
})();
