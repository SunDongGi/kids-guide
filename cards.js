import { CODES, blocked, hasAllergy, unconfirmed } from './allergens.js';

export const CATEGORIES = {
  play: '유아 놀이', toy: '장난감', brain: '두뇌게임', board: '보드게임',
  craft: '만들기', book: '책', song: '노래',
  health: '건강', safety: '안전', benefit: '지원·행정', grow: '발달',
  food: '음식', snack: '간식', kinder: '유치원', daycare: '어린이집', english: '영어유치원', culture: '문화센터', academy: '학원',
};
export const TABS = { play: ['play', 'craft', 'book', 'song', 'toy', 'brain', 'board'], food: ['food', 'snack'], tips: ['health', 'safety', 'benefit', 'grow'], inst: ['kinder', 'english', 'daycare', 'culture', 'academy'] };
export const PLACES = { in: '실내', out: '실외', both: '실내·실외' };

export const INST_FIELDS = {
  common: [['address', '주소'], ['cost', '비용'], ['hours', '운영시간'], ['bus', '통학버스']],
  kinder: [['afterSchool', '방과후 과정'], ['extraRecruit', '추가 모집']],
  daycare: [['waiting', '입소 대기'], ['extendedCare', '연장보육']],
};
export const instFields = (category) => (INST_FIELDS[category] ? [...INST_FIELDS.common, ...INST_FIELDS[category]] : []);

// 누리과정 5개 영역. 카드의 영역 구분은 앱에서 정한 것이며 공식 분류가 아니다.
export const AREAS = { body: '신체운동·건강', talk: '의사소통', social: '사회관계', art: '예술경험', nature: '자연탐구' };
export function areaCounts(cards, records) {
  return Object.fromEntries(Object.keys(AREAS).map((a) => [a, cards.filter((c) => c.areas?.includes(a) && records.notes[c.id]?.tried).length]));
}

// 검색어에는 카드 글만 쓴다. 사는 지역은 넣지 않는다.
export function searchUrls(card) {
  const q = encodeURIComponent(card.searchQuery || `${card.title} 유아`);
  return { video: `https://www.youtube.com/results?search_query=${q}`, photo: `https://search.naver.com/search.naver?where=image&query=${q}` };
}

