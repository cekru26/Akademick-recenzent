import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const app = express();
app.use(express.json({ limit: '25mb' }));

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Chybí klíč GEMINI_API_KEY. Zkontrolujte prosím nastavení v panelu Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isQuota429Error(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('rate limit');
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'Neplatný nebo neautorizovaný klíč GEMINI_API_KEY. Zkontrolujte prosím nastavení klíče v Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Došlo k překročení bezplatné kvóty dotazů Gemini API (429 RESOURCE_EXHAUSTED). Zkuste chvíli počkat nebo v panelu Settings > Secrets připojte API klíč s aktivní fakturací pro vyšší limity.',
    };
  }
  if (lower.includes('503') || lower.includes('high demand')) {
    return {
      status: 503,
      message:
        'Model Gemini je momentálně dočasně přetížen (503). Zkuste prosím akci za několik sekund zopakovat.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Požadovaný model nebyl nalezen: ${raw}`,
    };
  }
  if (lower.includes('entity too large') || lower.includes('payload') || lower.includes('413')) {
    return {
      status: 413,
      message: 'Odeslaná dávka dat je příliš velká. Zkuste kontrolovat méně zdrojů najednou.',
    };
  }
  if (lower.includes('gemini_api_key')) {
    return { status: 500, message: raw };
  }
  return {
    status: 500,
    message: `Chyba při komunikaci s Gemini API: ${raw}`,
  };
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const isTransientNetwork =
        msg.includes('503') ||
        msg.includes('high demand') ||
        msg.includes('econnreset') ||
        msg.includes('fetch failed');
      if (!isTransientNetwork || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  throw lastError;
}

interface ModelInteractionParams {
  input: unknown;
  system_instruction?: string;
  generation_config?: { thinking_level?: 'minimal' | 'low' | 'medium' | 'high' };
  store?: boolean;
  response_format?: unknown;
}

type InteractionCreateBody = Parameters<GoogleGenAI['interactions']['create']>[0];

let primaryCooldownUntil = 0;

async function runInteractionWithFallback(
  ai: GoogleGenAI,
  params: ModelInteractionParams
): Promise<{ output_text?: string }> {
  if (Date.now() >= primaryCooldownUntil) {
    try {
      const res = await withTransientRetry(
        () =>
          ai.interactions.create(
            { ...params, model: PRIMARY_MODEL } as InteractionCreateBody,
            { retries: { strategy: 'none' } }
          ),
        1
      );
      return res as { output_text?: string };
    } catch (err) {
      if (!isQuota429Error(err)) {
        throw err;
      }
      primaryCooldownUntil = Date.now() + 60_000;
    }
  }

  const fallbackParams: ModelInteractionParams = {
    input: params.input,
    system_instruction: params.system_instruction,
    store: params.store,
    response_format: params.response_format,
  };

  const res = await withTransientRetry(
    () =>
      ai.interactions.create(
        { ...fallbackParams, model: FALLBACK_MODEL } as InteractionCreateBody,
        { retries: { strategy: 'none' } }
      ),
    2
  );
  return res as { output_text?: string };
}

function safeParseJson<T>(rawText: string | undefined, fallbackMsg: string): T {
  if (!rawText) {
    throw new Error(fallbackMsg);
  }
  const trimmed = rawText.trim();
  const cleaned = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function setupSse(res: Response) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
    }
    clearInterval(timer);
  });

  const timer = setInterval(() => {
    if (!closed && !res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 4000);

  return {
    sendResult(data: unknown) {
      clearInterval(timer);
      if (!closed && !res.writableEnded) {
        res.write(`event: result\ndata: ${JSON.stringify(data)}\n\n`);
        res.end();
      }
    },
    sendError(status: number, message: string) {
      clearInterval(timer);
      if (!closed && !res.writableEnded) {
        res.write(`event: api_error\ndata: ${JSON.stringify({ status, error: message })}\n\n`);
        res.end();
      }
    },
  };
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
});

