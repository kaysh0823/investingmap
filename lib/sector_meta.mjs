/** Shared sector labels/paths for hub, cross-sector badges, and hub_index. */
export const SECTOR_META = {
  bigchip: { ko: '삼성전자/하이닉스', en: 'Samsung/SK hynix', shortKo: '삼성/하이닉스', shortEn: 'Samsung/SK hynix', icon: '\uD83C\uDFC6', map: 'bigchip/korea_bigchip_map.html' },
  semi: { ko: '반도체', en: 'Semi', shortKo: '반도체', shortEn: 'Semi', icon: '\uD83D\uDCA0', map: 'semiconductor/korea_semiconductor_map.html' },
  semifront: { ko: '반도체 전공정', en: 'Semiconductor Front-end', shortKo: '전공정', shortEn: 'Front-end', icon: '💠', map: 'semiconductor/korea_semiconductor_front_map.html' },
  semiback: { ko: '반도체 후공정·패키징', en: 'Semiconductor Back-end & Packaging', shortKo: '후공정·패키징', shortEn: 'Back-end', icon: '💠', map: 'semiconductor/korea_semiconductor_back_map.html' },
  elec: { ko: '전기·전자', en: 'Electrical & Electronics', shortKo: '전기·전자', shortEn: 'Electronics', icon: '\uD83D\uDCA1', map: 'elec/korea_elec_map.html' },
  software: { ko: 'IT·소프트웨어', en: 'IT & Software', shortKo: 'IT·SW', shortEn: 'Software', icon: '\uD83D\uDCBB', map: 'software/korea_software_map.html' },
  telecom: { ko: '통신/네트워크', en: 'Telecom', shortKo: '통신/네트워크', shortEn: 'Telecom', icon: '\uD83D\uDCE1', map: 'telecom/korea_telecom_map.html' },
  robot: { ko: '로봇', en: 'Robot', shortKo: '로봇', shortEn: 'Robot', icon: '\uD83E\uDD16', map: 'robot/korea_robot_map.html' },
  auto: { ko: '자동차', en: 'Auto', shortKo: '자동차', shortEn: 'Auto', icon: '\uD83D\uDE97', map: 'auto/korea_auto_map.html' },
  battery: { ko: '2차전지', en: 'Battery', shortKo: '2차전지', shortEn: 'Battery', icon: '\uD83D\uDD0B', map: 'battery/korea_battery_map.html' },
  renewable: { ko: '신재생', en: 'Renewable', shortKo: '신재생', shortEn: 'Renewable', icon: '\uD83C\uDF31', map: 'renewable/korea_renewable_map.html' },
  nuclear: { ko: '원전', en: 'Nuclear', shortKo: '원전', shortEn: 'Nuclear', icon: '\u269B', map: 'nuclear/korea_nuclear_map.html' },
  powergrid: { ko: '전력설비', en: 'Power Equip.', shortKo: '전력설비', shortEn: 'Power', icon: '\uD83D\uDD0C', map: 'powergrid/korea_powergrid_map.html' },
  chemical: { ko: '화학·정유', en: 'Chemicals & Refining', shortKo: '화학·정유', shortEn: 'Chemicals', icon: '\u2697\uFE0F', map: 'chemical/korea_chemical_map.html' },
  metal: { ko: '철강·비철금속', en: 'Steel & Nonferrous', shortKo: '철강·비철금속', shortEn: 'Steel & Nonferrous', icon: '\u2699\uFE0F', map: 'metal/korea_metal_map.html' },
  construction: { ko: '건설/기계', en: 'Construction & Machinery', shortKo: '건설/기계', shortEn: 'Construction & Machinery', icon: '\uD83C\uDFD7\uFE0F', map: 'construction/korea_construction_map.html' },
  ship: { ko: '조선·기자재', en: 'Shipbuilding & Equipment', shortKo: '조선·기자재', shortEn: 'Shipbuilding & Equipment', icon: '\u2693', map: 'ship/korea_ship_map.html' },
  defense: { ko: '방산/우주', en: 'Defense & Space', shortKo: '방산/우주', shortEn: 'Defense & Space', icon: '\uD83D\uDEF0\uFE0F', map: 'defense/korea_defense_map.html' },
  shipping: { ko: '해운·물류', en: 'Shipping & Logistics', shortKo: '해운·물류', shortEn: 'Shipping', icon: '\uD83D\uDEA2', map: 'shipping/korea_shipping_map.html' },
  travel: { ko: '여행·레저·항공', en: 'Travel & Airlines', shortKo: '여행·항공', shortEn: 'Travel', icon: '\u2708\uFE0F', map: 'travel/korea_travel_map.html' },
  kconsume: { ko: '소비/유통', en: 'Consumer/Retail', shortKo: '소비/유통', shortEn: 'Consumer/Retail', icon: '\uD83D\uDED2', map: 'kconsume/korea_kconsume_map.html' },
  kcontent: { ko: '엔터테인먼트·미디어', en: 'Entertainment & Media', shortKo: '엔터테인먼트·미디어', shortEn: 'Entertainment & Media', icon: '\uD83C\uDFAC', map: 'kcontent/korea_kcontent_media_map.html' },
  gaming: { ko: '게임', en: 'Gaming', shortKo: '게임', shortEn: 'Gaming', icon: '🎮', map: 'kcontent/korea_kcontent_game_map.html' },
  cosmetics: { ko: '화장품/미용기기', en: 'Cosmetics', shortKo: '화장품', shortEn: 'Cosmetics', icon: '\uD83D\uDC84', map: 'cosmetics/korea_cosmetics_map.html' },
  medtech: { ko: '의료기기/헬스케어', en: 'MedTech', shortKo: '헬스케어', shortEn: 'MedTech', icon: '\uD83E\uDE7A', map: 'medtech/korea_medtech_map.html' },
  bio: { ko: '바이오', en: 'Bio', shortKo: '바이오', shortEn: 'Bio', icon: '\uD83E\uDDEC', map: 'bio/korea_bio_map.html' },
  holdings: { ko: '지주사', en: 'Holdings', shortKo: '지주사', shortEn: 'Holdings', icon: '🏢', map: 'holdings/korea_holdings_map.html' },
  finance: { ko: '금융', en: 'Finance', shortKo: '금융', shortEn: 'Finance', icon: '\uD83C\uDFE6', map: 'finance/korea_finance_map.html' },
  banking: { ko: '은행', en: 'Banking', shortKo: '은행', shortEn: 'Banking', icon: '🏦', map: 'finance/korea_finance_bank_map.html' },
  securities: { ko: '증권', en: 'Securities', shortKo: '증권', shortEn: 'Securities', icon: '📈', map: 'finance/korea_finance_securities_map.html' },
  insurance: { ko: '보험', en: 'Insurance', shortKo: '보험', shortEn: 'Insurance', icon: '🛡️', map: 'finance/korea_finance_insurance_map.html' },
};

