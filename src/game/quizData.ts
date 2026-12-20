import {quizCategories} from '../../new_quizData';
import {readProgress} from './progress';
import {Category, CourseId, Subcategory, TermData} from './types';

export interface QuizQuestion {
  id: string;
  termId: number;
  category: string;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
}

export const ALL_QUIZ_CATEGORIES: Category[] = quizCategories;

interface QuizTermEntry {
  category: Category;
  subcategory: Subcategory;
  term: TermData;
}

interface TermClusterDef {
  id: string;
  termIds: number[];
  relatedClusterIds?: string[];
  strict?: boolean;
}

const COURSE_CATEGORY_IDS: Record<CourseId, string[]> = {
  neon_city: ['1'],
  foundry: ['2'],
  cyber_vault: ['3'],
  orbital: ['1', '2', '3'],
};

const ALL_ENTRIES: QuizTermEntry[] = quizCategories.flatMap((cat) =>
  cat.subcategories.flatMap((sub) =>
    sub.terms.map((term) => ({
      category: cat,
      subcategory: sub,
      term,
    })),
  ),
);

export const TOTAL_QUIZ_TERM_COUNT = ALL_ENTRIES.length;

const ENTRY_BY_ID = new Map<number, QuizTermEntry>(
  ALL_ENTRIES.map((entry) => [entry.term.id, entry]),
);

