import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  FolderUp,
  RotateCcw,
  ScanText,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ReviewProjectState,
  SourceCategory,
  SourceDocument,
} from '../types/review';

interface LibraryWorkspaceProps {
  project: ReviewProjectState;
  parsingMessage: string | null;
  ocrLoadingIds: Record<string, boolean>;
  fileLookup: Map<string, File>;
  onUploadManuscript: (file: File) => Promise<void>;
  onPasteManuscript: (text: string, title?: string) => void;
  onUpdateAssignmentBrief: (brief: string) => void;
  onUploadSources: (files: FileList | File[]) => Promise<void>;
  onUpdateSourceCategory: (sourceId: string, category: SourceCategory) => void;
  onRunOcrForSource: (source: SourceDocument) => Promise<void>;
  onRemoveSource: (sourceId: string) => void;
  onPreviewSource: (source: SourceDocument) => void;
  onResetProject: () => void;
  onProceedToReview: () => void;
}

const CATEGORY_LABELS: Record<SourceCategory, string> = {
  guideline: 'Klinický guideline / MKN',
  study: 'Odborná studie / metaanalýza',
  book: 'Odborná kniha / učebnice',
  presentation: 'Výuková prezentace',
  law: 'Právní předpis',
  other: 'Historický / jiný zdroj',
};

