import type { ManuscriptSegment, ParsedPage, SourceDocument } from '../types/review';

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const DOMAIN_SYNONYMS: Record<string, string[]> = {
  mkn: ['icd', 'who', '6a70', '6a60', '6a61', 'bipolar', 'depressive', 'diagnostic'],
  icd: ['mkn', 'who', 'depressive', 'bipolar'],
  deprese: ['depression', 'depressive', 'nice', 'antidepressant', 'cbt', 'kbt', 'ssri'],
  bipolarni: ['bipolar', 'canmat', 'yatham', 'mania', 'hypomania', 'lithium', 'lamotrigine'],
  neurosyfilis: ['neurosyphilis', 'syphilis', 'sti', 'treponema', 'penicillin', 'csf', 'lues'],
  nespavost: ['insomnia', 'sleep', 'cbt-i', 'european insomnia', 'spanku', 'spanek'],
  aliance: ['alliance', 'fluckiger', 'terapeuticky vztah', 'spoluprace'],
  kbt: ['cbt', 'cognitive behavior', 'cuijpers', 'behavioral activation'],
  hospitalizace: ['372/2011', 'souhlas', 'detence', 'ohrozeni', 'zdravotni sluzby'],
  stigma: ['help-seeking', 'vyhledani pomoci', 'bariery', 'stud'],
  rudolf: ['habsburg', 'habsbursky', 'cisar', 'praha', 'melanchol'],
};

function extractSearchTerms(text: string): string[] {
  const norm = normalize(text);
  const rawTokens = norm.match(/[a-z0-9]{3,}/g) ?? [];
  const stopWords = new Set([
    'jako', 'nebo', 'take', 'ktery', 'ktera', 'ktere', 'jsou', 'jeho', 'jejich',
    'tento', 'tato', 'toto', 'vsak', 'proto', 'muze', 'mohou', 'byla', 'bylo',
    'byl', 'jsme', 'jsou', 'pred', 'mezi', 'podle', 'proti', 'voci', 'tedy',
    'velmi', 'vice', 'mene', 'casto', 'pouze', 'prave', 'napr', 'napriklad',
  ]);

  const terms = new Set<string>();
  for (const token of rawTokens) {
    if (stopWords.has(token)) continue;
    terms.add(token);
    if (token.length >= 6) {
      terms.add(token.slice(0, 5));
    }
    for (const [key, syns] of Object.entries(DOMAIN_SYNONYMS)) {
      if (token.includes(key)) {
        for (const s of syns) terms.add(s);
      }
    }
  }
  return Array.from(terms);
}

export interface SourceContextPayload {
  sourceId: string;
  sourceName: string;
  category: string;
  totalPageCount: number;
  isCompleteSource: boolean;
  excerpts: { pageNumber: number; text: string }[];
}

export function buildSegmentSourceContext(
  segment: ManuscriptSegment,
  sources: SourceDocument[],
  pinnedSourceIds: string[] = [],
  maxTotalChars = 55000
): {
  sourcesContext: SourceContextPayload[];
  unavailableSources: string[];
} {
  const unavailableSources = sources
    .filter((s) => s.status === 'needs_ocr' || s.status === 'error' || s.totalChars < 30)
    .map((s) => `${s.name} (${s.status === 'error' ? 'chyba čtení' : 'bez extrahovaného textu / sken'})`);

  const readableSources = sources.filter(
    (s) => s.status !== 'error' && s.pages.length > 0 && s.totalChars >= 30
  );

  if (readableSources.length === 0) {
    return { sourcesContext: [], unavailableSources };
  }

  const terms = extractSearchTerms(segment.heading + ' ' + segment.text);
  const segYears = segment.text.match(/\b(19|20)\d{2}\b/g) ?? [];
  const segNorm = normalize(segment.text + ' ' + segment.heading);

  const scoredSources = readableSources.map((src) => {
    const nameNorm = normalize(src.name);
    let sourceBonus = pinnedSourceIds.includes(src.id) ? 1000 : 0;

    // Bonus if filename tokens (like author name, guideline name, 372) appear in segment
    const nameTokens = nameNorm.match(/[a-z0-9]{3,}/g) ?? [];
    for (const nt of nameTokens) {
      if (nt !== 'pdf' && segNorm.includes(nt)) {
        sourceBonus += 25;
      }
    }
    for (const yr of segYears) {
      if (nameNorm.includes(yr)) {
        sourceBonus += 20;
      }
    }

    const pageScores = src.pages.map((p) => {
      const pNorm = normalize(p.text);
      let score = 0;
      if (p.pageNumber === 1) score += 2; // Title / metadata page helpful
      for (const term of terms) {
        if (pNorm.includes(term)) {
          score += term.length >= 6 ? 3 : 1.5;
        }
      }
      for (const yr of segYears) {
        if (pNorm.includes(yr)) score += 3;
      }
      return { page: p, score };
    });

    const maxPageScore = pageScores.reduce((m, item) => Math.max(m, item.score), 0);
    const totalScore = sourceBonus + maxPageScore;

    return { src, totalScore, pageScores };
  });

  scoredSources.sort((a, b) => b.totalScore - a.totalScore);

  const selectedSources = scoredSources.filter((item, idx) => item.totalScore >= 6 || idx < 4);

  const result: SourceContextPayload[] = [];
  let usedChars = 0;

  for (const item of selectedSources) {
    if (usedChars >= maxTotalChars) break;

    const { src, pageScores } = item;
    const remainingBudget = maxTotalChars - usedChars;

    // If the entire source fits comfortably in budget, include every single page
    if (src.totalChars <= Math.min(42000, remainingBudget)) {
      const nonEmpty = src.pages.filter((p) => p.text.trim().length > 0);
      result.push({
        sourceId: src.id,
        sourceName: src.name,
        category: src.category,
        totalPageCount: src.pageCount,
        isCompleteSource: true,
        excerpts: nonEmpty,
      });
      usedChars += src.totalChars;
      continue;
    }

    // For large guidelines/books, pick top scoring pages + 1 adjacent context page
    const ranked = [...pageScores].sort((a, b) => b.score - a.score);
    const chosenPageNums = new Set<number>([1]);

    for (const r of ranked) {
      if (r.score <= 0 && chosenPageNums.size >= 4) break;
      chosenPageNums.add(r.page.pageNumber);
      if (r.page.pageNumber > 1) chosenPageNums.add(r.page.pageNumber - 1);
      if (r.page.pageNumber < src.pageCount) chosenPageNums.add(r.page.pageNumber + 1);
      if (chosenPageNums.size >= 14) break;
    }

    const excerpts: ParsedPage[] = [];
    for (const p of src.pages) {
      if (!chosenPageNums.has(p.pageNumber) || !p.text.trim()) continue;
      if (usedChars + p.text.length > maxTotalChars) break;
      excerpts.push(p);
      usedChars += p.text.length;
    }

    if (excerpts.length > 0) {
      result.push({
        sourceId: src.id,
        sourceName: src.name,
        category: src.category,
        totalPageCount: src.pageCount,
        isCompleteSource: excerpts.length >= src.pages.filter((p) => p.text.trim()).length,
        excerpts,
      });
    }
  }

  return { sourcesContext: result, unavailableSources };
}