// 同じ単元・近い概念ごとの細分化クラスタ（第1優先の誤答プール）
const TERM_CLUSTERS: TermClusterDef[] = [
  // 1-a 情報処理の重要性
  {
    id: 'data_concept',
    termIds: [1, 2, 3, 6],
    relatedClusterIds: ['ict_society', 'data_analytics'],
  },
  {
    id: 'ict_society',
    termIds: [4, 5, 24, 25],
    relatedClusterIds: ['data_concept', 'xr_tech'],
  },
  {
    id: 'data_analytics',
    termIds: [7, 8, 9, 10, 11, 12, 13],
    relatedClusterIds: ['data_concept'],
  },
  {
    id: 'commerce_banking',
    termIds: [17, 18, 19, 20],
    relatedClusterIds: ['auto_id_location', 'ict_society'],
  },
  {
    id: 'auto_id_location',
    termIds: [14, 15, 16],
    relatedClusterIds: ['commerce_banking', 'ict_society'],
  },
  {
    id: 'xr_tech',
    termIds: [21, 22, 23],
    relatedClusterIds: ['ict_society', 'data_analytics'],
  },

  // 1-b コミュニケーションと情報デザイン
  {
    id: 'ui_accessibility',
    termIds: [26, 27, 28, 29, 30, 31],
    relatedClusterIds: ['readability_triad'],
  },
  {
    id: 'readability_triad',
    termIds: [32, 33, 34, 35],
    relatedClusterIds: ['ui_accessibility', 'density_font_units'],
  },
  {
    id: 'density_font_units',
    termIds: [36, 43, 44, 45, 46],
    relatedClusterIds: ['readability_triad', 'color_theory'],
  },
  {
    id: 'color_theory',
    termIds: [37, 38, 39, 40, 41, 42, 47, 48],
    relatedClusterIds: ['density_font_units'],
  },

  // 1-c 情報モラル
  {
    id: 'net_threats_moral',
    termIds: [49, 50, 51, 52, 55],
    relatedClusterIds: ['account_auth_moral', 'privacy_laws'],
  },
  {
    id: 'account_auth_moral',
    termIds: [53, 54, 61, 62],
    relatedClusterIds: ['net_threats_moral', 'privacy_laws'],
  },
  {
    id: 'privacy_laws',
    termIds: [56, 57, 58, 59, 60],
    relatedClusterIds: ['ip_copyright', 'net_threats_moral'],
  },
  {
    id: 'ip_copyright',
    termIds: [63, 64, 65, 66],
    relatedClusterIds: ['privacy_laws'],
  },

  // 2-a コンピュータシステムの概要
  {
    id: 'five_devices_core',
    termIds: [69, 70, 71, 72, 73],
    relatedClusterIds: ['architecture_overview'],
  },
  {
    id: 'architecture_overview',
    termIds: [67, 68, 74],
    relatedClusterIds: ['five_devices_core', 'hardware_components'],
  },
  {
    id: 'memory_hierarchy',
    termIds: [75, 76, 91, 92, 94, 95],
    relatedClusterIds: ['storage_media'],
  },
  {
    id: 'storage_media',
    termIds: [77, 78, 79, 80, 81],
    relatedClusterIds: ['memory_hierarchy'],
  },
  {
    id: 'connection_standards',
    termIds: [85, 86, 87, 88, 89],
    relatedClusterIds: ['hardware_components', 'architecture_overview'],
  },
  {
    id: 'hardware_components',
    termIds: [82, 83, 84, 90, 93],
    relatedClusterIds: ['connection_standards', 'architecture_overview'],
  },
  {
    id: 'binary_data_units',
    termIds: [98, 99, 100, 101],
    relatedClusterIds: ['capacity_units', 'digital_analog'],
  },
  {
    id: 'digital_analog',
    termIds: [96, 97],
    relatedClusterIds: ['ad_conversion', 'binary_data_units'],
  },
  {
    id: 'ad_conversion',
    termIds: [112, 113, 114],
    relatedClusterIds: ['digital_analog', 'binary_data_units'],
  },
  {
    id: 'time_units',
    termIds: [102, 103, 104, 105, 106],
    strict: true,
  },
  {
    id: 'capacity_units',
    termIds: [107, 108, 109, 110, 111],
    strict: true,
  },
  {
    id: 'os_software_types',
    termIds: [115, 117, 118, 125],
    relatedClusterIds: ['software_ops', 'software_licenses'],
  },
  {
    id: 'software_licenses',
    termIds: [121, 122, 123, 124],
    relatedClusterIds: ['os_software_types', 'software_ops'],
  },
  {
    id: 'software_ops',
    termIds: [119, 120, 126, 127],
    relatedClusterIds: ['files_folders', 'os_software_types'],
  },
  {
    id: 'files_folders',
    termIds: [116, 128, 129, 130, 131, 132, 133, 134],
    relatedClusterIds: ['software_ops'],
  },

  // 2-b 情報通信ネットワークの仕組みと構成
  {
    id: 'lan_wifi_wan',
    termIds: [139, 140, 141, 142, 144, 145],
    relatedClusterIds: ['network_infra'],
  },
  {
    id: 'network_infra',
    termIds: [135, 136, 137, 138, 143, 146, 148, 164],
    relatedClusterIds: ['lan_wifi_wan', 'naming_addressing'],
  },
  {
    id: 'naming_addressing',
    termIds: [149, 150, 151, 152, 155],
    relatedClusterIds: ['web_tech', 'network_infra'],
  },
  {
    id: 'web_tech',
    termIds: [147, 153, 154, 156, 157, 158],
    relatedClusterIds: ['naming_addressing', 'email_systems'],
  },
  {
    id: 'email_systems',
    termIds: [159, 160, 161, 162, 163],
    relatedClusterIds: ['email_usage', 'web_tech'],
  },

  // 2-c 情報通信ネットワークの活用
  {
    id: 'transfer_archive',
    termIds: [165, 166, 176, 177],
    relatedClusterIds: ['email_usage', 'filtering_search'],
  },
  {
    id: 'filtering_search',
    termIds: [167, 168, 169, 170],
    relatedClusterIds: ['transfer_archive', 'security_threats_spam'],
  },
  {
    id: 'email_usage',
    termIds: [171, 172, 173, 174, 175],
    relatedClusterIds: ['email_systems', 'transfer_archive'],
  },

  // 2-d 情報セキュリティの確保と法規
  {
    id: 'malware_types',
    termIds: [179, 180, 185, 186, 187, 188, 189],
    relatedClusterIds: ['security_threats_spam'],
  },
  {
    id: 'security_threats_spam',
    termIds: [178, 181, 182, 183, 184],
    relatedClusterIds: ['malware_types', 'security_cia_defense'],
  },
  {
    id: 'security_cia_defense',
    termIds: [190, 191, 192, 193],
    relatedClusterIds: ['security_maintenance', 'auth_access'],
  },
  {
    id: 'security_maintenance',
    termIds: [194, 195, 196, 197, 198],
    relatedClusterIds: ['security_cia_defense', 'software_ops'],
  },
  {
    id: 'auth_access',
    termIds: [199, 200, 201, 202, 203],
    relatedClusterIds: ['crypto', 'security_cia_defense'],
  },
  {
    id: 'crypto',
    termIds: [204, 205, 206],
    relatedClusterIds: ['auth_access', 'security_cia_defense'],
  },

  // 3-a ビジネスと統計
  {
    id: 'data_types_scale',
    termIds: [207, 208, 209, 210],
    relatedClusterIds: ['dispersion_summary', 'stat_methods'],
  },
  {
    id: 'sampling',
    termIds: [211, 212, 213, 214, 215],
    relatedClusterIds: ['dispersion_summary'],
  },
  {
    id: 'dispersion_summary',
    termIds: [216, 217, 218, 219, 220, 221],
    relatedClusterIds: ['data_types_scale', 'sampling'],
  },
  {
    id: 'distribution_plots',
    termIds: [222, 223, 224, 225, 228],
    relatedClusterIds: ['business_charts', 'stat_methods'],
  },
  {
    id: 'stat_methods',
    termIds: [226, 227, 229],
    relatedClusterIds: ['distribution_plots', 'data_types_scale'],
  },

  // 3-b 表・グラフの作成と情報の分析
  {
    id: 'business_charts',
    termIds: [230, 231, 232, 233, 234, 235],
    strict: true,
  },

  // 3-c 問題の発見と解決の方法
  {
    id: 'problem_frameworks',
    termIds: [236, 238, 241, 243, 244, 245, 246],
    relatedClusterIds: ['problem_diagrams'],
  },
  {
    id: 'problem_diagrams',
    termIds: [237, 239, 240, 242],
    relatedClusterIds: ['problem_frameworks', 'programming_basics'],
  },
  {
    id: 'simulation_models',
    termIds: [249, 250, 251, 252],
    strict: true,
  },
  {
    id: 'modeling_sim',
    termIds: [247, 248, 253],
    relatedClusterIds: ['simulation_models'],
  },
  {
    id: 'control_structures',
    termIds: [258, 259, 260],
    relatedClusterIds: ['programming_basics'],
  },
  {
    id: 'programming_basics',
    termIds: [254, 255, 256, 257, 261, 262],
    relatedClusterIds: ['control_structures', 'problem_diagrams'],
  },
];