export const LibraryWorkspace: React.FC<LibraryWorkspaceProps> = ({
  project,
  parsingMessage,
  ocrLoadingIds,
  fileLookup,
  onUploadManuscript,
  onPasteManuscript,
  onUpdateAssignmentBrief,
  onUploadSources,
  onUpdateSourceCategory,
  onRunOcrForSource,
  onRemoveSource,
  onPreviewSource,
  onResetProject,
  onProceedToReview,
}) => {
  const manuscriptInputRef = useRef<HTMLInputElement>(null);
  const sourcesInputRef = useRef<HTMLInputElement>(null);

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedTitle, setPastedTitle] = useState('RUDA druhá část');
  const [pastedText, setPastedText] = useState('');
  const [isDraggingSources, setIsDraggingSources] = useState(false);

  const totalWords = project.segments.reduce((acc, s) => acc + s.wordCount, 0);
  const ocrNeededCount = project.sources.filter((s) => s.status === 'needs_ocr').length;

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-3xl">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Podklady a knihovna odborných zdrojů
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Nahrajte kontrolovanou kapitolu práce i všechny zdrojové dokumenty najednou. Soubory se zpracují lokálně po stranách a kontrola proti nim probíhá po dávkách bez překročení kapacity.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {(project.manuscriptName || project.sources.length > 0) && (
            <button
              type="button"
              onClick={onResetProject}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Nová kontrola</span>
            </button>
          )}
          <button
            type="button"
            onClick={onProceedToReview}
            disabled={project.segments.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
          >
            <span>Přejít ke kontrole práce</span>
          </button>
        </div>
      </div>

      {parsingMessage && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {parsingMessage}
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left column: Manuscript + Assignment */}
        <section className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  01. Kontrolovaná seminární práce
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Nahrajte soubor PDF / TXT (např. RUDA druhá část.pdf) nebo vložte text přímo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPasteBox((v) => !v)}
                className="text-xs font-medium text-blue-800 hover:underline whitespace-nowrap shrink-0"
              >
                {showPasteBox ? 'Skrýt vložení textu' : 'Vložit text ručně'}
              </button>
            </div>

            <input
              ref={manuscriptInputRef}
              type="file"
              accept=".pdf,.txt,.md"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void onUploadManuscript(file);
                }
                e.target.value = '';
              }}
            />

            {!showPasteBox ? (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => manuscriptInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 py-7 text-center transition-colors hover:border-blue-700 hover:bg-blue-50/40"
                >
                  <Upload className="h-5 w-5 text-slate-500" />
                  <span className="mt-2 text-sm font-medium text-slate-900">
                    {project.manuscriptName
                      ? 'Nahrát jinou verzi práce (PDF / TXT)'
                      : 'Vybrat soubor s kapitolou práce'}
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    Automatické rozdělení na odstavce a extrakce seznamu literatury
                  </span>
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <input
                  type="text"
                  value={pastedTitle}
                  onChange={(e) => setPastedTitle(e.target.value)}
                  placeholder="Název dokumentu"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
                <textarea
                  rows={6}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Vložte text kontrolované kapitoly včetně seznamu literatury..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!pastedText.trim()) return;
                    onPasteManuscript(pastedText, pastedTitle.trim() || 'Vložený text práce');
                    setShowPasteBox(false);
                  }}
                  className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
                >
                  Rozdělit text ke kontrole
                </button>
              </div>
            )}

            {project.manuscriptName && (
              <div className="mt-5 border-t border-slate-100 pt-4">
                <div className="flex items-center gap-2.5 text-sm font-medium text-slate-900">
                  <FileText className="h-4 w-4 shrink-0 text-blue-800" />
                  <span className="truncate">{project.manuscriptName}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span>{project.manuscriptPages.length} stran</span>
                  <span aria-hidden="true">·</span>
                  <span>{project.segments.length} odstavců ke kontrole</span>
                  <span aria-hidden="true">·</span>
                  <span>{totalWords.toLocaleString('cs-CZ')} slov</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {project.referenceListText
                      ? 'Seznam literatury rozpoznán'
                      : 'Seznam literatury hledán v textu'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <label
              htmlFor="assignment-brief"
              className="block text-base font-semibold text-slate-900"
            >
              02. Zadání a recenzní kritéria
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Tento kontext se předává do každé dávkové kontroly i do celkového klinického auditu.
            </p>
            <textarea
              id="assignment-brief"
              rows={9}
              value={project.assignmentBrief}
              onChange={(e) => onUpdateAssignmentBrief(e.target.value)}
              className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-800 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </div>
        </section>

        {/* Right column: Source Library */}
        <section className="lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  03. Knihovna zdrojových dokumentů ({project.sources.length})
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Nahrajte odborné články, MKN-11 / WHO, NICE, CANMAT, prezentace, knihy i zákon č. 372/2011 Sb.
                </p>
              </div>
              <button
                type="button"
                onClick={() => sourcesInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <FolderUp className="h-4 w-4" />
                <span>Přidat zdrojová PDF</span>
              </button>
            </div>

            <input
              ref={sourcesInputRef}
              type="file"
              multiple
              accept=".pdf,.txt,.md"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void onUploadSources(e.target.files);
                }
                e.target.value = '';
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingSources(true);
              }}
              onDragLeave={() => setIsDraggingSources(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingSources(false);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  void onUploadSources(e.dataTransfer.files);
                }
              }}
              className={`mt-4 rounded-lg border border-dashed px-6 py-6 text-center transition-colors ${
                isDraggingSources
                  ? 'border-blue-700 bg-blue-50/60'
                  : 'border-slate-300 bg-slate-50'
              }`}
            >
              <p className="text-sm font-medium text-slate-800">
                Přetáhněte sem všechny zdrojové soubory najednou (PDF, TXT)
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Text se extrahuje po stranách v prohlížeči a ukládá lokálně. U skenovaných PDF lze následně jedním kliknutím spustit OCR.
              </p>
            </div>

            {ocrNeededCount > 0 && (
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  U {ocrNeededCount} dokumentů byl zjištěn minimální nebo žádný extrahovatelný text (pravděpodobně skenované PDF). Pokud máte původní soubor nahraný v této relaci, klikněte u něj na „Spustit OCR“.
                </span>
              </div>
            )}

            {project.sources.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-medium text-slate-700">
                  Knihovna zdrojů je zatím prázdná
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Přidejte všechny podklady (studie, směrnice, zákony, knihy), proti kterým chcete práci ověřit.
                </p>
              </div>
            ) : (
              <div className="mt-5 overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-2.5 pr-4">Dokument</th>
                      <th className="py-2.5 pr-4">Kategorie</th>
                      <th className="py-2.5 pr-4 text-right">Strany</th>
                      <th className="py-2.5 pr-4">Stav čitelnosti</th>
                      <th className="py-2.5 text-right">Akce</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {project.sources.map((src) => {
                      const isOcrRunning = Boolean(ocrLoadingIds[src.id]);
                      const hasFileInSession = fileLookup.has(src.id);

                      return (
                        <tr key={src.id} className="hover:bg-slate-50/70">
                          <td className="max-w-[240px] py-3 pr-4">
                            <div className="truncate font-medium text-slate-900" title={src.name}>
                              {src.name}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                              {src.totalChars.toLocaleString('cs-CZ')} znaků
                            </div>
                          </td>
                          <td className="py-3 pr-4">
                            <select
                              aria-label={`Kategorie zdroje ${src.name}`}
                              value={src.category}
                              onChange={(e) =>
                                onUpdateSourceCategory(src.id, e.target.value as SourceCategory)
                              }
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-700 focus:outline-none"
                            >
                              {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
                                <option key={val} value={val}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 pr-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                            {src.pageCount}
                          </td>
                          <td className="py-3 pr-4 text-xs">
                            {src.status === 'ready' || src.status === 'ocr_completed' ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  {src.status === 'ocr_completed' ? 'OCR hotovo' : 'Připraveno'}
                                </span>
                              </span>
                            ) : src.status === 'needs_ocr' ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span>Sken / vyžaduje OCR</span>
                              </span>
                            ) : (
                              <span className="font-medium text-red-700">Chyba načtení</span>
                            )}
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {src.status === 'needs_ocr' && hasFileInSession && (
                                <button
                                  type="button"
                                  disabled={isOcrRunning}
                                  onClick={() => void onRunOcrForSource(src)}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                                >
                                  <ScanText className="h-3.5 w-3.5" />
                                  <span>{isOcrRunning ? 'Přepisuji...' : 'Spustit OCR'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onPreviewSource(src)}
                                title="Náhled extrahovaného textu"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onRemoveSource(src.id)}
                                title="Odebrat zdroj"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
