import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type {
  ClaimCategory,
  ClaimVerdict,
  ManuscriptSegment,
  SegmentReviewResult,
  SourceDocument,
} from '../types/review';

interface SentenceReviewViewProps {
  segments: ManuscriptSegment[];
  sources: SourceDocument[];
  segmentResults: Record<string, SegmentReviewResult>;
  isBatchRunning: boolean;
  batchProgress: { current: number; total: number } | null;
  analyzingSegmentId: string | null;
  errorMessage: string | null;
  onAnalyzeSegment: (segment: ManuscriptSegment, pinnedSourceIds: string[]) => Promise<void>;
  onStartBatchReview: () => Promise<void>;
  onStopBatchReview: () => void;
  onGoToLibrary: () => void;
}

const VERDICT_META: Record<
  ClaimVerdict,
  { label: string; textClass: string; surfaceClass: string }
> = {
  verified: {
    label: 'Ověřeno ve zdroji',
    textClass: 'text-emerald-800',
    surfaceClass: 'bg-emerald-50 border-emerald-200',
  },
  valid_author_reflection: {
    label: 'Přiměřená vlastní úvaha',
    textClass: 'text-blue-900',
    surfaceClass: 'bg-blue-50 border-blue-200',
  },
  partially_accurate: {
    label: 'Částečně přesné',
    textClass: 'text-amber-800',
    surfaceClass: 'bg-amber-50 border-amber-200',
  },
  distorted_or_overgeneralized: {
    label: 'Zkresleno / zobecněno',
    textClass: 'text-amber-900',
    surfaceClass: 'bg-amber-50 border-amber-300',
  },
  unsubstantiated: {
    label: 'Nepodloženo citací',
    textClass: 'text-red-800',
    surfaceClass: 'bg-red-50 border-red-200',
  },
  misattributed: {
    label: 'Chybně přisouzeno',
    textClass: 'text-red-800',
    surfaceClass: 'bg-red-50 border-red-200',
  },
  source_unavailable: {
    label: 'Zdroj nedostupný',
    textClass: 'text-slate-700',
    surfaceClass: 'bg-slate-100 border-slate-200',
  },
};

const CATEGORY_LABELS: Record<ClaimCategory, string> = {
  fact_citation: 'Odborné tvrzení',
  clinical_recommendation: 'Klinické doporučení',
  historical_fact: 'Historický fakt',
  historian_interpretation: 'Interpretace historiků',
  retrospective_hypothesis: 'Retrospektivní hypotéza',
  authors_reflection: 'Vlastní úvaha autorky',
  legal_norm: 'Právní norma',
};

type VerdictFilter = 'all' | 'issues' | 'verified' | 'reflection';