app.post('/api/ocr-pages', async (req: Request, res: Response) => {
  try {
    const { sourceName, pages } = req.body as {
      sourceName?: string;
      pages?: { pageNumber: number; imageBase64: string; mimeType: string }[];
    };

    if (!sourceName || !Array.isArray(pages) || pages.length === 0) {
      res.status(400).json({ error: 'Chybí název dokumentu nebo obrázky stránek pro OCR.' });
      return;
    }

    const ai = getAiClient();
    const contentBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [
      {
        type: 'text',
        text: `Přepiš přesně a doslovně veškerý čitelný text z těchto naskenovaných stránek dokumentu "${sourceName}". Zachovej původní jazyk, čísla, citace i tabulky. Ke každému obrázku uveď správné číslo stránky.`,
      },
    ];

    for (const p of pages) {
      contentBlocks.push({
        type: 'text',
        text: `Následuje strana ${p.pageNumber}:`,
      });
      contentBlocks.push({
        type: 'image',
        mime_type: p.mimeType || 'image/jpeg',
        data: p.imageBase64,
      });
    }

    const interaction = await runInteractionWithFallback(ai, {
      input: contentBlocks,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            pages: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  pageNumber: { type: 'integer' },
                  text: { type: 'string' },
                },
                required: ['pageNumber', 'text'],
              },
            },
          },
          required: ['pages'],
        },
      },
    });

    const parsed = safeParseJson<{ pages: { pageNumber: number; text: string }[] }>(
      interaction.output_text,
      'Model nevrátil žádný přepsaný text z OCR.'
    );
    res.json(parsed);
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/review/segment', async (req: Request, res: Response) => {
  const sse = setupSse(res);
  try {
    const {
      assignmentBrief,
      segment,
      sourcesContext,
      unavailableSources,
    } = req.body as {
      assignmentBrief?: string;
      segment?: { id: string; heading: string; pageNumber: number; text: string };
      sourcesContext?: {
        sourceId: string;
        sourceName: string;
        category: string;
        totalPageCount: number;
        isCompleteSource: boolean;
        excerpts: { pageNumber: number; text: string }[];
      }[];
      unavailableSources?: string[];
    };

    if (!segment?.text) {
      sse.sendError(400, 'Chybí text kontrolovaného odstavce.');
      return;
    }

    const ai = getAiClient();

    const formattedSources = (sourcesContext ?? [])
      .map((src) => {
        const completenessNote = src.isCompleteSource
          ? `Kompletní text (${src.totalPageCount} stran)`
          : `Relevantní výběr stran z celkem ${src.totalPageCount} stran (neúplný výřez — pokud potřebné tvrzení není v těchto stranách, výslovně uveď, že zbylé strany nebyly v této dávce načteny)`;
        const pagesText = src.excerpts
          .map((ex) => `[Zdroj: ${src.sourceName} | Strana/Snímek ${ex.pageNumber}]\n${ex.text}`)
          .join('\n\n');
        return `=== ZDROJ: ${src.sourceName} (${src.category}, ${completenessNote}) ===\n${pagesText}`;
      })
      .join('\n\n----------------------------------------\n\n');

    const unavailableInfo =
      unavailableSources && unavailableSources.length > 0
        ? `UPOZORNĚNÍ NA NEDOSTUPNÉ NEBO NEČITELNÉ ZDROJE (nebyly načteny nebo nemají extrahovatelný text): ${unavailableSources.join(', ')}`
        : 'Všechny nahrané zdroje v knihovně mají extrahovaný text.';

    const systemInstruction = `Jsi nezávislý odborný recenzent akademických prací se specializací na klinickou psychologii, psychiatrii, metodologii výzkumu, historii medicíny a akademické citování podle APA 7.
Tvým úkolem je provést přísnou, větu po větě jdoucí kontrolu části seminární práce v češtině proti přiloženým výtahům ze zdrojů.

ZÁVAZNÁ PRAVIDLA KONTROLY:
1. NULOVÁ HALUCINACE: Cituj VÝHRADNĚ autentické úryvky a čísla stran/snímků, které skutečně vidíš v dodaných blocích [Zdroj: ... | Strana/Snímek X]. Nikdy si nevymýšlej čísla stran ani nedoplňuj citace z paměti. Pokud zdroj nebyl přiložen nebo neměl potřebnou stranu v poskytnutém výřezu, nastav verdikt "source_unavailable" a otevřeně na to upozorni.
2. METODOLOGICKÁ A KLINICKÁ PŘESNOST:
   - Ověř věrnost interpretace výsledků výzkumů, metaanalýz, tabulek a statistik (např. rozdíl korelace vs. kauzalita, velikost účinku, omezení studií).
   - Ověř diagnostický kontext: přísně hlídej, zda doporučení určená pro jednu poruchu (např. unipolární depresivní porucha) nejsou neoprávněně přenášena na jinou (např. bipolární porucha I./II. typu, organická psychická porucha, neurosyfilis).
   - Ověř shodu s MKN-11, diagnostikou/léčbou neurosyfilis, farmakoterapií deprese a bipolární poruchy, léčbou nespavosti, KBT/behaviorální aktivací, terapeutickou aliancí, suicidálním rizikem a podmínkami nedobrovolné hospitalizace podle českého zákona č. 372/2011 Sb.
3. ROZLIŠENÍ HISTORIE A VLASTNÍ ÚVAHY:
   - Každou větu/tvrzení zařaď do kategorie: "fact_citation", "clinical_recommendation", "historical_fact", "historian_interpretation", "retrospective_hypothesis", "authors_reflection", nebo "legal_norm".
   - Vlastní úvaha autorky je explicitním požadavkem zadání seminární práce! Neoznačuj vlastní psychologickou úvahu za "nepodložené tvrzení" jen proto, že není doslovně v citovaném zdroji — pokud je logická, klinicky ukotvená a nepřekračuje dostupná historická fakta, použij verdikt "valid_author_reflection". Pokud však autorka překračuje meze toho, co lze z historie oprávněně usuzovat, upozorni na to v poli historicalEpistemicNote a navrhni zpřesnění.
4. PRAVDIVOST VS. CITOVANÉ PODLOŽENÍ: Pokud je tvrzení obecně pravdivé, ale v textu není podloženo uvedeným zdrojem (nebo odkazuje na chybný zdroj), uveď verdikt "unsubstantiated" nebo "misattributed" a vysvětli proč.
5. VŠECHNA POLE PIŠ ČESKY (kromě doslovných anglických úryvků z cizojazyčných zdrojů v poli authenticQuote).`;

    const userPrompt = `ZADÁNÍ SEMINÁRNÍ PRÁCE:
${assignmentBrief || 'Seminární práce z klinické psychologie o historické osobnosti (Rudolf II. Habsburský) a návrhu současné péče.'}

${unavailableInfo}

KONTROLOVANÝ ÚSEK PRÁCE (Sekce: "${segment.heading}", Strana v práci: ${segment.pageNumber}):
"""
${segment.text}
"""

DOSTUPNÉ ZDROJE PRO KONTROLU:
${formattedSources || 'Žádné zdrojové dokumenty nebyly pro tento úsek poskytnuty.'}

Rozeber VŠECHNA tvrzení a věty v kontrolovaném úseku postupně větu po větě. Nevynechávej žádné odborné, právní ani historické tvrzení.`;

    const interaction = await runInteractionWithFallback(ai, {
      input: userPrompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'medium' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            unavailableSourcesWarning: {
              type: 'string',
              description:
                'Výslovné upozornění, pokud některý zdroj citovaný v tomto úseku chybí, je nečitelný nebo byl poskytnut jen jako částečný výřez.',
            },
            summaryNote: {
              type: 'string',
              description: 'Stručné celkové shrnutí kvality a přesnosti tohoto odstavce.',
            },
            claims: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  sentence: { type: 'string', description: 'Doslovná věta nebo tvrzení z práce.' },
                  claimCategory: {
                    type: 'string',
                    enum: [
                      'fact_citation',
                      'clinical_recommendation',
                      'historical_fact',
                      'historian_interpretation',
                      'retrospective_hypothesis',
                      'authors_reflection',
                      'legal_norm',
                    ],
                  },
                  verdict: {
                    type: 'string',
                    enum: [
                      'verified',
                      'partially_accurate',
                      'distorted_or_overgeneralized',
                      'unsubstantiated',
                      'misattributed',
                      'source_unavailable',
                      'valid_author_reflection',
                    ],
                  },
                  citedSourcesInText: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  evidence: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        sourceName: { type: 'string' },
                        pageOrSlide: { type: 'string' },
                        authenticQuote: { type: 'string' },
                        alignmentNote: { type: 'string' },
                      },
                      required: ['sourceName', 'pageOrSlide', 'authenticQuote', 'alignmentNote'],
                    },
                  },
                  clinicalAndMethodologicalNote: { type: 'string' },
                  historicalEpistemicNote: { type: 'string' },
                  recommendedFix: { type: 'string' },
                },
                required: [
                  'sentence',
                  'claimCategory',
                  'verdict',
                  'citedSourcesInText',
                  'evidence',
                  'clinicalAndMethodologicalNote',
                  'historicalEpistemicNote',
                  'recommendedFix',
                ],
              },
            },
          },
          required: ['unavailableSourcesWarning', 'summaryNote', 'claims'],
        },
      },
    });

    const parsed = safeParseJson<{
      unavailableSourcesWarning: string;
      summaryNote: string;
      claims: unknown[];
    }>(interaction.output_text, 'Model nevrátil strukturovanou recenzi odstavce.');

    sse.sendResult({
      segmentId: segment.id,
      analyzedAt: Date.now(),
      sourcesConsulted: (sourcesContext ?? []).map((s) => ({
        sourceId: s.sourceId,
        sourceName: s.sourceName,
        pagesUsed: s.excerpts.map((e) => e.pageNumber),
      })),
      ...parsed,
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    sse.sendError(status, message);
  }
});

