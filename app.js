import { ALLERGENS, GROUPS, SOURCE, label, isFood, unconfirmed, hasAllergy } from './allergens.js';
import { CATEGORIES, TABS, PLACES, AREAS, areaCounts, distanceKm, filterOutings, goneOutings, searchUrls, parseVideo, videoUrls, videoQuery, VIDEO_SUFFIX, childFee, ageFits, yunaAge, instFields, mergeCards, filterCards, recommendable, forAge, seasonal, pickOfWeek, safeUrl } from './cards.js';

const $ = (s) => document.querySelector(s);
const TAB_LIST = [['home', '홈'], ['play', '놀이'], ['outing', '갈 곳'], ['food', '먹거리'], ['tips', '육아 정보']];
const AGES = ['0~2세', '3~4세', '5~7세', '8~10세', '11~12세'];
const MY_AGE = '3~4세';
const READY_AGES = ['0~2세', MY_AGE];
let age = MY_AGE;
const REACTIONS = [['', '아이 반응'], ['good', '좋아함'], ['soso', '보통'], ['bad', '싫어함']];

let base, records, version, broken, outings, outingsError, images, thumbs;
let sheet = null; // 열려 있는 상세 창 { type: 'card' | 'place', id }
let query = '';
let shownCount = 20;
let view = 'home';
let filter = {};

// 사용자가 쓴 글은 항상 textNode로 넣는다(innerHTML을 쓰지 않는다).
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false && x !== 0));
  return el;
}
const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
const say = (text) => {
  for (const el of document.querySelectorAll('.status')) el.textContent = text;
};
const select = (options, value, onchange, title) => {
  const el = h('select', { onchange: () => onchange(el.value), title }, options.map(([v, t]) => h('option', { value: v }, t)));
  el.value = value;
  return el;
};
const check = (text, checked, onchange) => h('label', { className: 'check' }, h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }), text);

let saving = Promise.resolve();
// 변경은 한 번에 하나씩 저장한다. 실패하면 화면을 저장된 상태로 되돌린다.
function change(mutate, redraw = true) {
  saving = saving.then(async () => {
    const next = structuredClone(records);
    mutate(next);
    try {
      const res = await fetch('/api/records', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ records: next, version }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      records = next;
      version = body.version;
      say('저장했어요.');
      if (redraw) render();
    } catch (e) {
      say(`저장하지 못했어요: ${e.message}`);
      render();
    }
  });
  return saving;
}
const setNote = (id, patch) => change((r) => { r.notes[id] = { ...r.notes[id], ...patch }; }, false);

const sources = (list) => (list || []).map((s) => h('p', { className: 'source' }, '출처: ', link(s.url, s.label), ` · 확인 ${s.checked}`));

const isTip = (card) => TABS.tips.includes(card.category);
const isPlay = (card) => TABS.play.includes(card.category);

const videoType = (card) => (isPlay(card) ? 'play' : isFood(card) ? card.category : null);
const openVideos = new Set();

function addVideo(cardId, video) {
  openVideos.add(cardId);
  return change((r) => {
    const note = r.notes[cardId] || {};
    const list = note.videos || [];
    if (list.some((v) => v.kind === video.kind && v.id === video.id)) return;
    r.notes[cardId] = { ...note, videos: [...list, video] };
  });
}