// 尺度・単位など、同種概念の専用誤答候補（同一単位・同尺度名などを並べる）
const SYNTHETIC_SIBLING_DISTRACTORS: Record<number, string[]> = {
  // 210: 尺度水準 -> ○○尺度を並べる
  210: ['名義尺度', '順序尺度', '間隔尺度', '比例尺度'],
};

// どちらも正解になり得る近接語・同義語・上下位包含の相互除外グループ
const MUTUAL_EXCLUSION_GROUPS: number[][] = [
  [139, 140, 141, 144], // LAN, 無線 LAN, 有線 LAN, Wi-Fi
  [18, 20], // オンラインショッピング, 電子商取引（EC）
  [183, 184], // 迷惑メール, スパムメール
  [75, 91], // 主記憶装置, RAM
  [127, 198], // パッチ, セキュリティパッチ
  [197, 198], // アップデート, セキュリティパッチ
  [199, 200], // 認証, ログイン
  [27, 85], // ユーザインタフェース, インタフェース
  [43, 44], // ドット, 画素
  [15, 86], // 非接触型 IC, RFID
  [11, 12], // 機械学習, 人工知能（AI）
  [135, 146], // 情報通信ネットワーク, インターネット
];

// 一方向除外（特定概念を問う際、その上位総称語が誤答として混ざると両方正解になり得る組み合わせ）
// key = 正解の termId, value = 誤答から除外する termId 配列
const TARGET_EXCLUDES_CANDIDATES: Record<number, number[]> = {
  // 記憶装置 / 補助記憶装置 が具体媒体と並ぶと上位語も正解になり得る
  75: [71],
  76: [71, 77, 78, 80, 81, 95],
  77: [71, 76],
  78: [71, 76],
  80: [71, 76],
  81: [71, 76],
  91: [71],
  92: [71],
  94: [71],
  95: [71, 76],
  // ソフトウェアの上位語
  117: [115],
  118: [115],
  121: [115],
  122: [115],
  123: [115],
  125: [115],
  // ファイルの上位語
  130: [128],
  131: [128],
  // サーバの上位語
  156: [7],
  162: [7],
  // 電子メールの上位語
  160: [159],
  161: [159],
  // マルウェアの上位語
  180: [179],
  185: [179],
  186: [179],
  187: [179],
  188: [179],
  189: [179],
  // 情報セキュリティの上位語
  191: [190],
  192: [190],
  193: [190],
};

