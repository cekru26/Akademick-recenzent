import { useCallback, useEffect, useRef, useState } from 'react';
import { TopBar, type ActiveTab } from './components/TopBar';
import { LibraryWorkspace } from './components/LibraryWorkspace';
import { SentenceReviewView } from './components/SentenceReviewView';
import { ClinicalHistoricalView } from './components/ClinicalHistoricalView';
import { ApaAuditView } from './components/ApaAuditView';
import { SourcePreviewModal } from './components/SourcePreviewModal';
import type {
  ApaAuditResult,
  ClinicalAuditResult,
  HistoricalAuditResult,
  ManuscriptSegment,
  ReviewProjectState,
  SegmentReviewResult,
  SourceCategory,
  SourceDocument,
} from './types/review';
import {
  clearProjectState,
  createEmptyProjectState,
  loadProjectState,
  saveProjectState,
} from './utils/indexedDbStorage';
import {
  parsePdfFile,
  parseSourceFile,
  renderPdfPagesToImages,
  segmentManuscriptPages,
  segmentPlainText,
} from './utils/pdfParser';
import {
  buildApaFrontMatter,
  buildClinicalHistoricalContext,
  buildSegmentSourceContext,
} from './utils/retrieval';
import { downloadDocxReport } from './utils/exportReport';

async function postJsonSafe<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const rawText = await response.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(
      `Server vrátil nečekanou odpověď (HTTP ${response.status}) místo JSON. Pravděpodobně vypršel časový limit spojení nebo je dávka příliš velká.`
    );
  }
  if (!response.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : `Požadavek selhal (HTTP ${response.status}).`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

async function postSseReview<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    const rawText = await response.text();
    try {
      const parsed = JSON.parse(rawText) as { error?: string };
      throw new Error(parsed.error || `Chyba serveru (HTTP ${response.status}).`);
    } catch (e) {
      if (e instanceof Error && !e.message.includes('JSON')) {
        throw e;
      }
      throw new Error(
        `Server nebo síťová brána vrátila chybu HTTP ${response.status} místo proudové odpovědi (pravděpodobně vypršel časový limit nebo byla dávka příliš objemná).`
      );
    }
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Prohlížeč nepodporuje čtení proudové odpovědi ze serveru.');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let resultData: T | null = null;

  const processBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const payloadStr = dataLines.join('\n');
    const parsed = JSON.parse(payloadStr) as Record<string, unknown>;
    if (eventName === 'api_error') {
      throw new Error(String(parsed.error || 'Chyba při zpracování na serveru.'));
    }
    if (eventName === 'result') {
      resultData = parsed as unknown as T;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      if (part.trim()) processBlock(part);
    }
  }

  if (buffer.trim()) {
    processBlock(buffer);
  }

  if (!resultData) {
    throw new Error('Spojení se serverem bylo ukončeno před dokončením analýzy.');
  }
  return resultData;
}