app.post('/api/review/clinical-historical', async (req: Request, res: Response) => {
  const sse = setupSse(res);
  try {
    const {
      assignmentBrief,
      manuscriptText,
      sourcesContextText,
      unavailableSources,
    } = req.body as {
      assignmentBrief?: string;
      manuscriptText?: string;
      sourcesContextText?: string;
      unavailableSources?: string[];
    };

    if (!manuscriptText) {
      sse.sendError(400, 'Chybí text seminární práce pro klinický a historický audit.');
      return;
    }

    const ai = getAiClient();

    const clinicalDomains = [
      '1. Vyhledání odborné pomoci a bariéry v přístupu k psychiatrické péči (stigma)',
      '2. Terapeutická aliance a práce s nedůvěřivým pacientem',
      '3. Posouzení suicidálního rizika a podmínky hospitalizace bez souhlasu pacienta dle české legislativy (zákon č. 372/2011 Sb.)',
      '4. Psychiatrické a psychologické vyšetření',
      '5. Diagnostické požadavky MKN-11',
      '6. Diferenciální diagnostika depresivní poruchy, bipolární poruchy I. a II. typu a organicky podmíněných obtíží',
      '7. Diagnostika a léčba neurosyfilis',
      '8. Biopsychosociální model a zohlednění historického a kulturního kontextu',
      '9. Farmakoterapie depresivní a bipolární poruchy',
      '10. Léčba nespavosti',
      '11. Interpretace výsledků metaanalýz zaměřených na účinnost psychoterapie',
      '12. Kognitivně-behaviorální terapie a behaviorální aktivace',
      '13. Psychoterapeutická práce s podezíravostí a nedůvěřivostí',
      '14. Dlouhodobá péče, psychoedukace a prevence relapsu',
    ];

    const systemInstruction = `Jsi nezávislý klinický psycholog, psychiatr a metodolog výzkumu provádějící celkový odborný a epistemologický audit seminární práce.
Musíš zhodnotit VŠECH 14 předepsých klinických a odborných oblastí (včetně případného neoprávněného přenosu léčebných doporučení z jedné poruchy na druhou, např. deprese vs. bipolární porucha vs. organická příčina/neurosyfilis).
Současně proveď důslednou epistemologickou analýzu práce s historií a rozliš:
- historical_fact (historicky doložená skutečnost),
- historian_interpretation (interpretace historiků),
- clinical_knowledge (současný odborný poznatek),
- retrospective_hypothesis (retrospektivní diagnostická hypotéza),
- authors_reflection (vlastní psychologická úvaha autorky).
Přísně posuď, kde autorka nepřekračuje hranice dostupných historických dat a kde už naopak dochází k nepodložené spekulaci ("overreach").
Pokud některé zdroje nebyly dostupné nebo byly poskytnuty jen ve výřezu, výslovně to zohledni a nikdy si nevymýšlej fakta ze zdrojů, které nevidíš.`;

    const prompt = `ZADÁNÍ PRÁCE:
${assignmentBrief || 'Neuvedeno'}

NEDOSTUPNÉ ZDROJE:
${unavailableSources?.length ? unavailableSources.join(', ') : 'Žádné'}

TEXT SEMINÁRNÍ PRÁCE:
"""
${manuscriptText}
"""

RELEVANTNÍ PODKLADY ZE ZDROJŮ:
"""
${sourcesContextText || 'Žádné zdroje nebyly nahrány.'}
"""

Zhodnoť povinně všech těchto 14 oblastí v poli clinicalAudit.domains:
${clinicalDomains.join('\n')}

A následně vypracuj historicalAudit s oddělením všech 5 epistemologických vrstev a upozorněním na případná překročení historických důkazů.`;

    const interaction = await runInteractionWithFallback(ai, {
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'medium' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            clinicalAudit: {
              type: 'object',
              properties: {
                overallAssessment: { type: 'string' },
                domains: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      domain: { type: 'string' },
                      coverageStatus: {
                        type: 'string',
                        enum: ['adequate', 'partial', 'missing', 'inaccurate'],
                      },
                      findings: { type: 'string' },
                      crossDisorderTransferRisk: { type: 'string' },
                      supportingSources: { type: 'string' },
                      recommendation: { type: 'string' },
                    },
                    required: [
                      'domain',
                      'coverageStatus',
                      'findings',
                      'crossDisorderTransferRisk',
                      'supportingSources',
                      'recommendation',
                    ],
                  },
                },
              },
              required: ['overallAssessment', 'domains'],
            },
            historicalAudit: {
              type: 'object',
              properties: {
                overallAssessment: { type: 'string' },
                overreachWarnings: {
                  type: 'array',
                  items: { type: 'string' },
                },
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      statement: { type: 'string' },
                      layer: {
                        type: 'string',
                        enum: [
                          'historical_fact',
                          'historian_interpretation',
                          'clinical_knowledge',
                          'retrospective_hypothesis',
                          'authors_reflection',
                        ],
                      },
                      boundaryAssessment: {
                        type: 'string',
                        enum: ['appropriate', 'caution', 'overreach'],
                      },
                      commentary: { type: 'string' },
                    },
                    required: ['statement', 'layer', 'boundaryAssessment', 'commentary'],
                  },
                },
              },
              required: ['overallAssessment', 'overreachWarnings', 'items'],
            },
          },
          required: ['clinicalAudit', 'historicalAudit'],
        },
      },
    });

    const parsed = safeParseJson<{
      clinicalAudit: Record<string, unknown>;
      historicalAudit: Record<string, unknown>;
    }>(interaction.output_text, 'Model nevrátil výsledky klinického a historického auditu.');

    const now = Date.now();
    sse.sendResult({
      clinicalAudit: { analyzedAt: now, ...parsed.clinicalAudit },
      historicalAudit: { analyzedAt: now, ...parsed.historicalAudit },
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    sse.sendError(status, message);
  }
});

