// 출처: 식품 등의 표시·광고에 관한 법률 시행규칙 [별표 2] <개정 2024. 12. 30.> Ⅰ.1.가
export const SOURCE = {
  label: '식품표시광고법 시행규칙 별표2 (개정 2024.12.30)',
  url: 'https://www.law.go.kr/LSW/flDownload.do?flSeq=156389449&bylClsCd=110201',
  checked: '2026-12-29',
};

export const ALLERGENS = [
  ['egg', '알류(가금류)'], ['milk', '우유'], ['buckwheat', '메밀'], ['peanut', '땅콩'], ['soy', '대두'],
  ['wheat', '밀'], ['mackerel', '고등어'], ['crab', '게'], ['shrimp', '새우'], ['pork', '돼지고기'],
  ['peach', '복숭아'], ['tomato', '토마토'], ['sulfite', '아황산류'], ['walnut', '호두'], ['chicken', '닭고기'],
  ['beef', '쇠고기'], ['squid', '오징어'], ['shellfish', '조개류(굴·전복·홍합 포함)'], ['pinenut', '잣'],
];

export const CODES = new Set(ALLERGENS.map(([c]) => c));
export const label = (code) => ALLERGENS.find(([c]) => c === code)?.[1] || code;

// 흔히 묶어 부르는 이름. 아몬드처럼 목록에 없는 것은 '기타 재료'에 직접 적어야 한다.
export const GROUPS = [
  ['견과류(땅콩·호두·잣)', ['peanut', 'walnut', 'pinenut']],
  ['갑각류(게·새우)', ['crab', 'shrimp']],
];

export const isFood = (card) => card.category === 'food' || card.category === 'snack';
export const otherTerms = (settings) => String(settings.otherAllergens || '').split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
export const hasAllergy = (settings) => settings.allergens.length > 0 || otherTerms(settings).length > 0;

export const unconfirmed = (card) => isFood(card) && (!card.allergenChecked || !String(card.ingredients || '').trim());

export function blocked(card, settings) {
  if ((card.allergens || []).some((c) => settings.allergens.includes(c))) return true;
  // 음식이 아닌 카드는 노는 방법의 일상 표현("크게" 등)에 걸리지 않게 이름·설명·준비물만 본다.
  const fields = isFood(card)
    ? [card.title, card.desc, card.ingredients, ...(card.steps || []), card.cut, card.storage]
    : [card.title, card.desc, card.materials];
  const text = fields.filter(Boolean).join(' ').toLowerCase();
  return otherTerms(settings).some((t) => text.includes(t.toLowerCase()));
}