export function buildClinicalHistoricalContext(
  sources: SourceDocument[],
  maxChars = 65000
): { sourcesContextText: string; unavailableSources: string[] } {
  const unavailableSources = sources
    .filter((s) => s.status === 'needs_ocr' || s.status === 'error' || s.totalChars < 30)
    .map((s) => s.name);

  const readable = sources.filter(
    (s) => s.status !== 'error' && s.pages.length > 0 && s.totalChars >= 30
  );

  const keywords = [
    'stigma', 'help-seeking', 'alliance', 'fluckiger', '372/2011', 'souhlas', 'hospitaliz',
    'mkn', 'icd', 'bipolar', 'depress', 'neurosyfil', 'neurosyphilis', 'penicilin', 'penicillin',
    'insomnia', 'spanek', 'cbt', 'kbt', 'behavioral activation', 'cuijpers', 'lithium',
    'antidepressant', 'relapse', 'psychoeduc', 'suicid', 'rudolf',
  ];

  const chunks: string[] = [];
  let usedChars = 0;

  // Allocate proportional budget per readable source so every source is represented
  const perSourceBudget = Math.max(4000, Math.floor(maxChars / Math.max(1, readable.length)));

  for (const src of readable) {
    if (usedChars >= maxChars) break;
    let srcUsed = 0;
    const pickedPages: ParsedPage[] = [];

    const scored = src.pages
      .map((p) => {
        const pNorm = normalize(p.text);
        let score = p.pageNumber <= 2 ? 4 : 0;
        for (const kw of keywords) {
          if (pNorm.includes(kw)) score += 2;
        }
        return { p, score };
      })
      .sort((a, b) => b.score - a.score);

    const chosenSet = new Set<number>();
    for (const item of scored) {
      if (!item.p.text.trim()) continue;
      if (srcUsed + item.p.text.length > perSourceBudget && pickedPages.length > 0) continue;
      chosenSet.add(item.p.pageNumber);
      srcUsed += item.p.text.length;
      if (srcUsed >= perSourceBudget) break;
    }

    for (const p of src.pages) {
      if (chosenSet.has(p.pageNumber)) pickedPages.push(p);
    }

    const textBlock = pickedPages
      .map((p) => `[Zdroj: ${src.name} | Strana ${p.pageNumber}]\n${p.text}`)
      .join('\n\n');

    if (textBlock) {
      chunks.push(`=== ZDROJ: ${src.name} (${src.pageCount} stran) ===\n${textBlock}`);
      usedChars += textBlock.length;
    }
  }

  return {
    sourcesContextText: chunks.join('\n\n----------------------------------------\n\n'),
    unavailableSources,
  };
}

export function buildApaFrontMatter(sources: SourceDocument[]) {
  return sources.map((src) => {
    const firstPages = src.pages.slice(0, 2);
    const lastPage = src.pages.length > 2 ? src.pages[src.pages.length - 1] : null;
    const doiLines = src.pages
      .flatMap((p) => p.text.split('\n'))
      .filter((line) => /doi\.org|10\.\d{4,9}\/|issn|isbn|published|copyright/i.test(line))
      .slice(0, 6);

    const frontText = [
      ...firstPages.map((p) => `[Strana ${p.pageNumber}]\n${p.text.slice(0, 2500)}`),
      lastPage ? `[Poslední strana ${lastPage.pageNumber}]\n${lastPage.text.slice(0, 1200)}` : '',
      doiLines.length ? `[Detekované DOI/ISSN řádky]\n${doiLines.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    return {
      sourceName: src.name,
      category: src.category,
      pageCount: src.pageCount,
      frontText: frontText || 'Bez extrahovaného textu (sken nebo prázdný soubor).',
    };
  });
}