// 담은 영상은 종류와 ID만 저장한다. 주소는 여기서 다시 만든다.
export function parseVideo(value) {
  let u;
  try { u = new URL(String(value).trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^(www|m)\./, '');
  const [first, second] = u.pathname.split('/').filter(Boolean);
  let video = null;
  if (host === 'youtu.be') video = { kind: 'youtube', id: first };
  else if (host === 'youtube.com') video = { kind: 'youtube', id: first === 'shorts' ? second : first === 'watch' ? u.searchParams.get('v') : null };
  else if (host === 'instagram.com') video = { kind: { reel: 'reel', reels: 'reel', p: 'post' }[first], id: second };
  return video && validVideo(video) ? video : null;
}
export function validVideo(v) {
  if (!v || typeof v.id !== 'string' || (v.memo !== undefined && typeof v.memo !== 'string')) return false;
  if (v.kind === 'youtube') return /^[\w-]{11}$/.test(v.id);
  return (v.kind === 'reel' || v.kind === 'post') && /^[\w-]{5,64}$/.test(v.id);
}
export function videoUrls({ kind, id }) {
  if (kind === 'youtube') return { embed: `https://www.youtube-nocookie.com/embed/${id}`, original: `https://www.youtube.com/watch?v=${id}` };
  const page = `https://www.instagram.com/${kind === 'reel' ? 'reel' : 'p'}/${id}/`;
  return { embed: `${page}embed/`, original: page };
}
// 사는 지역은 받지 않는다. 아이 이름은 직접 적었더라도 뺀다.
export const VIDEO_SUFFIX = { play: '유아 놀이', food: '유아식', snack: '아기 간식' };
export function videoQuery(type, parts) {
  const words = parts.filter(Boolean).join(' ').replaceAll('유나', ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${words} ${VIDEO_SUFFIX[type]}`.trim();
}

export function distanceKm(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export const BIRTH_YEAR = 2023;
// 키즈카페 안내의 연령은 연나이(올해 - 태어난 해) 기준이다.
export const yunaAge = (today) => Number(today.slice(0, 4)) - BIRTH_YEAR;
// true: 대상, false: 대상 아님, null: 확인 못 함
export function ageFits(place, today) {
  const range = String(place.age || '').match(/^(\d+)세 ~ (\d+)세$/);
  const min = range ? Number(range[1]) : place.ageMin;
  const max = range ? Number(range[2]) : place.ageMax;
  if (min === undefined && max === undefined) return null;
  const age = yunaAge(today);
  return age >= (min ?? 0) && age <= (max ?? Infinity);
}
// 한시 무료는 기간 안에서만 무료로 본다. 확인 못 한 요금(null)은 무료가 아니다.
export const childFee = (place, today) => (place.freeUntil && today <= place.freeUntil ? 0 : place.childFee);

export function filterOutings(places, records, f, from, today) {
  return places
    .filter((p) => (f.hidden ? records.hiddenPlaces.includes(p.id) : !records.hiddenPlaces.includes(p.id)))
    .filter((p) => !p.missing)
    .filter((p) => !f.kind || p.kind === f.kind)
    .filter((p) => !f.theme || p.theme === f.theme)
    .filter((p) => !f.free || childFee(p, today) === 0)
    .filter((p) => !f.age || ageFits(p, today) !== false)
    .filter((p) => !f.indoor || p.indoor === 'in' || p.indoor === 'both')
    .filter((p) => !f.reservation || p.reservation === true)
    .map((p) => ({ ...p, km: from && p.lat && p.lng ? distanceKm(from, p) : null }))
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || a.name.localeCompare(b.name, 'ko'));
}

// 자료에서 빠진 곳은 메모·반응·방문 기록이 있는 것만 따로 보여준다.
export function goneOutings(places, records, from) {
  return places
    .filter((p) => p.missing && ['memo', 'reaction', 'tried'].some((k) => records.notes[p.id]?.[k]))
    .map((p) => ({ ...p, km: from && p.lat && p.lng ? distanceKm(from, p) : null }));
}

export const emptyRecords = () => ({
  settings: { region: '', allergens: [], otherAllergens: '' },
  checklist: {}, notes: {}, customCards: [], overrides: {}, hiddenIds: [], hiddenPlaces: [], saved: [], spots: [],
});

export function safeUrl(value) {
  try {
    const u = new URL(String(value).trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch { return ''; }
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const badLink = (v) => v !== undefined && v !== '' && !safeUrl(v);
const badCodes = (v) => v !== undefined && !(Array.isArray(v) && v.every((c) => CODES.has(c)));

export function checkRecords(r) {
  if (!isObj(r)) return '기록 형식이 잘못됐습니다.';
  if (!['settings', 'checklist', 'notes', 'overrides'].every((k) => isObj(r[k]))) return '기록 형식이 잘못됐습니다.';
  if (!Array.isArray(r.customCards) || !Array.isArray(r.hiddenIds) || !Array.isArray(r.hiddenPlaces)) return '기록 형식이 잘못됐습니다.';
  if (r.saved !== undefined && !(Array.isArray(r.saved) && r.saved.every((x) => typeof x === 'string'))) return '저장 목록 형식이 잘못됐습니다.';
  const spot = (s) => isObj(s) && ['id', 'name', 'address'].every((k) => typeof s[k] === 'string') && Number.isFinite(s.lat) && Number.isFinite(s.lng) && !badLink(s.url);
  if (r.spots !== undefined && !(Array.isArray(r.spots) && r.spots.every(spot))) return '저장한 장소 형식이 잘못됐습니다.';
  if (!Array.isArray(r.settings.allergens) || badCodes(r.settings.allergens)) return '알레르기 코드가 잘못됐습니다.';
  if (!r.customCards.every((c) => isObj(c) && typeof c.id === 'string' && typeof c.title === 'string' && Object.hasOwn(CATEGORIES, c.category))) return '카드 형식이 잘못됐습니다.';
  const edits = [...r.customCards, ...Object.values(r.overrides), ...Object.values(r.notes)];
  if (!edits.every(isObj)) return '기록 형식이 잘못됐습니다.';
  if (edits.some((c) => badLink(c.link))) return '링크는 http 또는 https 주소만 넣을 수 있습니다.';
  if (edits.some((c) => badCodes(c.allergens))) return '알레르기 코드가 잘못됐습니다.';
  if (Object.values(r.notes).some((n) => n.videos !== undefined && !(Array.isArray(n.videos) && n.videos.every(validVideo)))) return '영상 형식이 잘못됐습니다.';
  return '';
}

// base는 읽기만 한다. 수정·숨김·추가는 모두 records에서 온다.
export function mergeCards(base, records) {
  const hidden = new Set(records.hiddenIds);
  return [
    ...base.filter((c) => !hidden.has(c.id)).map((c) => ({ ...c, ...records.overrides[c.id], id: c.id, custom: false })),
    ...records.customCards.map((c) => ({ ...c, custom: true })),
  ];
}

export function filterCards(cards, records, f = {}) {
  return cards.filter((c) => {
    const note = records.notes[c.id] || {};
    if (blocked(c, records.settings)) return false;
    if (f.tab && !TABS[f.tab].includes(c.category)) return false;
    if (f.category && c.category !== f.category) return false;
    if (f.area && !c.areas?.includes(f.area)) return false;
    if (f.place && c.place !== f.place && c.place !== 'both') return false;
    if (f.maxMinutes && !(c.minutes && c.minutes <= f.maxMinutes)) return false;
    if (f.untried && note.tried) return false;
    if (f.liked && note.reaction !== 'good') return false;
    return true;
  });
}

export function recommendable(cards, records, category) {
  return filterCards(cards, records, { category })
    .filter((c) => !(hasAllergy(records.settings) && unconfirmed(c)));
}

// 나이를 적지 않은 카드는 3~4세, 'all'은 모든 나이에 보인다.
export const BASE_AGE = '3~4세';
export const forAge = (cards, age) => cards.filter((c) => c.age === 'all' || (c.age || BASE_AGE) === age);

// 겨울(12~2월)에만 겨울 카드를 고른다. 숨긴 카드와 알레르기 카드는 빠진다.
export function seasonal(cards, records, month = new Date().getMonth() + 1) {
  return [12, 1, 2].includes(month) ? filterCards(cards, records).filter((c) => c.season === 'winter') : [];
}

// 같은 주에는 같은 카드가 나온다. 월요일에 바뀐다.
export function pickOfWeek(list, now = new Date()) {
  if (!list.length) return null;
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000);
  return list[Math.floor((day + 3) / 7) % list.length];
}