function videoSection(card) {
  const list = records.notes[card.id]?.videos || [];
  const input = h('input', { type: 'url', placeholder: '쇼츠·릴스 링크 붙여 넣기' });
  const add = () => {
    const video = parseVideo(input.value);
    if (!video) return say('유튜브나 인스타 영상 주소만 담을 수 있어요.');
    addVideo(card.id, video);
  };
  return h('details', { className: 'videos', open: openVideos.has(card.id), ontoggle: (e) => {
    const open = e.target.open;
    if (open === openVideos.has(card.id)) return;
    open ? openVideos.add(card.id) : openVideos.delete(card.id);
    render();
  } },
    h('summary', {}, `담은 영상 ${list.length}개`),
    openVideos.has(card.id) && list.map((v) => {
      const urls = videoUrls(v);
      return h('div', { className: 'video' },
        h('iframe', { src: urls.embed, title: `${card.title} 영상`, loading: 'lazy', className: v.kind, referrerPolicy: 'strict-origin-when-cross-origin', allow: 'encrypted-media; picture-in-picture; fullscreen', sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation' }),
        h('p', {}, link(urls.original, '원본 열기')),
        h('textarea', { placeholder: '이 영상 메모', value: v.memo || '', onchange: (e) => change((r) => {
          const item = r.notes[card.id].videos.find((x) => x.kind === v.kind && x.id === v.id);
          item.memo = e.target.value;
        }, false) }),
        h('button', { onclick: () => change((r) => { r.notes[card.id].videos = r.notes[card.id].videos.filter((x) => !(x.kind === v.kind && x.id === v.id)); }) }, '영상 빼기'));
    }),
    h('div', { className: 'row' }, input, h('button', { onclick: add }, '담기')),
    isFood(card) && h('p', { className: 'warn' }, '영상 속 재료는 알레르기 거르기에 반영되지 않아요.'));
}

const newSearch = () => ({ type: 'play', cardId: '', name: '', area: '', place: '', text: '', query: '', results: null, error: '', loading: false });
let search = newSearch();

function openVideoSearch(card) {
  $('#sheet').close();
  sheet = null;
  openVideos.clear();
  search = { ...newSearch(), type: videoType(card), cardId: card.id, name: card.title };
  view = 'video'; filter = {}; say(''); render(); window.scrollTo(0, 0);
}

async function runSearch() {
  const parts = [search.name, search.type === 'play' && AREAS[search.area], search.type === 'play' && { in: '실내', out: '야외' }[search.place], search.text];
  const query = videoQuery(search.type, parts);
  search = { ...search, query, results: null, error: '', loading: true };
  render();
  const mine = search;
  let result;
  try { result = { results: (await getJson(`/api/videos?q=${encodeURIComponent(query)}`)).videos }; } catch (e) { result = { error: e.message }; }
  if (search !== mine) return;
  search = { ...search, ...result, loading: false };
  render();
}

function videoView(cards) {
  const set = (patch) => { search = { ...search, ...patch }; render(); };
  const targets = cards.filter((c) => videoType(c) === search.type);
  const names = [...new Set(targets.map((c) => c.title))];
  const target = targets.find((c) => c.id === search.cardId);
  const saved = records.notes[search.cardId]?.videos || [];
  return [
    h('h2', { className: 'title' }, '영상 찾기'),
    h('div', { className: 'filters' },
      select([['play', '놀이'], ['food', '음식'], ['snack', '간식']], search.type, (v) => { search = { ...newSearch(), type: v }; render(); }, '종류'),
      select([['', '카드 이름 선택 안 함'], ...names.map((n) => [n, n])], search.name, (v) => set({ name: v, cardId: targets.find((c) => c.title === v)?.id || search.cardId }), '카드 이름'),
      search.type === 'play' && [
        select([['', '모든 영역'], ...Object.entries(AREAS)], search.area, (v) => set({ area: v }), '영역'),
        select([['', '실내·실외'], ['in', '실내'], ['out', '실외']], search.place, (v) => set({ place: v }), '장소'),
      ]),
    h('div', { className: 'row' },
      h('input', { placeholder: '직접 입력', value: search.text, oninput: (e) => { search.text = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') runSearch(); } }),
      h('button', { onclick: runSearch }, '검색')),
    h('label', {}, '담을 카드', select([['', '카드를 고르세요'], ...targets.map((c) => [c.id, c.title])], search.cardId, (v) => set({ cardId: v }), '담을 카드')),
    h('p', { className: 'meta' }, `맞는 카드가 없으면 메뉴에서 카드를 먼저 추가하세요. 검색어 끝에는 "${VIDEO_SUFFIX[search.type]}"가 붙어요.`),
    h('p', { className: 'warn' }, '내용과 안전성은 걸러지지 않고 광고가 나올 수 있어요. 아이에게 보여주기 전에 먼저 보세요.', search.type !== 'play' && ' 영상 속 재료는 알레르기 거르기에 반영되지 않아요.'),
    search.loading && h('p', {}, '찾는 중…'),
    search.error && [
      h('p', { className: 'warn' }, search.error === 'NO_KEY' ? '앱 안에서 검색하려면 유튜브 API 키가 필요해요. README의 안내를 보세요.' : search.error),
      h('p', {}, link(`https://www.youtube.com/results?search_query=${encodeURIComponent(search.query)}`, '유튜브에서 새 창으로 검색'), ' 마음에 든 주소는 카드의 "담은 영상"에 붙여 넣으세요.'),
    ],
    search.results && h('p', { className: 'meta' }, `"${search.query}" 결과 ${search.results.length}개 (4분 이하 영상이며 쇼츠가 아닐 수 있어요)`),
    search.results && h('div', { className: 'results' }, search.results.map((v) => {
      const has = saved.some((x) => x.kind === 'youtube' && x.id === v.id);
      return h('article', { className: 'result' },
        v.thumb && h('img', { className: 'thumb', src: v.thumb, alt: '' }),
        h('h3', {}, v.title),
        h('p', { className: 'meta' }, v.channel),
        h('p', {}, link(videoUrls({ kind: 'youtube', id: v.id }).original, '유튜브에서 보기')),
        h('button', { disabled: !target || has, onclick: () => addVideo(target.id, { kind: 'youtube', id: v.id }) }, has ? '담았어요' : '카드에 담기'));
    })),
  ];
}

const PHOTO_HOST = 'https://umppa.seoul.go.kr/';
const TINTS = 6;
const tint = (id) => [...id].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS;

// 사진이 없는 장소와 카드는 직접 그린 그림을 쓴다.
// 기본 놀이·먹거리 카드는 직접 그린 그림이 있다(scripts/draw-cards.mjs).
const drawn = (item) => [...TABS.play, ...TABS.food, ...TABS.tips].includes(item.category) && !item.id.startsWith('my-');
const scene = (kind, id) => `scenes/${kind}-${tint(id) % 3}.svg`;
const EVENT_HOST = 'https://culture.seoul.go.kr/';
const thumbUrl = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

const FOOD_SOURCE_NOTE = '조리법과 보관 안내는 앱에서 작성했고, 아래 출처는 질식·알레르기 기준이에요.';

// 확인한 영상은 놀이 카드에만 쓴다. 먹거리는 영상 재료가 알레르기 거르기에 반영되지 않는다.
const checkedThumb = (item) => (TABS.play.includes(item.category) && thumbs[item.id]?.verified ? thumbs[item.id] : null);

// 순서: 직접 넣은 사진 → 담은 영상 → 확인한 영상(놀이) → 지점 사진 → 그림 → 색 칸.
function imageOf(item) {
  if (images.includes(item.id)) return `/images/${item.id}.jpg`;
  const video = records.notes[item.id]?.videos?.find((v) => v.kind === 'youtube');
  if (video) return thumbUrl(video.id);
  if (checkedThumb(item)) return thumbUrl(checkedThumb(item).id);
  if (drawn(item)) return `scenes/${item.id}.svg`;
  if (item.photo?.startsWith(PHOTO_HOST)) return item.photo;
  if (item.image?.startsWith(EVENT_HOST)) return item.image;
  if (item.theme) return scene(item.theme === 'forest' ? 'forest' : 'public', item.id);
  if (item.kind) return scene(item.kind, item.id);
  return TABS.inst.includes(item.category) ? scene(item.category, item.id) : '';
}
// 상세 창의 이미지가 어디서 왔는지 알려준다.
function imageNote(item, src) {
  const auto = checkedThumb(item);
  if (auto && src === thumbUrl(auto.id)) {
    return h('p', { className: 'meta' }, '이미지: ', link(videoUrls({ kind: 'youtube', id: auto.id }).original, '유튜브 영상'), ` (${auto.checked} 확인)`);
  }
  return src.startsWith('scenes/') ? h('p', { className: 'meta' }, '실제 사진이 아닌 그림이에요.') : null;
}
function shot(item, title, open) {
  const src = imageOf(item);
  const blank = () => h('span', { className: 'blank' }, title);
  const box = h('button', { type: 'button', className: `shot c${tint(item.id)}`, onclick: open, 'aria-label': `${title} 자세히` });
  box.append(src ? h('img', { src, className: src.startsWith('https://i.ytimg.com/') ? 'yt' : '', alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onerror: () => box.replaceChildren(blank()) }) : blank());
  return box;
}
function heart(id, title) {
  const on = (records.saved || []).includes(id);
  return h('button', { type: 'button', className: 'save', 'aria-pressed': String(on), 'aria-label': `${title} 저장`, onclick: () => change((r) => {
    const list = r.saved || [];
    r.saved = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }) }, on ? '♥' : '♡');
}
const badge = (text, kind = '') => h('span', { className: kind }, text);
function openSheet(type, id) {
  sheet = { type, id };
  openVideos.clear();
  say('');
  renderSheet();
}

function cardPin(card) {
  const open = () => openSheet('card', card.id);
  return h('article', { className: 'pin' },
    shot(card, card.title, open),
    heart(card.id, card.title),
    // 색 칸에 이름이 이미 크게 있으면 아래에 또 쓰지 않는다.
    h('h3', { className: imageOf(card) ? '' : 'sr' }, card.title),
    card.desc && h('p', {}, card.desc),
    h('div', { className: 'tags' },
      card.choking && badge('질식 주의', 'danger'),
      unconfirmed(card) && badge('알레르기 확인 안 됨', 'danger'),
      badge(CATEGORIES[card.category]),
      card.place && !TABS.inst.includes(card.category) && badge(PLACES[card.place]),
      card.months && badge(card.months), card.minutes ? badge(`${card.minutes}분`) : null,
      records.notes[card.id]?.tried && badge(isTip(card) ? '확인함' : '해봤어요', 'done')));
}
const pins = (list) => h('div', { className: 'pins' }, list);

function notePart(item, triedText) {
  const note = records.notes[item.id] || {};
  return {
    memo: [h('h4', {}, '메모'), h('textarea', { placeholder: TABS.tips.includes(item.category) ? '확인한 날짜나 할 일을 적어 두세요' : '유나 반응을 적어 두세요', value: note.memo || '', onchange: (e) => setNote(item.id, { memo: e.target.value }) })],
    actions: [
      h('button', { type: 'button', className: note.tried ? 'primary' : 'plain', 'aria-pressed': String(!!note.tried), onclick: () => change((r) => { r.notes[item.id] = { ...r.notes[item.id], tried: !note.tried }; }) }, note.tried ? `✓ ${triedText}` : triedText),
      select(REACTIONS, note.reaction || '', (v) => setNote(item.id, { reaction: v }), '아이 반응'),
    ],
  };
}
const moreMenu = (...buttons) => h('details', { className: 'menu-more' }, h('summary', { 'aria-label': '더 보기' }, '⋯'), h('div', {}, buttons));
const section = (title, ...body) => [h('h4', {}, title), body];

function cardDetail(card) {
  const note = records.notes[card.id] || {};
  const url = safeUrl(card.link);
  const noteUrl = safeUrl(note.link);
  const q = encodeURIComponent(`${records.settings.region} ${card.title}`.trim());
  const urls = searchUrls(card);
  const { memo, actions } = notePart(card, isTip(card) ? '확인했어요' : card.category === 'book' ? '읽어 봤어요' : '해봤어요');
  return [
    h('h3', {}, card.title),
    card.desc && h('p', {}, card.desc),
    h('div', { className: 'tags' }, badge(CATEGORIES[card.category]), card.areas?.map((a) => badge(AREAS[a])), card.place && !TABS.inst.includes(card.category) && badge(PLACES[card.place]), card.months && badge(card.months), card.minutes ? badge(`${card.minutes}분`) : null),
    card.choking && h('p', { className: 'choking' }, `질식 주의: ${card.choking}`),
    card.caution && h('p', { className: 'choking' }, `주의: ${card.caution}`),
    card.materials && section('준비물', h('p', {}, card.materials)),
    card.ingredients && section('재료', h('p', {}, card.ingredients)),
    card.allergens?.length ? h('p', {}, `알레르기 표시 대상: ${card.allergens.map(label).join(', ')}`) : null,
    unconfirmed(card) && h('p', { className: 'warn' }, '알레르기 확인 안 됨'),
    card.steps?.length ? section(isTip(card) ? '알아둘 점' : isFood(card) ? '만드는 순서' : card.category === 'toy' ? '놀아주는 방법' : '노는 방법', h('ol', {}, card.steps.map((s) => h('li', {}, s)))) : null,
    card.check && h('p', {}, `고를 때 확인할 점: ${card.check}`),
    isFood(card) && card.cut && section('자르는 법', h('p', {}, card.cut)),
    isFood(card) && card.storage && section('보관', h('p', {}, card.storage)),
    instFields(card.category).map(([k, t]) => card[k] && h('p', {}, `${t}: ${card[k]}`)),
    TABS.inst.includes(card.category) && h('p', {},
      link(`https://map.naver.com/p/search/${encodeURIComponent(card.address || `${records.settings.region} ${card.title}`.trim())}`, '지도 검색'), ' · ',
      link(`https://search.naver.com/search.naver?where=blog&query=${q}`, '블로그 검색')),
    url && h('p', {}, link(url, '상세 페이지 열기')),
    isFood(card) && card.sources?.length ? h('p', { className: 'meta' }, FOOD_SOURCE_NOTE) : null,
    sources(card.sources),
    isPlay(card) && h('p', { className: 'row' }, h('a', { className: 'plain', href: urls.video, target: '_blank', rel: 'noopener noreferrer' }, '유튜브에서 찾기'), h('a', { className: 'plain', href: urls.photo, target: '_blank', rel: 'noopener noreferrer' }, '사진 찾기')),
    videoType(card) && videoSection(card),
    memo,
    h('input', { type: 'url', placeholder: isTip(card) || (isPlay(card) && card.category !== 'toy') ? '참고 링크 (http, https)' : '제품 상세페이지 링크 (http, https)', value: note.link || '', onchange: (e) => {
      const v = e.target.value.trim();
      if (v && !safeUrl(v)) return say('링크는 http 또는 https 주소만 넣을 수 있어요.');
      change((r) => { r.notes[card.id] = { ...r.notes[card.id], link: v }; });
    } }),
    noteUrl && h('p', {}, link(noteUrl, '저장한 링크 열기')),
    card.category === 'toy' && h('input', { placeholder: '안전 확인 (선택, 예: KC 인증번호)', value: note.safety || '', onchange: (e) => setNote(card.id, { safety: e.target.value }) }),
    h('div', { className: 'row actions' }, isTip(card) ? actions[0] : actions, moreMenu(
      h('button', { type: 'button', onclick: () => openEditor(card, card.category) }, '수정'),
      h('button', { type: 'button', onclick: () => remove(card) }, '삭제'))),
  ];
}

function remove(card) {
  if (!confirm(card.custom ? `'${card.title}' 카드를 삭제할까요? 메모도 함께 지워져요.` : `기본 카드 '${card.title}'을(를) 화면에서 숨길까요?`)) return;
  change((r) => {
    if (card.custom) {
      r.customCards = r.customCards.filter((c) => c.id !== card.id);
      delete r.notes[card.id];
    } else r.hiddenIds.push(card.id);
  });
}

function openEditor(card, category) {
  const dialog = $('#editor');
  const data = card || { category, place: 'in', allergens: [] };
  const fields = {};
  const field = (key, text, el) => { fields[key] = el; return h('label', {}, text, el); };
  const input = (key, text, props = {}) => field(key, text, h('input', { value: data[key] ?? '', ...props }));
  const codes = new Set(data.allergens || []);
  const checked = h('input', { type: 'checkbox', checked: !!data.allergenChecked });
  const cat = data.category;
  const form = h('form', { onsubmit: (e) => {
    e.preventDefault();
    const out = {};
    for (const [k, el] of Object.entries(fields)) out[k] = el.value.trim();
    if (out.link && !safeUrl(out.link)) return alert('링크는 http 또는 https 주소만 넣을 수 있어요.');
    if (!out.title) return alert('이름을 적어 주세요.');
    if ('minutes' in out) out.minutes = Number(out.minutes) || 0;
    if (isFood({ category: cat })) Object.assign(out, { allergens: [...codes], allergenChecked: checked.checked });
    dialog.close();
    change((r) => {
      if (!card) r.customCards.push({ id: `my-${crypto.randomUUID()}`, category: cat, age, ...out });
      else if (card.custom) r.customCards = r.customCards.map((c) => (c.id === card.id ? { ...c, ...out } : c));
      else r.overrides[card.id] = { ...r.overrides[card.id], ...out };
    });
  } },
    h('h2', {}, `${CATEGORIES[cat]} ${card ? '수정' : '추가'}`),
    input('title', '이름', { required: true }),
    input('desc', '설명'),
    !TABS.inst.includes(cat) && !TABS.tips.includes(cat) && [
      field('place', '장소', select(Object.entries(PLACES), data.place || 'in', () => {})),
      input('minutes', '걸리는 시간(분)', { type: 'number', min: 0 }),
    ],
    isFood(data) && [
      input('ingredients', '재료'),
      input('choking', '질식 주의'),
      h('fieldset', {}, h('legend', {}, '들어 있는 알레르기 유발물질'),
        ALLERGENS.map(([c, t]) => check(t, codes.has(c), (v) => (v ? codes.add(c) : codes.delete(c))))),
      h('label', { className: 'check' }, checked, '재료와 알레르기를 확인했어요'),
    ],
    instFields(cat).map(([k, t]) => input(k, t)),
    input('link', ['play', 'brain', 'board'].includes(cat) ? '참고 링크' : '상세 페이지 링크', { type: 'url' }),
    h('div', { className: 'row' }, h('button', {}, '저장'), h('button', { type: 'button', onclick: () => dialog.close() }, '취소')));
  dialog.replaceChildren(form);
  dialog.showModal();
}

const todayText = () => new Date().toLocaleDateString('sv-SE');
const fee = (v) => (v === null || v === undefined ? '확인 필요' : v === 0 ? '무료' : `${v.toLocaleString('ko-KR')}원`);

const KIND_NAMES = { kidscafe: '키즈카페', careroom: '공동육아방', public: '공공시설' };
const THEME_NAMES = { forest: '수목원·공원', museum: '박물관·과학관', mine: '내가 담은 곳' };
const placeKind = (p) => THEME_NAMES[p.theme] || KIND_NAMES[p.kind] || '공공시설';
// 자료에 든 장소 + 지도에서 찾아 담은 장소
const allPlaces = () => [...outings, ...(records.spots || []).map((s) => ({ ...s, kind: 'public', theme: 'mine', indoor: null, age: null, childFee: null, guardianFee: null, reservation: null, closed: null, checked: s.checked || '' }))];
function outingPin(p) {
  const today = todayText();
  const fit = ageFits(p, today);
  const distance = p.km === null || p.km === undefined ? '' : `${p.km.toFixed(1)}km, `;
  return h('article', { className: 'pin' },
    shot(p, p.name, () => openSheet('place', p.id)),
    heart(p.id, p.name),
    h('h3', { className: imageOf(p) ? '' : 'sr' }, p.name),
    h('p', {}, `${distance}${p.address.split(' ').slice(1, 3).join(' ')}`),
    h('div', { className: 'tags' },
      p.missing && badge('운영 확인 필요', 'danger'),
      badge(placeKind(p)),
      childFee(p, today) === 0 && badge('아이 무료', 'done'),
      fit === false && badge('연령 대상 아님', 'danger'),
      p.age && badge(p.age),
      records.notes[p.id]?.tried && badge('가 봤어요', 'done')));
}

function placeDetail(p) {
  const hidden = records.hiddenPlaces.includes(p.id);
  const today = todayText();
  const fit = ageFits(p, today);
  const free = p.freeUntil && today <= p.freeUntil;
  const { memo, actions } = notePart(p, '가 봤어요');
  return [
    h('h3', {}, p.name),
    p.missing && h('p', { className: 'choking' }, '운영 확인 필요: 최근 자료에서 빠졌어요.'),
    h('div', { className: 'tags' }, badge(placeKind(p)), badge(p.indoor === 'in' ? '실내' : p.indoor === 'out' ? '실외' : '실내·외 확인 필요'),
      fit === true ? badge('유나 이용 가능', 'done') : fit === false ? badge('연령 대상 아님', 'danger') : badge('연령 확인 필요')),
    h('p', {}, p.address),
    h('p', {}, `이용연령: ${p.age || '확인 필요'}`),
    h('p', {}, `아이 ${fee(childFee(p, today))}, 보호자 ${free ? '확인 필요' : fee(p.guardianFee)}`),
    free && h('p', { className: 'warn' }, `${p.freeUntil}까지 이용료 무료 안내`),
    p.hours && h('p', {}, `운영: ${p.hours}`),
    h('p', {}, `예약: ${p.reservation === true ? '필요(안내 확인)' : p.reservation === false ? '불필요' : '확인 필요'}`),
    h('p', {}, `휴관: ${p.closed || '확인 필요'}`),
    p.note && h('p', { className: 'meta' }, p.note),
    h('p', { className: 'row' },
      safeUrl(p.url) && h('a', { className: 'plain', href: safeUrl(p.url), target: '_blank', rel: 'noopener noreferrer' }, '예약·안내 페이지'),
      h('a', { className: 'plain', href: `https://map.kakao.com/link/search/${encodeURIComponent(p.address)}`, target: '_blank', rel: 'noopener noreferrer' }, '지도')),
    p.checked && h('p', { className: 'meta' }, `확인 ${p.checked}${p.photo ? ', 사진 출처: 우리동네키움포털(서울시)' : ''}`),
    memo,
    h('div', { className: 'row actions' }, actions, moreMenu(
      h('button', { type: 'button', onclick: () => change((r) => { r.hiddenPlaces = hidden ? r.hiddenPlaces.filter((x) => x !== p.id) : [...r.hiddenPlaces, p.id]; }) }, hidden ? '다시 보이기' : '숨기기'),
      p.theme === 'mine' && h('button', { type: 'button', onclick: () => change((r) => { r.spots = r.spots.filter((x) => x.id !== p.id); }) }, '담은 곳에서 빼기'))),
  ];
}

const DETAILS = { card: cardDetail, place: placeDetail, near: nearDetail, spot: spotDetail, event: eventDetail };
function renderSheet() {
  const dialog = $('#sheet');
  if (!sheet) return;
  const list = sheet.type === 'card' ? mergeCards(base.cards, records) : sheet.type === 'place' ? allPlaces() : sheet.type === 'spot' ? spots.places || [] : sheet.type === 'event' ? events.list || [] : nearby.places || [];
  const item = list.find((x) => x.id === sheet.id);
  if (!item) { dialog.close(); return; }
  const scroll = dialog.scrollTop;
  const src = imageOf(sheet.type === 'near' ? { ...item, category: nearby.category } : item);
  dialog.replaceChildren(
    ...[
      src && h('img', { className: 'sheet-photo', src, alt: '', referrerPolicy: 'no-referrer', onerror: (e) => e.target.remove() }),
      h('button', { type: 'button', className: 'icon close', 'aria-label': '닫기', onclick: () => dialog.close() }, '✕'),
      h('div', { className: 'sheet' }, DETAILS[sheet.type](item).flat(3).filter(Boolean), src && imageNote(item, src)),
      h('p', { className: 'status', role: 'status' }),
    ].filter(Boolean));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = scroll;
}

const chip = (text, on, onclick) => h('button', { type: 'button', className: on ? 'on' : '', 'aria-pressed': String(!!on), onclick }, text);
const chips = (...list) => h('div', { className: 'chips' }, list);
const savedOnly = (list) => (filter.saved ? list.filter((x) => (records.saved || []).includes(x.id)) : list);

const SPOT_THEMES = ['수목원', '박물관', '미술관', '과학관', '동물원', '아쿠아리움', '어린이 체험', '공원 놀이터', '눈썰매장', '딸기 체험'];
let spots = { q: '' };
let events = {};

function searchSpots(q) {
  const loc = records.settings.location;
  if (!q.trim() || !loc) return;
  const mine = spots = { q: q.trim(), loading: true };
  render();
  getJson(`/api/spots?${new URLSearchParams({ q: mine.q, lat: loc.lat, lng: loc.lng })}`)
    .then((data) => ({ q: mine.q, ...data }), (e) => ({ q: mine.q, error: e.message }))
    .then((result) => { if (spots === mine) { spots = result; render(); } });
}
const spotScene = (p) => ({ id: p.id, theme: /수목원|식물원|숲|공원|동물/.test(`${p.type} ${p.name}`) ? 'forest' : 'museum' });
const isSpotSaved = (p) => (records.spots || []).some((x) => x.id === p.id);
function saveSpot(p) {
  change((r) => { r.spots = [...(r.spots || []).filter((x) => x.id !== p.id), { id: p.id, name: p.name, address: p.address, lat: p.lat, lng: p.lng, url: safeUrl(p.url), checked: todayText() }]; });
}
function spotPin(p) {
  const saved = isSpotSaved(p);
  return h('article', { className: 'pin' },
    shot(spotScene(p), p.name, () => openSheet('spot', p.id)),
    h('button', { type: 'button', className: 'save', 'aria-pressed': String(saved), 'aria-label': `${p.name} 갈 곳에 담기`, onclick: () => (saved ? say('이미 담았어요.') : saveSpot(p)) }, saved ? '♥' : '♡'),
    h('h3', {}, p.name),
    h('p', {}, `${(p.distance / 1000).toFixed(1)}km, ${p.address.split(' ').slice(0, 2).join(' ')}`),
    h('div', { className: 'tags' }, badge(p.type.split(' > ').at(-1)), saved && badge('담음', 'done')));
}
function spotDetail(p) {
  const out = (href, text) => h('a', { className: 'plain', href, target: '_blank', rel: 'noopener noreferrer' }, text);
  return [
    h('h3', {}, p.name),
    h('p', { className: 'meta' }, p.type.split(' > ').join(' › ')),
    h('p', {}, p.address),
    p.phone && h('p', {}, p.phone),
    h('p', { className: 'warn' }, '지도 검색 결과예요. 요금·연령·휴관일은 확인하지 않았어요.'),
    h('p', { className: 'row' }, safeUrl(p.url) && out(safeUrl(p.url), '카카오맵(사진·후기)'), out(`https://search.naver.com/search.naver?query=${encodeURIComponent(`${p.name} 아이랑`)}`, '후기 찾기')),
    h('div', { className: 'row actions' }, isSpotSaved(p) ? badge('갈 곳에 담았어요') : h('button', { type: 'button', className: 'primary', onclick: () => saveSpot(p) }, '갈 곳에 담기')),
  ];
}
function spotsSection() {
  const loc = records.settings.location;
  const input = h('input', { type: 'search', value: spots.q, placeholder: '더 찾고 싶은 곳 (예: 국립 수목원, 공룡 박물관)', onkeydown: (e) => { if (e.key === 'Enter') searchSpots(input.value); } });
  return [
    chips(SPOT_THEMES.map((t) => chip(t, spots.q === t, () => searchSpots(t)))),
    h('div', { className: 'row' }, input, h('button', { type: 'button', onclick: () => searchSpots(input.value) }, '검색')),
    locationPicker(),
    !loc && h('p', { className: 'warn' }, '먼저 기준 위치를 정해 주세요.'),
    spots.loading && h('p', {}, '찾는 중…'),
    spots.error && h('p', { className: 'warn' }, spots.error === 'NO_KEY' ? '카카오 REST API 키가 필요해요.' : spots.error),
    spots.places && h('p', { className: 'meta' }, `"${spots.q}" 가까운 순 ${spots.places.length}곳 (거리 제한 없음, 지도 검색 결과)`),
    spots.places && pins(spots.places.map(spotPin)),
  ];
}

function loadEvents() {
  if (events.loading || events.list || events.error) return;
  events = { loading: true };
  getJson('/api/events')
    .then((data) => ({ list: data.events }), (e) => ({ error: e.message }))
    .then((result) => { events = result; render(); });
}
const period = (e) => `${e.start.slice(5).replace('-', '.')}~${e.end.slice(5).replace('-', '.')}`;
function eventsSection() {
  loadEvents();
  const from = records.settings.location;
  const list = (events.list || []).filter((e) => !filter.free || e.free)
    .map((e) => ({ ...e, km: from && e.lat && e.lng ? distanceKm(from, e) : null }))
    .sort((x, y) => (x.km ?? Infinity) - (y.km ?? Infinity) || x.end.localeCompare(y.end));
  if (events.error === 'NO_KEY') {
    return [
      h('p', {}, '전시·행사는 서울시 문화행사 자료를 써요. 무료 인증키가 한 번 필요해요.'),
      h('ol', {}, h('li', {}, link('https://data.seoul.go.kr', '서울 열린데이터광장'), '에 가입하고 "인증키 신청"에서 일반 인증키를 받아요.'), h('li', {}, '프로젝트의 keys.txt에 seoul=받은키 한 줄을 넣어요.'), h('li', {}, '이 화면을 새로고침해요.')),
      h('p', {}, link('https://culture.seoul.go.kr', '지금은 서울문화포털에서 보기')),
    ];
  }
  return [
    chips(chip('무료만', filter.free, () => { filter = { ...filter, free: !filter.free }; shownCount = 20; render(); })),
    events.loading && h('p', {}, '찾는 중…'),
    events.error && h('p', { className: 'warn' }, events.error, ' ', h('button', { onclick: () => { events = {}; render(); } }, '다시 시도')),
    events.list && h('p', { className: 'meta' }, `지금부터 45일 안의 전시·체험 ${list.length}건 (서울시 자료). 대상 연령은 눌러서 확인하세요.`),
    pins(list.slice(0, shownCount).map((e) => h('article', { className: 'pin' },
      shot(e, e.title, () => openSheet('event', e.id)),
      h('h3', {}, e.title),
      h('p', {}, `${period(e)}, ${e.gu} ${e.place}`),
      h('div', { className: 'tags' }, badge(e.kind), e.free && badge('무료', 'done'))))),
    list.length > shownCount && h('button', { className: 'plain load', onclick: () => { shownCount += 20; render(); } }, `더 보기 (${list.length - shownCount}건 남음)`),
  ];
}
function eventDetail(e) {
  return [
    h('h3', {}, e.title),
    h('div', { className: 'tags' }, badge(e.kind), e.free && badge('무료', 'done')),
    h('p', {}, `기간: ${e.start} ~ ${e.end}`),
    h('p', {}, `장소: ${e.gu} ${e.place}`),
    h('p', {}, `대상: ${e.target || '확인 필요'}`),
    h('p', {}, `요금: ${e.fee || '확인 필요'}`),
    safeUrl(e.url) && h('p', { className: 'row' }, h('a', { className: 'plain', href: safeUrl(e.url), target: '_blank', rel: 'noopener noreferrer' }, '상세 안내')),
    h('p', { className: 'meta' }, '자료·포스터: 서울 열린데이터광장 문화행사 정보'),
  ];
}

// 갈 곳 맨 위: 무엇을 볼지 고른다.
const OUTING_TABS = [['', '전체'], ['kidscafe', '키즈카페'], ['careroom', '공동육아방'], ['forest', '수목원·공원'], ['museum', '박물관·과학관'], ['mine', '내가 담은 곳'], ['events', '전시·행사']];
function outingsView() {
  const set = (patch) => { filter = { ...filter, ...patch }; shownCount = 20; render(); };
  const tabs = chips(OUTING_TABS.map(([c, t]) => chip(t, (filter.category || '') === c, () => set({ category: c }))));
  if (filter.category === 'spots') return [tabs, spotsSection()];
  if (filter.category === 'events') return [tabs, eventsSection()];
  return [tabs, placesSection()];
}

function placesSection() {
  const set = (patch) => { filter = { ...filter, ...patch }; shownCount = 20; render(); };
  const toggle = (key, text) => chip(text, filter[key], () => set({ [key]: !filter[key] }));
  const from = records.settings.location;
  const list = savedOnly(filterOutings(allPlaces(), records, { ...filter, ...(['kidscafe', 'careroom'].includes(filter.category) ? { kind: filter.category } : { theme: filter.category }) }, from, todayText()));
  const gone = goneOutings(outings, records, from);
  return [
    outingsError && h('p', { className: 'choking' }, '장소 자료 파일(data/outings.json)을 읽을 수 없어요. node scripts/import-outings.mjs를 다시 실행하세요.'),
    chips(toggle('age', `유나 나이 (${yunaAge(todayText())}세)`), toggle('free', '아이 무료'), toggle('indoor', '실내'), toggle('reservation', '예약 필요'), toggle('saved', '저장한 곳'), toggle('hidden', `숨긴 곳 ${records.hiddenPlaces.length}`)),
    locationPicker(),
    from ? h('p', { className: 'meta' }, `가까운 순 ${list.length}곳 (직선거리)`)
      : h('p', { className: 'warn' }, '기준 위치가 없어 이름순이에요. 위에서 위치를 정해 주세요.'),
    filter.age && h('p', { className: 'meta' }, '연령을 확인하지 못한 곳은 남겨 두었어요.'),
    filter.free && h('p', { className: 'meta' }, '요금을 확인하지 못한 곳은 뺐어요.'),
    pins(list.slice(0, shownCount).map(outingPin)),
    list.length > shownCount && h('button', { className: 'plain load', onclick: () => { shownCount += 20; render(); } }, `더 보기 (${list.length - shownCount}곳 남음)`),
    gone.length > 0 && [h('h2', {}, '자료에서 빠진 곳 (내 기록 있음)'), pins(gone.map(outingPin))],
  ];
}

function areaSection(cards) {
  const counts = areaCounts(cards, records);
  return h('details', { className: 'caution', open: !!filter.area }, h('summary', {}, '영역별 해본 놀이'),
    chips(Object.entries(AREAS).map(([id, text]) => chip(`${text} ${counts[id]}개`, filter.area === id, () => { filter = { ...filter, area: filter.area === id ? '' : id }; render(); }))),
    h('p', { className: 'meta' }, '누르면 그 영역만 보여요. 영역 구분은 누리과정 5개 영역을 참고해 앱에서 나눈 것이에요.'));
}

function banner(tone, title, sub, onclick, photo) {
  return h('button', { type: 'button', className: `banner ${tone}`, onclick },
    photo && h('img', { src: photo, alt: '', referrerPolicy: 'no-referrer', onerror: (e) => e.target.remove() }),
    h('strong', {}, title), h('span', {}, sub));
}

function home(cards) {
  const play = pickOfWeek(recommendable(cards, records, 'play'));
  const snack = pickOfWeek(recommendable(cards, records, 'snack'));
  const from = records.settings.location;
  const near = filterOutings(allPlaces(), records, { age: true }, from, todayText());
  const first = near[0];
  const winter = seasonal(cards, records);
  const info = filterCards(cards, records, { tab: 'tips', untried: true }).slice(0, 5);
  const week = ['play', 'craft', 'book', 'food', 'snack'].map((c) => pickOfWeek(recommendable(cards, records, c))).filter(Boolean);
  return [
    h('div', { className: 'banners' },
      play && banner('blue', `이번 주 놀이: ${play.title}`, `${play.minutes}분이면 충분해요`, () => openSheet('card', play.id), imageOf(play)),
      from && first ? banner('green', `가까운 곳: ${first.name}`, `직선거리 ${first.km.toFixed(1)}km`, () => openSheet('place', first.id), imageOf(first))
        : banner('green', '가까운 곳 찾기', '기준 위치를 정해 주세요', () => goTo('outing')),
      snack && banner('rose', `이번 주 간식: ${snack.title}`, `${snack.minutes}분, 제품 라벨을 확인하세요`, () => openSheet('card', snack.id), imageOf(snack))),
    h('h2', {}, '이번 주에 해볼 것'),
    pins(week.map(cardPin)),
    winter.length > 0 && [h('h2', {}, '겨울에 하기 좋은 놀이'), pins(winter.slice(0, 5).map(cardPin))],
    info.length > 0 && [h('h2', {}, '확인해 둘 육아 정보'), pins(info.map(cardPin))],
    from && near.length > 0 && [h('h2', {}, '가까운 곳'), pins(near.slice(0, 5).map(outingPin))],
    age === MY_AGE && h('h2', {}, '지금 챙길 일'),
    age === MY_AGE && base.checklist.map((item) => h('div', { className: 'todo' },
      check(item.title, !!records.checklist[item.id], (v) => change((r) => { r.checklist[item.id] = v; })),
      h('p', { className: 'meta' }, item.guide))),
  ];
}

function searchView(cards) {
  const q = query.toLowerCase();
  const has = (...texts) => texts.some((t) => String(t || '').toLowerCase().includes(q));
  const found = filterCards(cards, records).filter((c) => has(c.title, c.desc, c.ingredients, c.materials, CATEGORIES[c.category]));
  const places = filterOutings(allPlaces(), records, {}, records.settings.location, todayText()).filter((p) => has(p.name, p.address));
  return [
    h('h2', {}, `"${query}" 검색 결과`),
    !found.length && !places.length && h('p', {}, '앱 안에서는 찾지 못했어요.'),
    found.length > 0 && pins(found.map(cardPin)),
    places.length > 0 && [h('h2', {}, `갈 곳 ${places.length}곳`), pins(places.slice(0, 20).map(outingPin))],
  ];
}

let nearby = { key: '' };
let academyKind = 'academy';
const ACADEMY_KINDS = [['academy', '전체'], ['taekwondo', '태권도'], ['art', '미술'], ['piano', '피아노'], ['englishAcademy', '영어'], ['math', '수학']];
let regions = [];

async function getJson(url) {
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body;
}
function setLocation(location) {
  regions = [];
  return change((r) => { r.settings.location = location; r.settings.region = location.label === '현재 위치' ? r.settings.region : location.label; });
}
function useCurrent() {
  if (!navigator.geolocation) return say('이 브라우저는 현재 위치를 지원하지 않아요.');
  say('현재 위치를 확인하는 중…');
  navigator.geolocation.getCurrentPosition(
    (p) => setLocation({ label: '현재 위치', lat: p.coords.latitude, lng: p.coords.longitude }),
    () => say('현재 위치를 가져오지 못했어요. 브라우저의 위치 권한을 확인하거나 동네를 검색하세요.'),
    { timeout: 10000 });
}
async function searchRegion(text) {
  if (!text.trim()) return;
  try {
    regions = (await getJson(`/api/regions?q=${encodeURIComponent(text)}`)).regions;
    say(regions.length ? '아래에서 기준 위치를 고르세요.' : '찾지 못했어요. 시·구를 함께 적어 보세요.');
  } catch (e) {
    regions = [];
    say(e.message === 'NO_KEY' ? '카카오 REST API 키가 필요해요. README의 안내를 보세요.' : e.message);
  }
  render();
}
function loadNearby(category, location) {
  const key = `${category}:${location.lat}:${location.lng}`;
  if (nearby.key === key) return;
  nearby = { key, loading: true };
  getJson(`/api/nearby?category=${category}&lat=${location.lat}&lng=${location.lng}`)
    .then((data) => ({ key, ...data }), (e) => ({ key, error: e.message }))
    .then((result) => { if (nearby.key === key) { nearby = result; render(); } });
}
const registry = new Map(); // placeId -> { loading } | { info } | { error }

async function loadRegistry(p) {
  if (registry.get(p.id)?.loading || registry.get(p.id)?.info !== undefined) return;
  registry.set(p.id, { loading: true });
  render();
  try {
    registry.set(p.id, await getJson(`/api/academy?${new URLSearchParams({ name: p.name, address: p.address, phone: p.phone })}`));
  } catch (e) {
    registry.set(p.id, { error: e.message });
  }
  render();
}
const ymd = (s) => String(s || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3');
const feeText = (info) => (info.fees.length ? info.fees.join(', ') : '공개된 값 없음');

function registryView(p) {
  const r = registry.get(p.id);
  if (!r) return h('button', { onclick: () => loadRegistry(p) }, '수강료·등록 정보 보기');
  if (r.loading) return h('p', { className: 'meta' }, '교육청 자료를 찾는 중…');
  if (r.error) return h('p', { className: 'warn' }, r.error, ' ', h('button', { onclick: () => { registry.delete(p.id); loadRegistry(p); } }, '다시 시도'));
  const i = r.info;
  if (!i) return h('p', { className: 'meta' }, '교육청 등록 정보에서 같은 곳을 확인하지 못했어요. 등록이 없다는 뜻은 아니에요.');
  return h('div', { className: 'registry' },
    h('p', {}, `등록명: ${i.name} (${i.kind}, ${i.status})`),
    i.field && h('p', {}, `분야: ${i.field}`),
    i.courses && h('p', {}, `교습과정: ${i.courses}`),
    h('p', {}, `등록 수강료: ${feeText(i)}`),
    i.capacity > 0 && h('p', {}, `정원: ${i.capacity}명`),
    h('p', { className: 'meta' }, `교육청 자료(NEIS) · 등록일 ${ymd(i.registered)} · 자료 기준 ${ymd(i.updated)} · 실제 금액은 전화로 확인하세요.`));
}

function addPlace(category, p) {
  const info = registry.get(p.id)?.info;
  const desc = [p.type.split(' > ').slice(1).join(' > '), p.phone, p.official?.hours && `운영시간: ${p.official.hours}`, info && `등록 수강료: ${feeText(info)}`].filter(Boolean).join(' · ');
  change((r) => { r.customCards.push({ id: `my-${crypto.randomUUID()}`, category, title: p.name, desc, address: p.address, link: safeUrl(p.url), placeId: p.id }); });
}

const num = (v, unit) => (v === null || Number.isNaN(v) ? '-' : `${v}${unit}`);
function officialView(o) {
  return h('div', { className: 'registry' },
    o.hours && h('p', {}, `운영시간: ${o.hours}`),
    o.ages.map((a) => h('p', {}, `만 ${a.age}세: 학급 ${num(a.classes, '개')} · 정원 ${num(a.limit, '명')} · 현원 ${num(a.children, '명')}`)),
    h('p', {}, `인가 총정원: ${num(o.capacity, '명')}`),
    h('p', { className: 'meta' }, `유치원알리미 공시 ${o.disclosed || '차수 없음'} · 지금 자리가 있는지는 전화로 확인하세요.`));
}

const inList = (p) => records.customCards.some((c) => c.placeId === p.id);
const km = (p) => `${(p.distance / 1000).toFixed(1)}km`;

function nearPin(category, p) {
  const item = { id: p.id, category };
  const added = inList(p);
  return h('article', { className: 'pin' },
    shot(item, p.name, () => openSheet('near', p.id)),
    h('button', { type: 'button', className: 'save', 'aria-pressed': String(added), 'aria-label': `${p.name} 내 목록에 담기`, onclick: () => (added ? say('이미 담았어요. 내 목록에서 뺄 수 있어요.') : addPlace(category, p)) }, added ? '♥' : '♡'),
    h('h3', {}, p.name),
    h('p', {}, `${km(p)}, ${p.address.split(' ').slice(1, 3).join(' ')}`),
    h('div', { className: 'tags' }, badge(CATEGORIES[category]), added && badge('내 목록', 'done')));
}

function nearDetail(p) {
  const category = nearby.category;
  const tel = String(p.phone || '').replace(/[^\d+-]/g, '');
  const added = inList(p);
  const out = (href, text) => h('a', { className: 'plain', href, target: '_blank', rel: 'noopener noreferrer' }, text);
  return [
    h('h3', {}, p.name),
    h('div', { className: 'tags' }, badge(CATEGORIES[category]), badge(`${km(p)}, 걸어서 약 ${Math.max(1, Math.round(p.distance / 67))}분`)),
    h('p', { className: 'meta' }, p.type.split(' > ').join(' › ')),
    h('p', {}, p.address, p.jibun && p.jibun !== p.address && h('span', { className: 'meta' }, ` (지번 ${p.jibun})`)),
    h('p', {}, tel ? h('a', { href: `tel:${tel}` }, p.phone) : '전화번호 없음'),
    h('p', { className: 'row' },
      safeUrl(p.url) && out(safeUrl(p.url), p.official ? '홈페이지' : '카카오맵(사진·후기)'),
      out(`https://map.kakao.com/link/to/${encodeURIComponent(p.name)},${p.lat},${p.lng}`, '길찾기'),
      out(`https://search.naver.com/search.naver?where=blog&query=${encodeURIComponent(`${p.address.split(' ').slice(0, 2).join(' ')} ${p.name}`)}`, '블로그 후기')),
    p.official && officialView(p.official),
    ['english', 'academy'].includes(category) && !p.type.includes('태권도') && registryView(p),
    h('div', { className: 'row actions' }, added ? badge('내 목록에 담았어요') : h('button', { type: 'button', className: 'primary', onclick: () => addPlace(category, p) }, '내 목록에 담기')),
  ];
}

// '갈 곳'과 '기관·학원'이 함께 쓰는 기준 위치 선택.
function locationPicker() {
  return h('div', { className: 'row' }, h('button', { type: 'button', onclick: useCurrent }, records.settings.location ? '현재 위치 다시 잡기' : '현재 위치에서 가까운 순으로 보기'));
  const loc = records.settings.location;
  const input = h('input', { placeholder: '아파트·건물 이름, 도로명 주소, 동네 (예: ○○아파트, ○○로 12)', onkeydown: (e) => { if (e.key === 'Enter') searchRegion(input.value); } });
  return [
    h('div', { className: 'row' }, h('button', { onclick: useCurrent }, '현재 위치 사용'), input, h('button', { onclick: () => searchRegion(input.value) }, '위치 찾기')),
    regions.length > 0 && h('div', { className: 'row' }, regions.map((x) => h('button', { onclick: () => setLocation({ label: x.label, lat: x.lat, lng: x.lng }) }, x.detail ? `${x.label} (${x.detail})` : x.label))),
    loc && h('p', { className: 'meta' }, `기준: ${loc.label}`),
  ];
}

function nearbySection(category) {
  const loc = records.settings.location;
  const out = [locationPicker()];
  if (!loc) return [out, h('p', { className: 'warn' }, '먼저 기준 위치를 정해 주세요.')];
  const kind = category === 'academy' ? academyKind : category;
  if (category === 'academy') out.push(chips(ACADEMY_KINDS.map(([id, text]) => chip(text, academyKind === id, () => { academyKind = id; shownCount = 20; render(); }))));
  loadNearby(kind, loc);
  nearby.category = category;
  const region = records.settings.region;
  if (nearby.loading) out.push(h('p', {}, '찾는 중…'));
  else if (nearby.error) {
    out.push(
      h('p', { className: 'warn' }, nearby.error === 'NO_KEY' ? '가까운 순 목록을 보려면 카카오 REST API 키가 필요해요. README의 안내를 보세요.' : nearby.error),
      h('p', {}, link(`https://map.naver.com/p/search/${encodeURIComponent(`${region} ${CATEGORIES[category]}`.trim())}`, '네이버 지도에서 직접 찾기')),
      h('button', { onclick: () => { nearby = { key: '' }; render(); } }, '다시 시도'));
  } else {
    const withRegistry = ['english', 'academy'].includes(category) && kind !== 'taekwondo';
    out.push(
      h('p', { className: 'meta' }, `가까운 순 ${nearby.places.length}곳 (직선거리, ${nearby.source === 'childinfo' ? '교육부 유치원알리미 자료' : '카카오 지도 검색 결과'})`),
      category === 'kinder' && nearby.source !== 'childinfo' && h('p', { className: 'warn' }, '지도 검색에는 빠진 유치원이 있어요. 유치원알리미 인증키를 넣으면 공식 자료로 보여줘요(README 참고).'),
      nearby.noCoords > 0 && h('p', { className: 'warn' }, `좌표가 없는 유치원 ${nearby.noCoords}곳은 거리를 알 수 없어 뺐어요(주변 시·군·구 전체 기준).`),
      nearby.capped && h('p', { className: 'warn' }, '검색 결과가 많아 가까운 곳 45곳까지만 확인했어요. 10km 전체가 아니에요.'),
      category === 'english' && h('p', { className: 'warn' }, "'영어유치원'은 법적으로 유치원이 아닌 영어학원이에요. 학원 등록 여부를 확인하세요."),
      withRegistry && nearby.places.length > 0 && h('button', { onclick: async () => { for (const p of nearby.places) await loadRegistry(p); } }, '수강료·등록 정보 한번에 불러오기'),
      pins(nearby.places.slice(0, shownCount).map((p) => nearPin(category, p))),
      nearby.places.length > shownCount && h('button', { className: 'plain load', onclick: () => { shownCount += 20; render(); } }, `더 보기 (${nearby.places.length - shownCount}곳 남음)`));
  }
  return out;
}

// 분류 칩 + 내 목록. 처음에는 유치원을 보여준다.
function instView(cards) {
  const category = filter.category || 'kinder';
  const mine = savedOnly(filterCards(cards, records, { tab: 'inst' }));
  const set = (c) => { filter = { category: c }; academyKind = 'academy'; shownCount = 20; render(); };
  return [
    chips(TABS.inst.map((c) => chip(CATEGORIES[c], category === c, () => set(c))), chip(`내 목록 ${mine.length}`, category === 'mine', () => set('mine'))),
    category === 'mine' ? [
      h('div', { className: 'filters' }, select([['', '+ 직접 추가'], ...TABS.inst.map((c) => [c, CATEGORIES[c]])], '', (v) => v && openEditor(null, v), '카드 추가')),
      !mine.length && h('p', {}, '아직 담은 곳이 없어요.'),
      pins(mine.map(cardPin)),
    ] : nearbySection(category),
  ];
}

function tab(cards, name) {
  const set = (patch) => { filter = { ...filter, ...patch }; render(); };
  const toggle = (key, text) => chip(text, filter[key], () => set({ [key]: !filter[key] }));
  const shown = savedOnly(filterCards(cards, records, { ...filter, tab: name }));
  return [
    chips(chip('전체', !filter.category, () => goTo(name)), TABS[name].map((c) => chip(CATEGORIES[c], filter.category === c, () => set({ category: c })))),
    h('div', { className: 'filters' },
      name !== 'tips' && [
        select([['', '실내·실외'], ['in', '실내'], ['out', '실외']], filter.place || '', (v) => set({ place: v }), '장소'),
        select([['', '모든 시간'], ['10', '10분 이내'], ['20', '20분 이내'], ['30', '30분 이내']], String(filter.maxMinutes || ''), (v) => set({ maxMinutes: Number(v) }), '소요시간'),
        toggle('untried', '안 해본 것'), toggle('liked', '반응 좋음'),
      ],
      toggle('saved', '저장한 것'),
      select([['', '+ 직접 추가'], ...TABS[name].map((c) => [c, CATEGORIES[c]])], '', (v) => v && openEditor(null, v), '카드 추가')),
    name === 'tips' && h('p', { className: 'meta' }, '2026-12-30에 찾아 정리했어요. 제도와 기준은 바뀔 수 있으니 카드의 출처를 확인하세요. 아이 건강은 병원에 상담하세요.'),
    name === 'food' && h('p', { className: 'warn' }, '표시 재료 기준이며 제품 라벨을 확인하세요.'),
    name === 'food' && h('p', { className: 'meta' }, '조리법과 보관 안내는 앱에서 작성했고, 카드의 출처는 질식·알레르기 기준이에요.'),
    name === 'food' && h('details', { className: 'caution' }, h('summary', {}, '주의 식품'),
      base.cautionFoods.map((f) => h('details', {}, h('summary', {}, f.title), h('p', {}, f.guide), sources(f.sources)))),
    name === 'play' && areaSection(cards),
    name === 'play' && filter.category === 'toy' && h('p', {}, '장난감은 ', link('https://www.safetykorea.kr', '제품안전정보센터'), '에서 인증과 리콜을 확인하세요.'),
    pins(shown.map(cardPin)),
  ];
}

function settings() {
  const s = records.settings;
  const codes = (list, on) => change((r) => {
    const set = new Set(r.settings.allergens);
    for (const c of list) on ? set.add(c) : set.delete(c);
    r.settings.allergens = [...set];
  });
  return [
    h('h2', {}, '설정'),
    h('p', { className: 'meta' }, '저장, 메모, 알레르기 설정은 이 기기의 브라우저에만 남아요.'),
    h('label', {}, '사는 지역 (지도·블로그 검색에 씀)', h('input', { value: s.region, onchange: (e) => change((r) => { r.settings.region = e.target.value.trim(); }) })),
    h('fieldset', {}, h('legend', {}, '아이 알레르기'),
      h('div', {}, GROUPS.map(([t, list]) => check(t, list.every((c) => s.allergens.includes(c)), (v) => codes(list, v)))),
      h('hr'),
      ALLERGENS.map(([c, t]) => check(t, s.allergens.includes(c), (v) => codes([c], v)))),
    h('label', {}, '기타 알레르기 재료 (쉼표로 구분, 예: 아몬드, 키위)', h('input', { value: s.otherAllergens, onchange: (e) => change((r) => { r.settings.otherAllergens = e.target.value; }) })),
    h('p', { className: 'warn' }, '기타 재료는 카드에 적힌 글자로만 찾아요. 다른 표기(예: 계란/달걀)는 놓칠 수 있어요.'),
    sources([SOURCE]),
    records.hiddenIds.length && h('button', { onclick: () => change((r) => { r.hiddenIds = []; }) }, `숨긴 기본 카드 ${records.hiddenIds.length}개 되살리기`),
  ];
}

function goTo(id, category = '') {
  view = id; filter = category ? { category } : {}; nearby = { key: '' }; academyKind = 'academy'; regions = []; shownCount = 20; search = newSearch(); openVideos.clear(); say(''); query = ''; $('#q').value = '';
  document.body.classList.remove('menu');
  render(); window.scrollTo(0, 0);
}

function drawer() {
  const item = (text, id, group) => h('button', { type: 'button', onclick: () => { if (group) age = group; goTo(id); } }, text);
  return [
    AGES.map((group) => h('details', { open: group === MY_AGE },
      h('summary', {}, group, group === MY_AGE && h('small', {}, '유나')),
      READY_AGES.includes(group) ? TAB_LIST.slice(1).map(([id, text]) => item(text, id, group)) : h('p', {}, '준비 중이에요'))),
    h('div', { className: 'drawer-foot' }, item('설정', 'settings')),
  ];
}

function render() {
  const cards = forAge(mergeCards(base.cards, records), age);
  $('#tabs').replaceChildren(...TAB_LIST.map(([id, text]) => h('button', { type: 'button', className: view === id ? 'on' : '', 'aria-current': view === id ? 'page' : 'false', onclick: () => goTo(id) }, text)));
  let body;
  if (query) body = searchView(cards);
  else if (view === 'home') body = home(cards);
  else if (view === 'settings') body = settings();
  else if (view === 'outing') body = outingsView();
  else if (view === 'video') body = videoView(cards);
  else if (view === 'inst') body = instView(cards);
  else body = tab(cards, view);
  $('#main').replaceChildren(
    ...[
      broken && h('p', { className: 'choking' }, 'records.json을 읽을 수 없어요. 원본은 그대로 두었고 저장은 막았어요. README의 복원 방법을 확인하세요.'),
      hasAllergy(records.settings) && ['home', 'food'].includes(view) && h('p', { className: 'warn' }, '설정한 알레르기가 든 카드는 숨겼어요.'),
      age !== MY_AGE && !query && ['home', 'play', 'food', 'tips'].includes(view) && h('p', { className: 'meta' }, `${age} 내용을 보고 있어요. `, h('button', { type: 'button', className: 'plain', onclick: () => { age = MY_AGE; goTo(view); } }, `${MY_AGE}로 돌아가기`)),
      body,
    ].flat(3).filter(Boolean));
  if (sheet && $('#sheet').open) renderSheet();
}

$('#drawer').replaceChildren(...drawer().flat(3));
$('#open-menu').addEventListener('click', () => document.body.classList.add('menu'));
$('#shade').addEventListener('click', () => document.body.classList.remove('menu'));
$('#home').addEventListener('click', () => goTo('home'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.body.classList.remove('menu'); });
$('#q').addEventListener('input', (e) => { query = e.target.value.trim(); if (base) render(); });
// 닫으면 내용을 비워 영상 재생을 멈춘다.
$('#sheet').addEventListener('close', () => { sheet = null; openVideos.clear(); $('#sheet').replaceChildren(); });

try {
  const res = await fetch('/api/data');
  if (!res.ok) throw new Error(res.status);
  const data = await res.json();
  base = data.base;
  outings = data.outings;
  outingsError = data.outingsError;
  ({ records, version, broken } = data);
  images = data.images || [];
  thumbs = data.thumbs || {};
  render();
} catch (e) {
  $('#main').textContent = `불러오지 못했어요: ${e.message}`;
}
