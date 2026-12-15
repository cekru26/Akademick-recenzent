import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ManuscriptSegment, ParsedPage, SourceCategory, SourceDocument } from '../types/review';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export function guessSourceCategory(filename: string): SourceCategory {
  const lower = filename.toLowerCase();
  if (lower.includes('zákon') || lower.includes('zakon') || lower.includes('sb.')) {
    return 'law';
  }
  if (
    lower.includes('nice') ||
    lower.includes('who') ||
    lower.includes('icd') ||
    lower.includes('mkn') ||
    lower.includes('canmat') ||
    lower.includes('guideline') ||
    lower.includes('sti-')
  ) {
    return 'guideline';
  }
  if (lower.includes('kniha') || lower.includes('prax') || lower.includes('book')) {
    return 'book';
  }
  if (lower.includes('prezent') || lower.includes('slide') || lower.includes('ppt')) {
    return 'presentation';
  }
  if (
    lower.includes('cuijpers') ||
    lower.includes('fluckiger') ||
    lower.includes('pone') ||
    lower.includes('stigma') ||
    lower.includes('neurosifilis') ||
    lower.includes('neurosyfilis')
  ) {
    return 'study';
  }
  return 'other';
}

interface TextItemLike {
  str: string;
  hasEOL?: boolean;
  transform?: number[];
}

export async function parsePdfFile(
  file: File,
  onProgress?: (currentPage: number, totalPages: number) => void
): Promise<{ pageCount: number; pages: ParsedPage[]; totalChars: number; emptyPages: number[] }> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pages: ParsedPage[] = [];
  const emptyPages: number[] = [];
  let totalChars = 0;

  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress?.(i, pdf.numPages);
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();

    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;

    for (const rawItem of textContent.items) {
      const item = rawItem as TextItemLike;
      if (typeof item.str !== 'string') continue;

      const y = item.transform ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
        }
        currentLine = item.str;
      } else {
        if (currentLine && item.str && !currentLine.endsWith(' ') && !item.str.startsWith(' ')) {
          currentLine += ' ';
        }
        currentLine += item.str;
      }

      if (item.hasEOL) {
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
        }
        currentLine = '';
        lastY = null;
      } else {
        lastY = y;
      }
    }
    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }

    const pageText = lines.join('\n').replace(/[ \t]+/g, ' ').trim();
    totalChars += pageText.length;
    if (pageText.length < 25) {
      emptyPages.push(i);
    }
    pages.push({ pageNumber: i, text: pageText });
  }

  return {
    pageCount: pdf.numPages,
    pages,
    totalChars,
    emptyPages,
  };
}

export async function parseSourceFile(
  file: File,
  onProgress?: (currentPage: number, totalPages: number) => void
): Promise<SourceDocument> {
  const id = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const lower = file.name.toLowerCase();

  try {
    if (lower.endsWith('.pdf')) {
      const parsed = await parsePdfFile(file, onProgress);
      const mostlyEmpty =
        parsed.pageCount > 0 && parsed.emptyPages.length >= Math.ceil(parsed.pageCount * 0.5);
      return {
        id,
        name: file.name,
        sizeBytes: file.size,
        category: guessSourceCategory(file.name),
        pageCount: parsed.pageCount,
        pages: parsed.pages,
        totalChars: parsed.totalChars,
        emptyPages: parsed.emptyPages,
        status: mostlyEmpty || parsed.totalChars < 50 ? 'needs_ocr' : 'ready',
        addedAt: Date.now(),
      };
    }

    // Plain text or markdown fallback
    const text = await file.text();
    const pages: ParsedPage[] = [{ pageNumber: 1, text: text.trim() }];
    return {
      id,
      name: file.name,
      sizeBytes: file.size,
      category: guessSourceCategory(file.name),
      pageCount: 1,
      pages,
      totalChars: text.trim().length,
      emptyPages: text.trim().length < 25 ? [1] : [],
      status: text.trim().length < 25 ? 'needs_ocr' : 'ready',
      addedAt: Date.now(),
    };
  } catch (err) {
    return {
      id,
      name: file.name,
      sizeBytes: file.size,
      category: guessSourceCategory(file.name),
      pageCount: 0,
      pages: [],
      totalChars: 0,
      emptyPages: [],
      status: 'error',
      addedAt: Date.now(),
      errorMessage: err instanceof Error ? err.message : 'Nepodařilo se načíst soubor.',
    };
  }
}