const CLUSTER_BY_ID = new Map<string, TermClusterDef>();
const CLUSTER_BY_TERM_ID = new Map<number, TermClusterDef>();
for (const cluster of TERM_CLUSTERS) {
  CLUSTER_BY_ID.set(cluster.id, cluster);
  for (const tid of cluster.termIds) {
    CLUSTER_BY_TERM_ID.set(tid, cluster);
  }
}

const MUTUAL_EXCLUDED_MAP = new Map<number, Set<number>>();
const TARGET_EXCLUDED_MAP = new Map<number, Set<number>>();

function addToMapSet(
  map: Map<number, Set<number>>,
  targetId: number,
  excludedId: number,
) {
  let set = map.get(targetId);
  if (!set) {
    set = new Set<number>();
    map.set(targetId, set);
  }
  set.add(excludedId);
}

for (const group of MUTUAL_EXCLUSION_GROUPS) {
  for (const a of group) {
    for (const b of group) {
      if (a !== b) {
        addToMapSet(MUTUAL_EXCLUDED_MAP, a, b);
        addToMapSet(TARGET_EXCLUDED_MAP, a, b);
      }
    }
  }
}
for (const [targetStr, excludedList] of Object.entries(
  TARGET_EXCLUDES_CANDIDATES,
)) {
  const targetId = Number(targetStr);
  for (const exId of excludedList) {
    addToMapSet(TARGET_EXCLUDED_MAP, targetId, exId);
  }
}

const SUFFIX_PATTERNS = [
  '尺度',
  'モデル',
  '構造',
  '装置',
  'メモリ',
  'ファイル',
  'メール',
  'サーバ',
  'グラフ',
  'チャート',
  '図',
  '分析',
  '法',
  '権',
  '方式',
  '詐欺',
  'ウェア',
  'ライセンス',
  '性',
  '化',
  'LAN',
] as const;

function isAsciiShortSymbol(name: string): boolean {
  return /^[A-Za-z0-9μ\-]{1,6}$/.test(name);
}