app.post('/api/review/apa7', async (req: Request, res: Response) => {
  const sse = setupSse(res);
  try {
    const { manuscriptText, referenceListText, sourceFrontMatter } = req.body as {
      manuscriptText?: string;
      referenceListText?: string;
      sourceFrontMatter?: {
        sourceName: string;
        category: string;
        pageCount: number;
        frontText: string;
      }[];
    };

    if (!manuscriptText) {
      sse.sendError(400, 'Chybí text práce pro kontrolu citací APA 7.');
      return;
    }

    const ai = getAiClient();

    const formattedMeta = (sourceFrontMatter ?? [])
      .map(
        (s) =>
          `=== NAHRANÝ ZDROJ: ${s.sourceName} (${s.category}, ${s.pageCount} stran) ===\n${s.frontText}`
      )
      .join('\n\n');

    const systemInstruction = `Jsi expert na akademické citování podle normy APA 7 (7th edition) v českém i anglickém akademickém prostředí.
Pečlivě zkontroluj:
1. Zda každá citace v textu práce odkazuje na správný zdroj a je uvedena v seznamu literatury.
2. Zda seznam literatury neobsahuje položky, které v textu vůbec nejsou citovány.
3. Zda jména autorů, roky vydání, názvy publikací, názvy časopisů, ročníky, čísla, rozsahy stran a DOI v seznamu literatury i v textu přesně odpovídají metadatům z nahraných zdrojových dokumentů.
4. Zda zápis splňuje formální pravidla APA 7 (kurzíva u názvů knih a časopisů/ročníků, formát https://doi.org/..., psaní velkých písmen u článků vs. časopisů, použití "et al." / "a kol.", "&" vs. "a", citování právních předpisů a prezentací).
Uváděj pouze skutečně ověřitelné nesrovnalosti na základě poskytnutých dokumentů.`;

    const prompt = `TEXT PRÁCE (pro extrakci citací v textu):
"""
${manuscriptText}
"""

VYČLENĚNÝ SEZNAM LITERATURY (pokud nebyl rozpoznán automaticky, hledej jej na konci textu práce):
"""
${referenceListText || 'Seznam literatury nebyl automaticky oddělen — hledej jej v závěru textu práce výše.'}
"""

ÚVODNÍ A BIBLIOGRAFICKÉ STRANY NAHRANÝCH ZDROJŮ:
"""
${formattedMeta || 'Žádné zdrojové soubory nebyly nahrány.'}
"""`;

    const interaction = await runInteractionWithFallback(ai, {
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'medium' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            totalInTextCitations: { type: 'integer' },
            totalReferenceEntries: { type: 'integer' },
            discrepancies: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  citationOrEntry: { type: 'string' },
                  issueType: {
                    type: 'string',
                    enum: [
                      'missing_in_reference_list',
                      'unused_in_text',
                      'metadata_mismatch',
                      'apa7_format_error',
                      'source_not_uploaded',
                    ],
                  },
                  expectedFromSource: { type: 'string' },
                  details: { type: 'string' },
                  correctedApa7: { type: 'string' },
                },
                required: [
                  'citationOrEntry',
                  'issueType',
                  'expectedFromSource',
                  'details',
                  'correctedApa7',
                ],
              },
            },
            verifiedEntries: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: [
            'summary',
            'totalInTextCitations',
            'totalReferenceEntries',
            'discrepancies',
            'verifiedEntries',
          ],
        },
      },
    });

    const parsed = safeParseJson<Record<string, unknown>>(
      interaction.output_text,
      'Model nevrátil výsledek auditu APA 7.'
    );

    sse.sendResult({
      analyzedAt: Date.now(),
      ...parsed,
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    sse.sendError(status, message);
  }
});

// Ensure /api/* always returns JSON on framework/body-parser errors (never HTML)
app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const { status, message } = formatGeminiError(err);
  res.status(status).json({ error: message });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
