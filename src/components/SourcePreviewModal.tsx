import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { SourceDocument } from '../types/review';

interface SourcePreviewModalProps {
  source: SourceDocument | null;
  onClose: () => void;
}

export const SourcePreviewModal: React.FC<SourcePreviewModalProps> = ({ source, onClose }) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredPages = useMemo(() => {
    if (!source) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return source.pages;
    return source.pages.filter(
      (p) =>
        p.text.toLowerCase().includes(q) ||
        String(p.pageNumber) === q
    );
  }, [source, searchQuery]);

  if (!source) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-preview-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2
              id="source-preview-title"
              className="truncate text-lg font-semibold text-slate-900"
            >
              {source.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {source.pageCount} stran · {source.totalChars.toLocaleString('cs-CZ')} znaků
              {source.emptyPages.length > 0
                ? ` · Prázdné strany: ${source.emptyPages.join(', ')}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít náhled zdroje"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-200 bg-slate-50 px-6 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Hledat klíčové slovo, autora nebo číslo strany..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-4 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {filteredPages.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">
              Hledanému výrazu neodpovídá žádná strana dokumentu.
            </p>
          ) : (
            filteredPages.map((page) => (
              <section key={page.pageNumber} className="border-b border-slate-100 pb-5 last:border-b-0">
                <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-500 tabular-nums">
                  <span>Strana / Snímek {page.pageNumber}</span>
                  <span>{page.text.length.toLocaleString('cs-CZ')} znaků</span>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-800">
                  {page.text || '[Na této straně nebyl rozpoznán text — pravděpodobně sken nebo obrázek.]'}
                </pre>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