function getSharedPatternScore(targetName: string, candName: string): number {
  let score = 0;

  if (targetName.includes('尺度') && candName.includes('尺度')) {
    score += 60;
  }
  if (/^(?:m|μ|n|p|f)s$/.test(targetName) && /^(?:m|μ|n|p|f)s$/.test(candName)) {
    score += 70;
  }
  if (/^(?:K|M|G|T|P)B$/.test(targetName) && /^(?:K|M|G|T|P)B$/.test(candName)) {
    score += 70;
  }

  for (const suffix of SUFFIX_PATTERNS) {
    if (targetName.endsWith(suffix) && candName.endsWith(suffix)) {
      score += 24;
      break;
    }
  }

  if (isAsciiShortSymbol(targetName) && isAsciiShortSymbol(candName)) {
    score += 18;
  }

  return score;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isCandidateAllowed(
  target: QuizTermEntry,
  cand: TermData,
  chosenNames: Set<string>,
  chosenIds: Set<number>,
  descText: string,
): boolean {
  if (cand.id === target.term.id) return false;
  if (cand.name === target.term.name) return false;
  if (chosenNames.has(cand.name) || chosenIds.has(cand.id)) return false;

  const excludedByTarget = TARGET_EXCLUDED_MAP.get(target.term.id);
  if (excludedByTarget?.has(cand.id)) return false;

  // すでに選んだ誤答同士が同義語・重複グループ（例：無線LANとWi-Fiなど）で被らないようにする
  for (const chosenId of chosenIds) {
    if (MUTUAL_EXCLUDED_MAP.get(chosenId)?.has(cand.id)) return false;
  }

  // 問題文（説明）の中に選択肢の用語名がそのまま含まれてヒント/混乱になるケースを抑制
  if (cand.name.length >= 3 && descText.includes(cand.name)) {
    return false;
  }

  return true;
}

function buildDistractors(
  picked: QuizTermEntry,
  cleanDesc: string,
): string[] {
  const chosenNames = new Set<string>([picked.term.name]);
  const chosenIds = new Set<number>([picked.term.id]);
  const distractors: string[] = [];

  const pushDistractor = (name: string, id?: number) => {
    if (chosenNames.has(name)) return;
    chosenNames.add(name);
    if (id !== undefined) chosenIds.add(id);
    distractors.push(name);
  };

  // 0. 尺度などの専用同種誤答候補（名義尺度・順序尺度・間隔尺度・比例尺度など）
  const synthetic = SYNTHETIC_SIBLING_DISTRACTORS[picked.term.id];
  if (synthetic && synthetic.length > 0) {
    for (const name of shuffleArray(synthetic)) {
      pushDistractor(name);
      if (distractors.length >= 3) return distractors;
    }
  }

  const primaryCluster = CLUSTER_BY_TERM_ID.get(picked.term.id);

  // 1. 同一の細分化クラスタ（単位・同系列・近い概念）から最優先抽出
  if (primaryCluster) {
    const primaryCandidates = primaryCluster.termIds
      .map((id) => ENTRY_BY_ID.get(id)?.term)
      .filter((t): t is TermData => Boolean(t));

    for (const item of primaryCandidates
      .map((cand) => ({
        cand,
        score:
          getSharedPatternScore(picked.term.name, cand.name) +
          Math.random() * 10,
      }))
      .sort((a, b) => b.score - a.score)) {
      if (!isCandidateAllowed(picked, item.cand, chosenNames, chosenIds, cleanDesc)) {
        continue;
      }
      pushDistractor(item.cand.name, item.cand.id);
      if (distractors.length >= 3) return distractors;
    }

    // 2. 隣接・関連クラスタから補完
    if (primaryCluster.relatedClusterIds) {
      const relatedPool: TermData[] = [];
      for (const relId of primaryCluster.relatedClusterIds) {
        const relCluster = CLUSTER_BY_ID.get(relId);
        if (!relCluster) continue;
        for (const id of relCluster.termIds) {
          const entry = ENTRY_BY_ID.get(id);
          if (entry) relatedPool.push(entry.term);
        }
      }
      for (const item of relatedPool
        .map((cand) => ({
          cand,
          score:
            getSharedPatternScore(picked.term.name, cand.name) +
            (cand.rarity === picked.term.rarity ? 3 : 0) +
            Math.random() * 10,
        }))
        .sort((a, b) => b.score - a.score)) {
        if (
          !isCandidateAllowed(
            picked,
            item.cand,
            chosenNames,
            chosenIds,
            cleanDesc,
          )
        ) {
          continue;
        }
        pushDistractor(item.cand.name, item.cand.id);
        if (distractors.length >= 3) return distractors;
      }
    }
  }

  // 3. 同単元（同一サブカテゴリ）内の近い語形・同レアリティ優先で補完
  for (const item of picked.subcategory.terms
    .map((cand) => ({
      cand,
      score:
        getSharedPatternScore(picked.term.name, cand.name) +
        (cand.rarity === picked.term.rarity ? 4 : 0) +
        Math.random() * 8,
    }))
    .sort((a, b) => b.score - a.score)) {
    if (
      !isCandidateAllowed(picked, item.cand, chosenNames, chosenIds, cleanDesc)
    ) {
      continue;
    }
    pushDistractor(item.cand.name, item.cand.id);
    if (distractors.length >= 3) return distractors;
  }

  // 4. 万一不足した場合の同大カテゴリ補完
  for (const cand of shuffleArray(
    picked.category.subcategories.flatMap((s) => s.terms),
  )) {
    if (!isCandidateAllowed(picked, cand, chosenNames, chosenIds, cleanDesc)) {
      continue;
    }
    pushDistractor(cand.name, cand.id);
    if (distractors.length >= 3) return distractors;
  }

  // 5. 最後のセーフティ（除外条件で3件に満たない万一のフォールバック）
  if (distractors.length < 3) {
    for (const cand of shuffleArray(picked.subcategory.terms)) {
      if (cand.id !== picked.term.id && cand.name !== picked.term.name) {
        pushDistractor(cand.name, cand.id);
        if (distractors.length >= 3) break;
      }
    }
  }

  return distractors.slice(0, 3);
}

export function pickNextQuizQuestion(
  usedIds: Set<string>,
  courseId: CourseId = 'orbital',
  revengeMode = false,
): QuizQuestion {
  const allowedCatIds = COURSE_CATEGORY_IDS[courseId] ?? ['1', '2', '3'];
  const courseEntries = ALL_ENTRIES.filter((entry) =>
    allowedCatIds.includes(entry.category.id),
  );
  const effectiveEntries = courseEntries.length > 0 ? courseEntries : ALL_ENTRIES;

  let pool = effectiveEntries.filter(
    (entry) => !usedIds.has(String(entry.term.id)),
  );
  if (pool.length === 0) {
    for (const entry of effectiveEntries) {
      usedIds.delete(String(entry.term.id));
    }
    pool = effectiveEntries;
  }

  let picked: QuizTermEntry;
  if (revengeMode) {
    const progress = readProgress();
    const scored = pool.map((entry) => {
      const solved = progress.solvedTermCounts[entry.term.id] ?? 0;
      const wrong = progress.wrongTermCounts[entry.term.id] ?? 0;
      const attempts = solved + wrong;
      const wrongRate = attempts > 0 ? wrong / attempts : 0;
      const isUnsolved = solved === 0;
      const hasWrong = wrong > 0;
      // Strongly prioritize high wrong-rate questions and low/unanswered terms
      const scarcityBoost =
        attempts === 0 ? 18 : attempts === 1 ? 10 : attempts === 2 ? 5 : 0;
      const accuracyPenalty =
        wrongRate * 32 +
        Math.max(0, wrong - solved) * 6 +
        (hasWrong ? 5 : 0) +
        (isUnsolved ? 12 : 0);
      const priority = Math.max(0, accuracyPenalty + scarcityBoost);
      return {entry, priority};
    });

    const active = scored.filter((item) => item.priority > 0);
    if (active.length > 0) {
      active.sort((a, b) => b.priority - a.priority);
      // Sample with strong weight from the highest-priority slice so weak/unseen items dominate
      const topSliceCount = Math.max(6, Math.ceil(active.length * 0.35));
      const candidates = active.slice(0, topSliceCount);
      const weights = candidates.map((item) => Math.pow(item.priority, 1.35));
      const totalWeight = weights.reduce((sum, w) => sum + w, 0);
      let roll = Math.random() * totalWeight;
      picked = candidates[candidates.length - 1].entry;
      for (let i = 0; i < candidates.length; i++) {
        roll -= weights[i];
        if (roll <= 0) {
          picked = candidates[i].entry;
          break;
        }
      }
    } else {
      picked = pool[Math.floor(Math.random() * pool.length)];
    }
  } else {
    picked = pool[Math.floor(Math.random() * pool.length)];
  }
  usedIds.add(String(picked.term.id));

  const descriptions =
    picked.term.descriptions.length > 0
      ? picked.term.descriptions
      : [picked.term.name];
  const rawDesc = descriptions[Math.floor(Math.random() * descriptions.length)];
  const cleanDesc = rawDesc.trim().replace(/。+$/, '');

  const distractors = buildDistractors(picked, cleanDesc);

  const shuffledChoices = shuffleArray([
    picked.term.name,
    ...distractors,
  ]) as [string, string, string, string];
  const correctIndex = shuffledChoices.indexOf(picked.term.name) as
    | 0
    | 1
    | 2
    | 3;

  return {
    id: `term-${picked.term.id}`,
    termId: picked.term.id,
    category: `${picked.category.title} · ${picked.subcategory.title}`,
    question: `「${cleanDesc}」は何を説明したもの？`,
    choices: shuffledChoices,
    correctIndex,
  };
}