export const SentenceReviewView: React.FC<SentenceReviewViewProps> = ({
  segments,
  sources,
  segmentResults,
  isBatchRunning,
  batchProgress,
  analyzingSegmentId,
  errorMessage,
  onAnalyzeSegment,
  onStartBatchReview,
  onStopBatchReview,
  onGoToLibrary,
}) => {
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>(segments[0]?.id ?? '');
  const [pinnedSourceIds, setPinnedSourceIds] = useState<string[]>([]);
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('all');

  const activeSegment =
    segments.find((s) => s.id === selectedSegmentId) ?? segments[0] ?? null;

  const activeResult = activeSegment ? segmentResults[activeSegment.id] : undefined;

  const reviewedCount = segments.filter((s) => Boolean(segmentResults[s.id])).length;

  const filteredClaims = useMemo(() => {
    if (!activeResult) return [];
    if (verdictFilter === 'all') return activeResult.claims;
    if (verdictFilter === 'verified') {
      return activeResult.claims.filter((c) => c.verdict === 'verified');
    }
    if (verdictFilter === 'reflection') {
      return activeResult.claims.filter(
        (c) =>
          c.verdict === 'valid_author_reflection' ||
          c.claimCategory === 'authors_reflection' ||
          c.claimCategory === 'retrospective_hypothesis'
      );
    }
    return activeResult.claims.filter(
      (c) => c.verdict !== 'verified' && c.verdict !== 'valid_author_reflection'
    );
  }, [activeResult, verdictFilter]);

  const togglePinSource = (id: string) => {
    setPinnedSourceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  if (segments.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-20 text-center">
        <BookOpen className="mx-auto h-8 w-8 text-slate-400" />
        <h2 className="mt-4 text-xl font-semibold text-slate-900">
          Zatím není nahrána žádná kapitola práce
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Nejprve nahrajte kontrolovanou kapitolu („RUDA druhá část.pdf“) a zdrojovou literaturu v knihovně podkladů.
        </p>
        <button
          type="button"
          onClick={onGoToLibrary}
          className="mt-6 rounded-lg bg-blue-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800"
        >
          Otevřít knihovnu podkladů
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row">
      {/* Left rail: Manuscript segments */}
      <aside className="w-full shrink-0 border-b border-slate-200 bg-white lg:min-h-[calc(100vh-61px)] lg:w-80 lg:border-r lg:border-b-0">
        <div className="border-b border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 tabular-nums">
            <span>Postup kontroly</span>
            <span>
              {reviewedCount} / {segments.length} odstavců
            </span>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-blue-800 transition-all"
              style={{
                width: `${segments.length ? Math.round((reviewedCount / segments.length) * 100) : 0}%`,
              }}
            />
          </div>

          {!isBatchRunning ? (
            <button
              type="button"
              onClick={() => void onStartBatchReview()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Spustit kontrolu všech nezkontrolovaných</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStopBatchReview}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs font-medium text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              <Pause className="h-3.5 w-3.5" />
              <span>
                Pozastavit dávku ({batchProgress?.current ?? 0} / {batchProgress?.total ?? 0})
              </span>
            </button>
          )}
        </div>

        <div className="max-h-[360px] divide-y divide-slate-100 overflow-y-auto lg:max-h-[calc(100vh-200px)]">
          {segments.map((seg) => {
            const res = segmentResults[seg.id];
            const isSelected = activeSegment?.id === seg.id;
            const isRunning = analyzingSegmentId === seg.id;
            const issueCount = res
              ? res.claims.filter(
                  (c) => c.verdict !== 'verified' && c.verdict !== 'valid_author_reflection'
                ).length
              : 0;

            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setSelectedSegmentId(seg.id)}
                className={`block w-full px-4 py-3 text-left transition-colors ${
                  isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-slate-900 tabular-nums">
                    {String(seg.index).padStart(2, '0')}. {seg.heading}
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                    str. {seg.pageNumber}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                  {seg.text}
                </p>
                <div className="mt-1.5 flex items-center gap-2 text-[11px] tabular-nums">
                  {isRunning ? (
                    <span className="font-medium text-blue-800">Probíhá kontrola...</span>
                  ) : res ? (
                    issueCount > 0 ? (
                      <span className="font-medium text-amber-800">
                        {issueCount} připomínek · {res.claims.length} vět
                      </span>
                    ) : (
                      <span className="font-medium text-emerald-700">
                        Bez rozporů · {res.claims.length} vět
                      </span>
                    )
                  ) : (
                    <span className="text-slate-400">Čeká na kontrolu · {seg.wordCount} slov</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main review canvas */}
      <main className="min-w-0 flex-1 px-6 py-6 space-y-6">
        {errorMessage && (
          <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <span>{errorMessage}</span>
          </div>
        )}

        {activeSegment && (
          <>
            {/* Original paragraph block */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <div className="text-xs font-medium text-slate-500 tabular-nums">
                    Odstavec {activeSegment.index} z {segments.length} · Strana {activeSegment.pageNumber} · {activeSegment.wordCount} slov
                  </div>
                  <h2 className="mt-1 text-lg font-semibold text-slate-900">
                    {activeSegment.heading}
                  </h2>
                </div>

                <button
                  type="button"
                  disabled={analyzingSegmentId === activeSegment.id || isBatchRunning}
                  onClick={() => void onAnalyzeSegment(activeSegment, pinnedSourceIds)}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${analyzingSegmentId === activeSegment.id ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {analyzingSegmentId === activeSegment.id
                      ? 'Analyzuji větu po větě...'
                      : activeResult
                      ? 'Znovu zkontrolovat odstavec'
                      : 'Zkontrolovat odstavec'}
                  </span>
                </button>
              </div>

              <p className="mt-4 text-[15px] leading-relaxed text-slate-800">
                {activeSegment.text}
              </p>

              {sources.length > 0 && (
                <div className="mt-5 border-t border-slate-100 pt-4">
                  <div className="text-xs font-medium text-slate-600">
                    Volitelně připnout konkrétní zdroje pro tento odstavec (jinak se nejrelevantnější vyberou automaticky):
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {sources.map((src) => {
                      const pinned = pinnedSourceIds.includes(src.id);
                      return (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => togglePinSource(src.id)}
                          className={`rounded-md border px-2.5 py-1 text-xs transition-colors whitespace-nowrap shrink-0 ${
                            pinned
                              ? 'border-blue-800 bg-blue-900 font-medium text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {src.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Verification results */}
            {!activeResult ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">
                  Tento odstavec ještě nebyl zkontrolován
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Klikněte na „Zkontrolovat odstavec“ výše nebo spusťte dávkovou kontrolu v levém panelu.
                </p>
              </div>
            ) : (
              <section className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <h3 className="text-base font-semibold text-slate-900">
                      Výsledky kontroly ({activeResult.claims.length} vět / tvrzení)
                    </h3>

                    <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                      {(
                        [
                          { id: 'all', label: 'Vše' },
                          { id: 'issues', label: 'Připomínky' },
                          { id: 'verified', label: 'Ověřeno' },
                          { id: 'reflection', label: 'Úvahy a hypotézy' },
                        ] as { id: VerdictFilter; label: string }[]
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setVerdictFilter(tab.id)}
                          className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            verdictFilter === tab.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <p className="text-sm leading-relaxed text-slate-700">
                    {activeResult.summaryNote}
                  </p>

                  {activeResult.unavailableSourcesWarning && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      <span>{activeResult.unavailableSourcesWarning}</span>
                    </div>
                  )}

                  {activeResult.sourcesConsulted.length > 0 && (
                    <div className="text-xs text-slate-500">
                      <span className="font-medium text-slate-700">Použité zdroje a strany v této dávce: </span>
                      {activeResult.sourcesConsulted
                        .map((s) => `${s.sourceName} (str. ${s.pagesUsed.join(', ')})`)
                        .join(' · ')}
                    </div>
                  )}
                </div>

                <div className="space-y-4">
                  {filteredClaims.map((claim, idx) => {
                    const vMeta = VERDICT_META[claim.verdict] || VERDICT_META.unsubstantiated;

                    return (
                      <article
                        key={idx}
                        className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 font-semibold ${vMeta.textClass}`}
                            >
                              {claim.verdict === 'verified' ? (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              ) : (
                                <AlertCircle className="h-3.5 w-3.5" />
                              )}
                              <span>{vMeta.label}</span>
                            </span>
                            <span className="text-slate-400" aria-hidden="true">·</span>
                            <span className="font-medium text-slate-700">
                              {CATEGORY_LABELS[claim.claimCategory] || claim.claimCategory}
                            </span>
                          </div>
                          {claim.citedSourcesInText.length > 0 && (
                            <span className="font-mono text-slate-500">
                              Citace: {claim.citedSourcesInText.join('; ')}
                            </span>
                          )}
                        </div>

                        <p className="text-[15px] font-medium leading-relaxed text-slate-900">
                          „{claim.sentence}“
                        </p>

                        {claim.evidence.length > 0 && (
                          <div className="space-y-2.5 rounded-lg bg-slate-50 p-4">
                            <div className="text-xs font-semibold text-slate-700">
                              Doložení ze zdrojů
                            </div>
                            {claim.evidence.map((ev, eIdx) => (
                              <div
                                key={eIdx}
                                className="border-t border-slate-200/80 pt-2.5 first:border-t-0 first:pt-0 text-xs leading-relaxed"
                              >
                                <div className="font-medium text-slate-900">
                                  {ev.sourceName} · <span className="font-mono">str./snímek {ev.pageOrSlide}</span>
                                </div>
                                <blockquote className="mt-1 italic text-slate-700">
                                  „{ev.authenticQuote}“
                                </blockquote>
                                <p className="mt-1 text-slate-600">{ev.alignmentNote}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-4 text-xs leading-relaxed md:grid-cols-2">
                          {claim.clinicalAndMethodologicalNote && (
                            <div className="rounded-lg border border-slate-200/90 p-3.5">
                              <div className="font-semibold text-slate-800">
                                Odborná a metodologická přesnost
                              </div>
                              <p className="mt-1 text-slate-600">
                                {claim.clinicalAndMethodologicalNote}
                              </p>
                            </div>
                          )}

                          {claim.historicalEpistemicNote && (
                            <div className="rounded-lg border border-slate-200/90 p-3.5">
                              <div className="font-semibold text-slate-800">
                                Historická fakta vs. vlastní úvaha
                              </div>
                              <p className="mt-1 text-slate-600">
                                {claim.historicalEpistemicNote}
                              </p>
                            </div>
                          )}
                        </div>

                        {claim.recommendedFix && (
                          <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs leading-relaxed text-blue-950">
                            <span className="font-semibold">Doporučená úprava: </span>
                            {claim.recommendedFix}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
