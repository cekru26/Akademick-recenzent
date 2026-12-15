export type SourceCategory =
  | 'guideline'
  | 'study'
  | 'book'
  | 'presentation'
  | 'law'
  | 'other';

export interface ParsedPage {
  pageNumber: number;
  text: string;
}

export interface SourceDocument {
  id: string;
  name: string;
  sizeBytes: number;
  category: SourceCategory;
  pageCount: number;
  pages: ParsedPage[];
  totalChars: number;
  emptyPages: number[];
  status: 'ready' | 'needs_ocr' | 'ocr_completed' | 'error';
  addedAt: number;
  errorMessage?: string;
}

export interface ManuscriptSegment {
  id: string;
  index: number;
  heading: string;
  pageNumber: number;
  text: string;
  wordCount: number;
  isReferenceSection: boolean;
}

export type ClaimCategory =
  | 'fact_citation'
  | 'clinical_recommendation'
  | 'historical_fact'
  | 'historian_interpretation'
  | 'retrospective_hypothesis'
  | 'authors_reflection'
  | 'legal_norm';

export type ClaimVerdict =
  | 'verified'
  | 'partially_accurate'
  | 'distorted_or_overgeneralized'
  | 'unsubstantiated'
  | 'misattributed'
  | 'source_unavailable'
  | 'valid_author_reflection';

export interface EvidenceQuote {
  sourceName: string;
  pageOrSlide: string;
  authenticQuote: string;
  alignmentNote: string;
}

export interface ClaimVerification {
  sentence: string;
  claimCategory: ClaimCategory;
  verdict: ClaimVerdict;
  citedSourcesInText: string[];
  evidence: EvidenceQuote[];
  clinicalAndMethodologicalNote: string;
  historicalEpistemicNote: string;
  recommendedFix: string;
}

export interface SegmentReviewResult {
  segmentId: string;
  analyzedAt: number;
  sourcesConsulted: {
    sourceId: string;
    sourceName: string;
    pagesUsed: number[];
  }[];
  unavailableSourcesWarning: string;
  summaryNote: string;
  claims: ClaimVerification[];
}

export interface ClinicalDomainAssessment {
  domain: string;
  coverageStatus: 'adequate' | 'partial' | 'missing' | 'inaccurate';
  findings: string;
  crossDisorderTransferRisk: string;
  supportingSources: string;
  recommendation: string;
}

export interface ClinicalAuditResult {
  analyzedAt: number;
  overallAssessment: string;
  domains: ClinicalDomainAssessment[];
}

export interface EpistemicItem {
  statement: string;
  layer:
    | 'historical_fact'
    | 'historian_interpretation'
    | 'clinical_knowledge'
    | 'retrospective_hypothesis'
    | 'authors_reflection';
  boundaryAssessment: 'appropriate' | 'caution' | 'overreach';
  commentary: string;
}

export interface HistoricalAuditResult {
  analyzedAt: number;
  overallAssessment: string;
  overreachWarnings: string[];
  items: EpistemicItem[];
}

export interface ApaDiscrepancy {
  citationOrEntry: string;
  issueType:
    | 'missing_in_reference_list'
    | 'unused_in_text'
    | 'metadata_mismatch'
    | 'apa7_format_error'
    | 'source_not_uploaded';
  expectedFromSource: string;
  details: string;
  correctedApa7: string;
}

export interface ApaAuditResult {
  analyzedAt: number;
  summary: string;
  totalInTextCitations: number;
  totalReferenceEntries: number;
  discrepancies: ApaDiscrepancy[];
  verifiedEntries: string[];
}

export interface ReviewProjectState {
  assignmentBrief: string;
  manuscriptName: string;
  manuscriptPages: ParsedPage[];
  segments: ManuscriptSegment[];
  referenceListText: string;
  sources: SourceDocument[];
  segmentResults: Record<string, SegmentReviewResult>;
  clinicalAudit: ClinicalAuditResult | null;
  historicalAudit: HistoricalAuditResult | null;
  apaAudit: ApaAuditResult | null;
}
