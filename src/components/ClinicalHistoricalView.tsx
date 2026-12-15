import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import type { ClinicalAuditResult, HistoricalAuditResult } from '../types/review';

interface ClinicalHistoricalViewProps {
  hasManuscript: boolean;
  clinicalAudit: ClinicalAuditResult | null;
  historicalAudit: HistoricalAuditResult | null;
  isLoading: boolean;
  errorMessage: string | null;
  onRunAudit: () => Promise<void>;
  onGoToLibrary: () => void;
}

const COVERAGE_LABELS: Record<string, { label: string; colorClass: string }> = {
  adequate: { label: 'Zpracováno správně', colorClass: 'text-emerald-700' },
  partial: { label: 'Částečně / s mezerami', colorClass: 'text-amber-700' },
  missing: { label: 'Chybí v práci', colorClass: 'text-slate-600' },
  inaccurate: { label: 'Odborná chyba', colorClass: 'text-red-700' },
};

const LAYER_LABELS: Record<string, string> = {
  historical_fact: 'Historicky doložená skutečnost',
  historian_interpretation: 'Interpretace historiků',
  clinical_knowledge: 'Současný odborný poznatek',
  retrospective_hypothesis: 'Retrospektivní diagnostická hypotéza',
  authors_reflection: 'Vlastní psychologická úvaha autorky',
};

const BOUNDARY_LABELS: Record<string, { label: string; colorClass: string }> = {
  appropriate: { label: 'Přiměřené podkladům', colorClass: 'text-emerald-700' },
  caution: { label: 'Vyžaduje opatrnější formulaci', colorClass: 'text-amber-700' },
  overreach: { label: 'Překračuje historické důkazy', colorClass: 'text-red-700' },
};

export const ClinicalHistoricalView: React.FC<ClinicalHistoricalViewProps> = ({
  hasManuscript,
  clinicalAudit,
  historicalAudit,
  isLoading,
  errorMessage,
  onRunAudit,
  onGoToLibrary,
}) => {
  const [subTab, setSubTab] = useState<'clinical' | 'historical'>('clinical');

  if (!hasManuscript) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-20 text-center">
        <h2 className="text-xl font-semibold text-slate-900">
          Nejprve nahrajte text seminární práce
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Klinický a historicko-epistemologický audit potřebuje načtený rukopis práce i zdrojovou knihovnu.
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
    <div className="mx-auto max-w-[1440px] px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Odborná klinická správnost a práce s historií
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Souhrnný audit 14 klinických oblastí, kontroly přenosu postupů mezi diagnózami a rozlišení faktů, hypotéz a vlastní úvahy.
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => void onRunAudit()}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
          <span>
            {isLoading
              ? 'Zpracovávám klinický a historický audit...'
              : clinicalAudit
              ? 'Aktualizovat audit'
              : 'Spustit klinický a historický audit'}
          </span>
        </button>
      </div>

      {errorMessage && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <span>{errorMessage}</span>
        </div>
      )}

      {!clinicalAudit || !historicalAudit ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
          <p className="text-base font-medium text-slate-900">
            Audit odborných oblastí a historických rovin zatím nebyl spuštěn
          </p>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
            Kliknutím na tlačítko výše ověříte všech 14 klinických témat (MKN-11, neurosyfilis, zákon č. 372/2011 Sb., farmakoterapie, nespavost, metaanalýzy) a oddělení vlastní úvahy od historických dat.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSubTab('clinical')}
              className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'clinical'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              14 klinických a metodologických oblastí
            </button>
            <button
              type="button"
              onClick={() => setSubTab('historical')}
              className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'historical'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Historie vs. vlastní úvaha autorky
            </button>
          </div>

          {subTab === 'clinical' ? (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <h2 className="text-base font-semibold text-slate-900">
                  Celkové klinické hodnocení
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">
                  {clinicalAudit.overallAssessment}
                </p>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="divide-y divide-slate-200">
                  {clinicalAudit.domains.map((dom, idx) => {
                    const meta = COVERAGE_LABELS[dom.coverageStatus] || COVERAGE_LABELS.partial;
                    return (
                      <section key={idx} className="p-6 space-y-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-4">
                          <h3 className="text-base font-semibold text-slate-900">
                            {dom.domain}
                          </h3>
                          <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${meta.colorClass}`}>
                            {dom.coverageStatus === 'adequate' ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : (
                              <AlertCircle className="h-3.5 w-3.5" />
                            )}
                            <span>{meta.label}</span>
                          </span>
                        </div>

                        <p className="text-sm leading-relaxed text-slate-700">
                          {dom.findings}
                        </p>

                        <div className="grid grid-cols-1 gap-4 pt-1 text-xs leading-relaxed md:grid-cols-3">
                          <div className="rounded-lg bg-slate-50 p-3.5">
                            <div className="font-semibold text-slate-800">
                              Přenos mezi diagnózami
                            </div>
                            <p className="mt-1 text-slate-600">
                              {dom.crossDisorderTransferRisk}
                            </p>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-3.5">
                            <div className="font-semibold text-slate-800">
                              Zdroje k oblasti
                            </div>
                            <p className="mt-1 text-slate-600">
                              {dom.supportingSources}
                            </p>
                          </div>
                          <div className="rounded-lg bg-blue-50/70 p-3.5">
                            <div className="font-semibold text-blue-950">
                              Doporučení recenzenta
                            </div>
                            <p className="mt-1 text-blue-900">
                              {dom.recommendation}
                            </p>
                          </div>
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Epistemologická rovnováha a hranice historických vývodů
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700">
                    {historicalAudit.overallAssessment}
                  </p>
                </div>

                {historicalAudit.overreachWarnings.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                      <span>Kde práce překračuje meze historicky doložených skutečností</span>
                    </div>
                    <ul className="list-disc pl-5 space-y-1 text-xs leading-relaxed text-amber-900">
                      {historicalAudit.overreachWarnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="px-5 py-3">Tvrzení / pasáž z práce</th>
                      <th className="px-5 py-3">Epistemická rovina</th>
                      <th className="px-5 py-3">Posouzení mezí</th>
                      <th className="px-5 py-3">Odborný komentář</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historicalAudit.items.map((item, idx) => {
                      const bMeta = BOUNDARY_LABELS[item.boundaryAssessment] || BOUNDARY_LABELS.appropriate;
                      return (
                        <tr key={idx} className="align-top hover:bg-slate-50/70">
                          <td className="max-w-md px-5 py-4 text-sm leading-relaxed text-slate-900">
                            „{item.statement}“
                          </td>
                          <td className="px-5 py-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                            {LAYER_LABELS[item.layer] || item.layer}
                          </td>
                          <td className={`px-5 py-4 text-xs font-semibold whitespace-nowrap ${bMeta.colorClass}`}>
                            {bMeta.label}
                          </td>
                          <td className="max-w-md px-5 py-4 text-xs leading-relaxed text-slate-600">
                            {item.commentary}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