export async function renderPdfPagesToImages(
  file: File,
  pageNumbers: number[],
  scale = 1.6
): Promise<{ pageNumber: number; imageBase64: string; mimeType: string }[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const results: { pageNumber: number; imageBase64: string; mimeType: string }[] = [];

  for (const pageNum of pageNumbers) {
    if (pageNum < 1 || pageNum > pdf.numPages) continue;
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) continue;

    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, canvasContext: context, viewport }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    const base64 = dataUrl.split(',')[1] || '';
    results.push({
      pageNumber: pageNum,
      imageBase64: base64,
      mimeType: 'image/jpeg',
    });
  }

  return results;
}

function isHeadingLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 110) return false;
  if (/^(\d+(\.\d+)*\.?\s+[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ])/.test(trimmed)) return true;
  if (/^(Kapitola|Úvod|Závěr|Seznam literatury|Použitá literatura|Literatura|Zdroje|Reference)/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function segmentManuscriptPages(pages: ParsedPage[]): {
  segments: ManuscriptSegment[];
  referenceListText: string;
} {
  const segments: ManuscriptSegment[] = [];
  let currentHeading = 'Úvodní část';
  let inReferenceSection = false;
  const referenceChunks: string[] = [];

  let bufferText = '';
  let bufferPage = pages[0]?.pageNumber ?? 1;
  let segmentCounter = 1;

  const flushBuffer = () => {
    const cleaned = bufferText.trim();
    if (!cleaned) return;
    const words = cleaned.split(/\s+/).filter(Boolean).length;
    segments.push({
      id: `seg-${segmentCounter}`,
      index: segmentCounter,
      heading: currentHeading,
      pageNumber: bufferPage,
      text: cleaned,
      wordCount: words,
      isReferenceSection: false,
    });
    segmentCounter += 1;
    bufferText = '';
  };

  for (const page of pages) {
    const lines = page.text.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      // Skip standalone page number footers/headers
      if (/^\d{1,3}$/.test(line)) continue;

      if (
        /^(seznam literatury|použitá literatura|literatura|seznam použité literatury|reference|zdroje)\b/i.test(
          line
        )
      ) {
        flushBuffer();
        inReferenceSection = true;
        referenceChunks.push(`[Strana ${page.pageNumber}] ${line}`);
        continue;
      }

      if (inReferenceSection) {
        referenceChunks.push(line);
        continue;
      }

      if (isHeadingLine(line)) {
        flushBuffer();
        currentHeading = line;
        bufferPage = page.pageNumber;
        continue;
      }

      if (!bufferText) {
        bufferPage = page.pageNumber;
      }
      bufferText += (bufferText ? ' ' : '') + line;

      const currentWords = bufferText.split(/\s+/).length;
      const endsWithSentence = /[.!?…]["“”)\]]*$/.test(line);
      if (currentWords >= 450 && endsWithSentence) {
        flushBuffer();
      } else if (currentWords >= 650) {
        flushBuffer();
      }
    }
  }

  flushBuffer();

  return {
    segments,
    referenceListText: referenceChunks.join('\n').trim(),
  };
}

export function segmentPlainText(rawText: string): {
  pages: ParsedPage[];
  segments: ManuscriptSegment[];
  referenceListText: string;
} {
  const blocks = rawText
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const syntheticPages: ParsedPage[] = [
    {
      pageNumber: 1,
      text: blocks.join('\n'),
    },
  ];
  const { segments, referenceListText } = segmentManuscriptPages(syntheticPages);
  return {
    pages: syntheticPages,
    segments,
    referenceListText,
  };
}
