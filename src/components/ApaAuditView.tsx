import React from 'react';
import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import type { ApaAuditResult } from '../types/review';

interface ApaAuditViewProps {
  hasManuscript: boolean;
  apaAudit: ApaAuditResult | null;
  isLoading: boolean;
  errorMessage: string | null;
  onRunApaAudit: () => Promise<void>;
  onGoToLibrary: () => void;
}

const ISSUE_TYPE_LABELS: Record<string, { label: string; colorClass: string }> = {
  missing_in_reference_list: { label: 'Chybí v seznamu literatury', colorClass: 'text-red-700' },
  unused_in_text: { label: 'Necitováno v textu práce', colorClass: 'text-amber-700' },
  metadata_mismatch: { label: 'Nesoulad metadat se zdrojem', colorClass: 'text-red-700' },
  apa7_format_error: { label: 'Formální chyba APA 7', colorClass: 'text-amber-700' },
  source_not_uploaded: { label: 'Zdroj nebyl nahrán k ověření', colorClass: 'text-slate-600' },
};

export const ApaAuditView: React.FC<ApaAuditViewProps> = ({
  hasManuscript,
  apaAudit,
  isLoading,
  errorMessage,
  onRunApaAudit,
  onGoToLibrary,
}) => {
  if (!hasManuscript) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-20 text-center">
        <h2 className="text-xl font-semibold text-slate-900">
          Nejprve nahrajte seminární práci
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Pro kontrolu citací v textu, seznamu literatury a shody DOI/názvů se zdroji je potřeba nahrát text práce.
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
            Kontrola citací a seznamu literatury (APA 7)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Křížové ověření citací v textu proti seznamu literatury i proti titulním stranám a DOI nahraných PDF dokumentů.
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => void onRunApaAudit()}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
          <span>
            {isLoading
              ? 'Kontroluji citace a metadata...'
              : apaAudit
              ? 'Znovu zkontrolovat APA 7'
              : 'Spustit kontrolu APA 7'}
          </span>
        </button>
      </div>

      {errorMessage && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <span>{errorMessage}</span>
        </div>
      )}

      {!apaAudit ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
          <p className="text-base font-medium text-slate-900">
            Citační audit APA 7 zatím nebyl spuštěn
          </p>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
            Audit prověří všechny odkazy v textu, odhalí přebytečné nebo chybějící zdroje v seznamu literatury a zkontroluje autory, roky, názvy časopisů, rozsahy stran a DOI oproti nahraným PDF souborům.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Citace v textu</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {apaAudit.totalInTextCitations}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Položky v seznamu literatury</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {apaAudit.totalReferenceEntries}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Zjištěné nesrovnalosti</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {apaAudit.discrepancies.length}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Shrnutí citační kontroly</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">{apaAudit.summary}</p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Citace / položka</th>
                  <th className="px-5 py-3">Typ nálezu</th>
                  <th className="px-5 py-3">Zjištění a srovnání se zdrojem</th>
                  <th className="px-5 py-3">Doporučený zápis APA 7</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {apaAudit.discrepancies.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-sm text-emerald-700">
                      Nebyly nalezeny žádné formální ani obsahové citační nesrovnalosti.
                    </td>
                  </tr>
                ) : (
                  apaAudit.discrepancies.map((d, idx) => {
                    const meta = ISSUE_TYPE_LABELS[d.issueType] || ISSUE_TYPE_LABELS.apa7_format_error;
                    return (
                      <tr key={idx} className="align-top hover:bg-slate-50/70">
                        <td className="max-w-xs px-5 py-4 text-xs font-medium text-slate-900">
                          {d.citationOrEntry}
                        </td>
                        <td className={`px-5 py-4 text-xs font-semibold whitespace-nowrap ${meta.colorClass}`}>
                          {meta.label}
                        </td>
                        <td className="max-w-md px-5 py-4 text-xs leading-relaxed text-slate-700 space-y-1">
                          <p>{d.details}</p>
                          {d.expectedFromSource && (
                            <p className="text-slate-500">
                              <span className="font-medium text-slate-700">Dle PDF: </span>
                              {d.expectedFromSource}
                            </p>
                          )}
                        </td>
                        <td className="max-w-md px-5 py-4 font-mono text-xs leading-relaxed text-slate-800">
                          {d.correctedApa7}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {apaAudit.verifiedEntries.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                <span>Položky bez zjištěných závad ({apaAudit.verifiedEntries.length})</span>
              </h3>
              <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-600">
                {apaAudit.verifiedEntries.map((entry, idx) => (
                  <li key={idx} className="border-b border-slate-100 pb-1.5 last:border-b-0">
                    {entry}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