export default function App() {
  const [project, setProject] = useState<ReviewProjectState>(() => createEmptyProjectState());
  const [isHydrated, setIsHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('library');

  const [parsingMessage, setParsingMessage] = useState<string | null>(null);
  const [previewSource, setPreviewSource] = useState<SourceDocument | null>(null);
  const [ocrLoadingIds, setOcrLoadingIds] = useState<Record<string, boolean>>({});

  // Keep raw File references in memory for optional OCR rendering
  const fileLookupRef = useRef<Map<string, File>>(new Map());

  // Sentence review state
  const [analyzingSegmentId, setAnalyzingSegmentId] = useState<string | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const stopBatchRef = useRef(false);
  const [sentenceError, setSentenceError] = useState<string | null>(null);

  // Clinical/Historical audit state
  const [clinicalLoading, setClinicalLoading] = useState(false);
  const [clinicalError, setClinicalError] = useState<string | null>(null);

  // APA 7 audit state
  const [apaLoading, setApaLoading] = useState(false);
  const [apaError, setApaError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadProjectState().then((saved) => {
      if (active && saved) {
        setProject(saved);
      }
      if (active) setIsHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isHydrated) return;
    void saveProjectState(project);
  }, [project, isHydrated]);

  const handleUploadManuscript = useCallback(async (file: File) => {
    try {
      setParsingMessage(`Načítám a dělím dokument "${file.name}"...`);
      let pages;
      if (file.name.toLowerCase().endsWith('.pdf')) {
        const parsed = await parsePdfFile(file, (cur, total) => {
          setParsingMessage(`Zpracovávám práci "${file.name}": strana ${cur} z ${total}...`);
        });
        pages = parsed.pages;
      } else {
        const txt = await file.text();
        pages = [{ pageNumber: 1, text: txt }];
      }

      const { segments, referenceListText } = segmentManuscriptPages(pages);

      setProject((prev) => ({
        ...prev,
        manuscriptName: file.name,
        manuscriptPages: pages,
        segments,
        referenceListText,
        segmentResults: {},
        clinicalAudit: null,
        historicalAudit: null,
        apaAudit: null,
      }));
    } catch (err) {
      setSentenceError(
        err instanceof Error ? err.message : 'Nepodařilo se zpracovat nahraný soubor práce.'
      );
    } finally {
      setParsingMessage(null);
    }
  }, []);

  const handlePasteManuscript = useCallback((text: string, title = 'Vložený text práce') => {
    const { pages, segments, referenceListText } = segmentPlainText(text);
    setProject((prev) => ({
      ...prev,
      manuscriptName: title,
      manuscriptPages: pages,
      segments,
      referenceListText,
      segmentResults: {},
      clinicalAudit: null,
      historicalAudit: null,
      apaAudit: null,
    }));
  }, []);

  const handleUploadSources = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const newSources: SourceDocument[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setParsingMessage(`Načítám zdroj ${i + 1} z ${files.length}: ${file.name}...`);
      const parsedDoc = await parseSourceFile(file, (cur, total) => {
        if (total > 20 && cur % 10 === 0) {
          setParsingMessage(
            `Načítám zdroj ${i + 1} z ${files.length}: ${file.name} (strana ${cur}/${total})...`
          );
        }
      });
      fileLookupRef.current.set(parsedDoc.id, file);
      newSources.push(parsedDoc);
    }

    setProject((prev) => {
      const existingByName = new Map(prev.sources.map((s) => [s.name, s]));
      for (const ns of newSources) {
        existingByName.set(ns.name, ns);
      }
      return {
        ...prev,
        sources: Array.from(existingByName.values()),
      };
    });
    setParsingMessage(null);
  }, []);

  const handleRunOcrForSource = useCallback(async (source: SourceDocument) => {
    const rawFile = fileLookupRef.current.get(source.id);
    if (!rawFile) return;

    setOcrLoadingIds((prev) => ({ ...prev, [source.id]: true }));
    try {
      const targetPages =
        source.emptyPages.length > 0
          ? source.emptyPages
          : source.pages.map((p) => p.pageNumber);

      // Process up to 6 pages per OCR batch to keep payloads reliable
      const updatedPages = [...source.pages];
      for (let i = 0; i < targetPages.length; i += 6) {
        const batchNums = targetPages.slice(i, i + 6);
        setParsingMessage(
          `OCR přepis "${source.name}": strany ${batchNums[0]}–${batchNums[batchNums.length - 1]}...`
        );
        const rendered = await renderPdfPagesToImages(rawFile, batchNums);
        const data = await postJsonSafe<{ pages: { pageNumber: number; text: string }[] }>(
          '/api/ocr-pages',
          { sourceName: source.name, pages: rendered }
        );

        for (const p of data.pages) {
          const idx = updatedPages.findIndex((up) => up.pageNumber === p.pageNumber);
          if (idx >= 0) {
            updatedPages[idx] = { pageNumber: p.pageNumber, text: p.text };
          }
        }
      }

      const totalChars = updatedPages.reduce((sum, p) => sum + p.text.length, 0);
      const remainingEmpty = updatedPages.filter((p) => p.text.trim().length < 20).map((p) => p.pageNumber);

      setProject((prev) => ({
        ...prev,
        sources: prev.sources.map((s) =>
          s.id === source.id
            ? {
                ...s,
                pages: updatedPages,
                totalChars,
                emptyPages: remainingEmpty,
                status: 'ocr_completed',
              }
            : s
        ),
      }));
    } catch (err) {
      setSentenceError(err instanceof Error ? err.message : 'Nepodařilo se provést OCR.');
    } finally {
      setParsingMessage(null);
      setOcrLoadingIds((prev) => ({ ...prev, [source.id]: false }));
    }
  }, []);

  const analyzeSingleSegment = useCallback(
    async (segment: ManuscriptSegment, pinnedSourceIds: string[] = []) => {
      setSentenceError(null);
      setAnalyzingSegmentId(segment.id);
      try {
        const { sourcesContext, unavailableSources } = buildSegmentSourceContext(
          segment,
          project.sources,
          pinnedSourceIds
        );

        const result = await postSseReview<SegmentReviewResult>('/api/review/segment', {
          assignmentBrief: project.assignmentBrief,
          segment: {
            id: segment.id,
            heading: segment.heading,
            pageNumber: segment.pageNumber,
            text: segment.text,
          },
          sourcesContext,
          unavailableSources,
        });
        setProject((prev) => ({
          ...prev,
          segmentResults: {
            ...prev.segmentResults,
            [segment.id]: result,
          },
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Chyba při kontrole odstavce.';
        setSentenceError(msg);
        throw err;
      } finally {
        setAnalyzingSegmentId(null);
      }
    },
    [project.assignmentBrief, project.sources]
  );

  const handleStartBatchReview = useCallback(async () => {
    const pending = project.segments.filter((s) => !project.segmentResults[s.id]);
    if (pending.length === 0) return;

    stopBatchRef.current = false;
    setIsBatchRunning(true);
    setSentenceError(null);
    setBatchProgress({ current: 0, total: pending.length });

    try {
      for (let i = 0; i < pending.length; i++) {
        if (stopBatchRef.current) break;
        setBatchProgress({ current: i + 1, total: pending.length });
        await analyzeSingleSegment(pending[i], []);
        if (i < pending.length - 1 && !stopBatchRef.current) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    } catch {
      // Error state already captured in sentenceError
    } finally {
      setIsBatchRunning(false);
      setBatchProgress(null);
    }
  }, [project.segments, project.segmentResults, analyzeSingleSegment]);

  const handleRunClinicalHistoricalAudit = useCallback(async () => {
    const fullManuscriptText = project.segments
      .map((s) => `[Sekce: ${s.heading} | Strana ${s.pageNumber}]\n${s.text}`)
      .join('\n\n');

    if (!fullManuscriptText.trim()) return;

    setClinicalLoading(true);
    setClinicalError(null);
    try {
      const { sourcesContextText, unavailableSources } = buildClinicalHistoricalContext(
        project.sources
      );

      const data = await postSseReview<{
        clinicalAudit: ClinicalAuditResult;
        historicalAudit: HistoricalAuditResult;
      }>('/api/review/clinical-historical', {
        assignmentBrief: project.assignmentBrief,
        manuscriptText: fullManuscriptText,
        sourcesContextText,
        unavailableSources,
      });

      setProject((prev) => ({
        ...prev,
        clinicalAudit: data.clinicalAudit,
        historicalAudit: data.historicalAudit,
      }));
    } catch (err) {
      setClinicalError(err instanceof Error ? err.message : 'Chyba při spouštění auditu.');
    } finally {
      setClinicalLoading(false);
    }
  }, [project.assignmentBrief, project.segments, project.sources]);

  const handleRunApaAudit = useCallback(async () => {
    const fullManuscriptText = project.manuscriptPages
      .map((p) => `[Strana ${p.pageNumber}]\n${p.text}`)
      .join('\n\n');

    if (!fullManuscriptText.trim()) return;

    setApaLoading(true);
    setApaError(null);
    try {
      const sourceFrontMatter = buildApaFrontMatter(project.sources);
      const result = await postSseReview<ApaAuditResult>('/api/review/apa7', {
        manuscriptText: fullManuscriptText,
        referenceListText: project.referenceListText,
        sourceFrontMatter,
      });

      setProject((prev) => ({
        ...prev,
        apaAudit: result,
      }));
    } catch (err) {
      setApaError(err instanceof Error ? err.message : 'Chyba při kontrole citací APA 7.');
    } finally {
      setApaLoading(false);
    }
  }, [project.manuscriptPages, project.referenceListText, project.sources]);

  const handleResetProject = useCallback(() => {
    fileLookupRef.current.clear();
    void clearProjectState();
    setProject(createEmptyProjectState());
    setSentenceError(null);
    setClinicalError(null);
    setApaError(null);
  }, []);

  const hasContentToExport =
    Boolean(project.manuscriptName) ||
    Object.keys(project.segmentResults).length > 0 ||
    Boolean(project.clinicalAudit) ||
    Boolean(project.apaAudit);

  return (
    <div id="top" className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportDocx={() => void downloadDocxReport(project)}
        hasContentToExport={hasContentToExport}
      />

      {activeTab === 'library' && (
        <LibraryWorkspace
          project={project}
          parsingMessage={parsingMessage}
          ocrLoadingIds={ocrLoadingIds}
          fileLookup={fileLookupRef.current}
          onUploadManuscript={handleUploadManuscript}
          onPasteManuscript={handlePasteManuscript}
          onUpdateAssignmentBrief={(brief) =>
            setProject((prev) => ({ ...prev, assignmentBrief: brief }))
          }
          onUploadSources={handleUploadSources}
          onUpdateSourceCategory={(sourceId: string, category: SourceCategory) =>
            setProject((prev) => ({
              ...prev,
              sources: prev.sources.map((s) => (s.id === sourceId ? { ...s, category } : s)),
            }))
          }
          onRunOcrForSource={handleRunOcrForSource}
          onRemoveSource={(sourceId) =>
            setProject((prev) => ({
              ...prev,
              sources: prev.sources.filter((s) => s.id !== sourceId),
            }))
          }
          onPreviewSource={(src) => setPreviewSource(src)}
          onResetProject={handleResetProject}
          onProceedToReview={() => setActiveTab('sentence')}
        />
      )}

      {activeTab === 'sentence' && (
        <SentenceReviewView
          segments={project.segments}
          sources={project.sources}
          segmentResults={project.segmentResults}
          isBatchRunning={isBatchRunning}
          batchProgress={batchProgress}
          analyzingSegmentId={analyzingSegmentId}
          errorMessage={sentenceError}
          onAnalyzeSegment={analyzeSingleSegment}
          onStartBatchReview={handleStartBatchReview}
          onStopBatchReview={() => {
            stopBatchRef.current = true;
          }}
          onGoToLibrary={() => setActiveTab('library')}
        />
      )}

      {activeTab === 'clinical' && (
        <ClinicalHistoricalView
          hasManuscript={project.segments.length > 0}
          clinicalAudit={project.clinicalAudit}
          historicalAudit={project.historicalAudit}
          isLoading={clinicalLoading}
          errorMessage={clinicalError}
          onRunAudit={handleRunClinicalHistoricalAudit}
          onGoToLibrary={() => setActiveTab('library')}
        />
      )}

      {activeTab === 'apa7' && (
        <ApaAuditView
          hasManuscript={project.manuscriptPages.length > 0}
          apaAudit={project.apaAudit}
          isLoading={apaLoading}
          errorMessage={apaError}
          onRunApaAudit={handleRunApaAudit}
          onGoToLibrary={() => setActiveTab('library')}
        />
      )}

      <SourcePreviewModal source={previewSource} onClose={() => setPreviewSource(null)} />
    </div>
  );
}