/** Hub / index card order. */
export const HUB_MAP_PATHS = [
  ['bigchip', 'bigchip/korea_bigchip_map.html'],
  ['semifront', 'semiconductor/korea_semiconductor_front_map.html'],
  ['semiback', 'semiconductor/korea_semiconductor_back_map.html'],
  ['elec', 'elec/korea_elec_map.html'],
  ['software', 'software/korea_software_map.html'],
  ['telecom', 'telecom/korea_telecom_map.html'],
  ['robot', 'robot/korea_robot_map.html'],
  ['auto', 'auto/korea_auto_map.html'],
  ['battery', 'battery/korea_battery_map.html'],
  ['renewable', 'renewable/korea_renewable_map.html'],
  ['nuclear', 'nuclear/korea_nuclear_map.html'],
  ['powergrid', 'powergrid/korea_powergrid_map.html'],
  ['chemical', 'chemical/korea_chemical_map.html'],
  ['metal', 'metal/korea_metal_map.html'],
  ['construction', 'construction/korea_construction_map.html'],
  ['ship', 'ship/korea_ship_map.html'],
  ['defense', 'defense/korea_defense_map.html'],
  ['shipping', 'shipping/korea_shipping_map.html'],
  ['travel', 'travel/korea_travel_map.html'],
  ['kconsume', 'kconsume/korea_kconsume_map.html'],
  ['gaming', 'kcontent/korea_kcontent_game_map.html'],
  ['kcontent', 'kcontent/korea_kcontent_media_map.html'],
  ['cosmetics', 'cosmetics/korea_cosmetics_map.html'],
  ['medtech', 'medtech/korea_medtech_map.html'],
  ['bio', 'bio/korea_bio_map.inline.js'],
  ['banking', 'finance/korea_finance_bank_map.html'],
  ['securities', 'finance/korea_finance_securities_map.html'],
  ['insurance', 'finance/korea_finance_insurance_map.html'],
  ['holdings', 'holdings/korea_holdings_map.html'],
];

/** Editable inputs for steps that run before the split pages are generated. */
export const SOURCE_MAP_PATHS = HUB_MAP_PATHS.flatMap(([id, file]) => {
  if (id === 'semifront') return [['semi', SECTOR_META.semi.map]];
  if (id === 'kcontent') return [['kcontent', 'kcontent/korea_kcontent_map.html']];
  if (id === 'banking') return [['finance', SECTOR_META.finance.map]];
  return ['semiback', 'gaming', 'securities', 'insurance'].includes(id) ? [] : [[id, file]];
});
