import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { ReviewProjectState } from '../types/review';

const VERDICT_LABELS: Record<string, string> = {
  verified: 'Ověřeno ve zdroji',
  partially_accurate: 'Částečně přesné',
  distorted_or_overgeneralized: 'Zkresleno / nepřiměřené zobecnění',
  unsubstantiated: 'Nepodloženo citovaným zdrojem',
  misattributed: 'Nesprávně přisouzeno',
  source_unavailable: 'Zdroj nedostupný / nečitelný',
  valid_author_reflection: 'Přiměřená vlastní úvaha autorky',
};

const CATEGORY_LABELS: Record<string, string> = {
  fact_citation: 'Odborné tvrzení s citací',
  clinical_recommendation: 'Klinické doporučení',
  historical_fact: 'Historicky doložená skutečnost',
  historian_interpretation: 'Interpretace historiků',
  retrospective_hypothesis: 'Retrospektivní diagnostická hypotéza',
  authors_reflection: 'Vlastní psychologická úvaha autorky',
  legal_norm: 'Právní norma (ČR)',
};

const COVERAGE_LABELS: Record<string, string> = {
  adequate: 'Zpracováno správně',
  partial: 'Částečně / s mezerami',
  missing: 'Chybí v práci',
  inaccurate: 'Odborná chyba',
};

const LAYER_LABELS: Record<string, string> = {
  historical_fact: 'Historicky doložená skutečnost',
  historian_interpretation: 'Interpretace historiků',
  clinical_knowledge: 'Současný odborný poznatek',
  retrospective_hypothesis: 'Retrospektivní diagnostická hypotéza',
  authors_reflection: 'Vlastní psychologická úvaha autorky',
};

const BOUNDARY_LABELS: Record<string, string> = {
  appropriate: 'Přiměřené podkladům',
  caution: 'Vyžaduje opatrnější formulaci',
  overreach: 'Překračuje historické důkazy',
};

const ISSUE_TYPE_LABELS: Record<string, string> = {
  missing_in_reference_list: 'Chybí v seznamu literatury',
  unused_in_text: 'Necitováno v textu práce',
  metadata_mismatch: 'Nesoulad metadat se zdrojem',
  apa7_format_error: 'Formální chyba APA 7',
  source_not_uploaded: 'Zdroj nebyl nahrán k ověření',
};

export function generateMarkdownReport(project: ReviewProjectState): string {
  const lines: string[] = [];
  const dateStr = new Date().toLocaleDateString('cs-CZ');

  lines.push(`# Odborný recenzní posudek seminární práce`);
  lines.push(`**Hodnocená práce:** ${project.manuscriptName || 'Neuvedeno'}`);
  lines.push(`**Datum kontroly:** ${dateStr}`);
  lines.push(`**Počet nahraných zdrojových dokumentů:** ${project.sources.length}`);
  lines.push('');

  lines.push(`## 1. Přístupnost a úplnost studovaných zdrojů`);
  if (project.sources.length === 0) {
    lines.push('Nebyly nahrány žádné zdrojové dokumenty.');
  } else {
    for (const src of project.sources) {
      const statusText =
        src.status === 'ready' || src.status === 'ocr_completed'
          ? `Kompletně načteno (${src.pageCount} stran)`
          : src.status === 'needs_ocr'
          ? `Částečně nečitelné / vyžaduje OCR (prázdné strany: ${src.emptyPages.join(', ')})`
          : `Chyba načítání: ${src.errorMessage || 'Neznámá chyba'}`;
      lines.push(`- **${src.name}** (${src.category}): ${statusText}`);
    }
  }
  lines.push('');

  lines.push(`## 2. Kontrola kapitoly větu po větě`);
  const reviewedSegments = project.segments.filter((s) => project.segmentResults[s.id]);
  if (reviewedSegments.length === 0) {
    lines.push('Zatím nebyl zkontrolován žádný odstavec.');
  } else {
    for (const seg of reviewedSegments) {
      const res = project.segmentResults[seg.id];
      lines.push(`### Sekce ${seg.index}: ${seg.heading} (str. ${seg.pageNumber})`);
      lines.push(`> ${res.summaryNote}`);
      if (res.unavailableSourcesWarning) {
        lines.push(`**Upozornění na dostupnost zdrojů:** ${res.unavailableSourcesWarning}`);
      }
      lines.push('');

      for (const claim of res.claims) {
        lines.push(`- **Tvrzení:** "${claim.sentence}"`);
        lines.push(
          `  - **Verdikt:** ${VERDICT_LABELS[claim.verdict] || claim.verdict} · **Typ:** ${CATEGORY_LABELS[claim.claimCategory] || claim.claimCategory}`
        );
        if (claim.citedSourcesInText.length > 0) {
          lines.push(`  - **Citace v textu:** ${claim.citedSourcesInText.join('; ')}`);
        }
        for (const ev of claim.evidence) {
          lines.push(
            `  - **Důkaz (${ev.sourceName}, str./snímek ${ev.pageOrSlide}):** "${ev.authenticQuote}" — ${ev.alignmentNote}`
          );
        }
        if (claim.clinicalAndMethodologicalNote) {
          lines.push(`  - **Klinika a metodologie:** ${claim.clinicalAndMethodologicalNote}`);
        }
        if (claim.historicalEpistemicNote) {
          lines.push(`  - **Historie a vlastní úvaha:** ${claim.historicalEpistemicNote}`);
        }
        if (claim.recommendedFix) {
          lines.push(`  - **Doporučená úprava:** ${claim.recommendedFix}`);
        }
        lines.push('');
      }
    }
  }

  lines.push(`## 3. Audit odborné a klinické správnosti (14 oblastí)`);
  if (!project.clinicalAudit) {
    lines.push('Klinický audit zatím nebyl spuštěn.');
  } else {
    lines.push(project.clinicalAudit.overallAssessment);
    lines.push('');
    for (const d of project.clinicalAudit.domains) {
      lines.push(`### ${d.domain} [${COVERAGE_LABELS[d.coverageStatus] || d.coverageStatus}]`);
      lines.push(`- **Zjištění:** ${d.findings}`);
      lines.push(`- **Riziko přenosu mezi diagnózami:** ${d.crossDisorderTransferRisk}`);
      lines.push(`- **Využité zdroje:** ${d.supportingSources}`);
      lines.push(`- **Doporučení:** ${d.recommendation}`);
      lines.push('');
    }
  }

  lines.push(`## 4. Kontrola historických údajů a vlastní úvahy`);
  if (!project.historicalAudit) {
    lines.push('Historicko-epistemologický audit zatím nebyl spuštěn.');
  } else {
    lines.push(project.historicalAudit.overallAssessment);
    if (project.historicalAudit.overreachWarnings.length > 0) {
      lines.push('');
      lines.push(`**Upozornění na překročení historických důkazů:**`);
      for (const w of project.historicalAudit.overreachWarnings) {
        lines.push(`- ${w}`);
      }
    }
    lines.push('');
    for (const item of project.historicalAudit.items) {
      lines.push(
        `- **[${LAYER_LABELS[item.layer] || item.layer} | ${BOUNDARY_LABELS[item.boundaryAssessment] || item.boundaryAssessment}]** "${item.statement}" — ${item.commentary}`
      );
    }
  }
  lines.push('');

  lines.push(`## 5. Kontrola citací a seznamu literatury (APA 7)`);
  if (!project.apaAudit) {
    lines.push('Audit APA 7 zatím nebyl spuštěn.');
  } else {
    lines.push(project.apaAudit.summary);
    lines.push(
      `Rozpoznáno citací v textu: ${project.apaAudit.totalInTextCitations} · Položek v seznamu literatury: ${project.apaAudit.totalReferenceEntries}`
    );
    lines.push('');
    if (project.apaAudit.discrepancies.length > 0) {
      lines.push(`### Zjištěné nesrovnalosti`);
      for (const disc of project.apaAudit.discrepancies) {
        lines.push(
          `- **${disc.citationOrEntry}** (${ISSUE_TYPE_LABELS[disc.issueType] || disc.issueType})`
        );
        lines.push(`  - Problém: ${disc.details}`);
        if (disc.expectedFromSource) {
          lines.push(`  - Dle zdrojového PDF: ${disc.expectedFromSource}`);
        }
        if (disc.correctedApa7) {
          lines.push(`  - Opravený zápis APA 7: ${disc.correctedApa7}`);
        }
      }
    }
  }

  return lines.join('\n');
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadMarkdownReport(project: ReviewProjectState): void {
  const md = generateMarkdownReport(project);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const baseName = (project.manuscriptName || 'posudek-prace').replace(/\.[^.]+$/, '');
  triggerBlobDownload(blob, `recenzni-posudek-${baseName}.md`);
}

function labeledParagraph(label: string, value: string, italicValue = false): Paragraph {
  return new Paragraph({
    spacing: { after: 100 },
    children: [
      new TextRun({ text: `${label}: `, bold: true }),
      new TextRun({ text: value, italics: italicValue }),
    ],
  });
}

function makeTableCell(text: string, bold = false, shadingHex?: string): TableCell {
  return new TableCell({
    shading: shadingHex ? { fill: shadingHex } : undefined,
    margins: { top: 100, bottom: 100, left: 120, right: 120 },
    children: [
      new Paragraph({
        children: [new TextRun({ text: text || '—', bold, size: 20 })],
      }),
    ],
  });
}

const TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
};

export async function downloadDocxReport(project: ReviewProjectState): Promise<void> {
  const dateStr = new Date().toLocaleDateString('cs-CZ');
  const children: (Paragraph | Table)[] = [];

  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 180 },
      children: [new TextRun({ text: 'Odborný recenzní posudek seminární práce', bold: true })],
    })
  );

  children.push(labeledParagraph('Hodnocená práce', project.manuscriptName || 'Neuvedeno'));
  children.push(labeledParagraph('Datum kontroly', dateStr));
  children.push(labeledParagraph('Počet nahraných zdrojových dokumentů', String(project.sources.length)));

  // 1. Sources
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 320, after: 160 },
      children: [new TextRun('1. Přístupnost a úplnost studovaných zdrojů')],
    })
  );

  if (project.sources.length === 0) {
    children.push(new Paragraph({ text: 'Nebyly nahrány žádné zdrojové dokumenty.' }));
  } else {
    for (const src of project.sources) {
      const statusText =
        src.status === 'ready' || src.status === 'ocr_completed'
          ? `Kompletně načteno (${src.pageCount} stran)`
          : src.status === 'needs_ocr'
          ? `Částečně nečitelné / vyžaduje OCR (prázdné strany: ${src.emptyPages.join(', ')})`
          : `Chyba načítání: ${src.errorMessage || 'Neznámá chyba'}`;
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 80 },
          children: [
            new TextRun({ text: `${src.name} `, bold: true }),
            new TextRun({ text: `(${src.category}): ${statusText}` }),
          ],
        })
      );
    }
  }

  // 2. Sentence-by-sentence
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 360, after: 160 },
      children: [new TextRun('2. Kontrola kapitoly větu po větě')],
    })
  );

  const reviewedSegments = project.segments.filter((s) => project.segmentResults[s.id]);
  if (reviewedSegments.length === 0) {
    children.push(new Paragraph({ text: 'Zatím nebyl zkontrolován žádný odstavec.' }));
  } else {
    for (const seg of reviewedSegments) {
      const res = project.segmentResults[seg.id];
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 260, after: 120 },
          children: [new TextRun(`Sekce ${seg.index}: ${seg.heading} (str. ${seg.pageNumber})`)],
        })
      );
      children.push(
        new Paragraph({
          spacing: { after: 120 },
          children: [new TextRun({ text: res.summaryNote, italics: true })],
        })
      );
      if (res.unavailableSourcesWarning) {
        children.push(labeledParagraph('Upozornění na dostupnost zdrojů', res.unavailableSourcesWarning));
      }

      for (const claim of res.claims) {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 80 },
            children: [
              new TextRun({ text: 'Tvrzení: ', bold: true }),
              new TextRun({ text: `„${claim.sentence}“` }),
            ],
          })
        );
        children.push(
          labeledParagraph(
            'Verdikt a kategorie',
            `${VERDICT_LABELS[claim.verdict] || claim.verdict} · ${CATEGORY_LABELS[claim.claimCategory] || claim.claimCategory}`
          )
        );
        if (claim.citedSourcesInText.length > 0) {
          children.push(labeledParagraph('Citace v textu', claim.citedSourcesInText.join('; ')));
        }
        for (const ev of claim.evidence) {
          children.push(
            new Paragraph({
              spacing: { after: 80 },
              indent: { left: 360 },
              children: [
                new TextRun({
                  text: `Důkaz (${ev.sourceName}, str./snímek ${ev.pageOrSlide}): `,
                  bold: true,
                }),
                new TextRun({ text: `„${ev.authenticQuote}“ `, italics: true }),
                new TextRun({ text: `— ${ev.alignmentNote}` }),
              ],
            })
          );
        }
        if (claim.clinicalAndMethodologicalNote) {
          children.push(
            labeledParagraph('Klinika a metodologie', claim.clinicalAndMethodologicalNote)
          );
        }
        if (claim.historicalEpistemicNote) {
          children.push(labeledParagraph('Historie a vlastní úvaha', claim.historicalEpistemicNote));
        }
        if (claim.recommendedFix) {
          children.push(labeledParagraph('Doporučená úprava', claim.recommendedFix));
        }
      }
    }
  }

  // 3. Clinical audit
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 360, after: 160 },
      children: [new TextRun('3. Audit odborné a klinické správnosti (14 oblastí)')],
    })
  );

  if (!project.clinicalAudit) {
    children.push(new Paragraph({ text: 'Klinický audit zatím nebyl spuštěn.' }));
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        text: project.clinicalAudit.overallAssessment,
      })
    );
    for (const d of project.clinicalAudit.domains) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 80 },
          children: [
            new TextRun(`${d.domain} — ${COVERAGE_LABELS[d.coverageStatus] || d.coverageStatus}`),
          ],
        })
      );
      children.push(labeledParagraph('Zjištění', d.findings));
      children.push(labeledParagraph('Riziko přenosu mezi diagnózami', d.crossDisorderTransferRisk));
      children.push(labeledParagraph('Využité zdroje', d.supportingSources));
      children.push(labeledParagraph('Doporučení', d.recommendation));
    }
  }

  // 4. Historical & Epistemic audit
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 360, after: 160 },
      children: [new TextRun('4. Kontrola historických údajů a vlastní úvahy')],
    })
  );

  if (!project.historicalAudit) {
    children.push(new Paragraph({ text: 'Historicko-epistemologický audit zatím nebyl spuštěn.' }));
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        text: project.historicalAudit.overallAssessment,
      })
    );
    if (project.historicalAudit.overreachWarnings.length > 0) {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({ text: 'Upozornění na překročení historických důkazů:', bold: true }),
          ],
        })
      );
      for (const w of project.historicalAudit.overreachWarnings) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 60 },
            text: w,
          })
        );
      }
    }

    if (project.historicalAudit.items.length > 0) {
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: TABLE_BORDERS,
          rows: [
            new TableRow({
              tableHeader: true,
              children: [
                makeTableCell('Tvrzení z práce', true, 'F1F5F9'),
                makeTableCell('Epistemická rovina', true, 'F1F5F9'),
                makeTableCell('Posouzení mezí', true, 'F1F5F9'),
                makeTableCell('Komentář recenzenta', true, 'F1F5F9'),
              ],
            }),
            ...project.historicalAudit.items.map(
              (item) =>
                new TableRow({
                  children: [
                    makeTableCell(item.statement),
                    makeTableCell(LAYER_LABELS[item.layer] || item.layer),
                    makeTableCell(
                      BOUNDARY_LABELS[item.boundaryAssessment] || item.boundaryAssessment
                    ),
                    makeTableCell(item.commentary),
                  ],
                })
            ),
          ],
        })
      );
    }
  }

  // 5. APA 7
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 360, after: 160 },
      children: [new TextRun('5. Kontrola citací a seznamu literatury (APA 7)')],
    })
  );

  if (!project.apaAudit) {
    children.push(new Paragraph({ text: 'Audit APA 7 zatím nebyl spuštěn.' }));
  } else {
    children.push(new Paragraph({ spacing: { after: 100 }, text: project.apaAudit.summary }));
    children.push(
      labeledParagraph(
        'Rozsah kontroly',
        `Citace v textu: ${project.apaAudit.totalInTextCitations} · Položky v seznamu literatury: ${project.apaAudit.totalReferenceEntries}`
      )
    );

    if (project.apaAudit.discrepancies.length > 0) {
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: TABLE_BORDERS,
          rows: [
            new TableRow({
              tableHeader: true,
              children: [
                makeTableCell('Citace / položka', true, 'F1F5F9'),
                makeTableCell('Typ nálezu', true, 'F1F5F9'),
                makeTableCell('Zjištění a srovnání s PDF', true, 'F1F5F9'),
                makeTableCell('Opravený zápis APA 7', true, 'F1F5F9'),
              ],
            }),
            ...project.apaAudit.discrepancies.map(
              (disc) =>
                new TableRow({
                  children: [
                    makeTableCell(disc.citationOrEntry),
                    makeTableCell(ISSUE_TYPE_LABELS[disc.issueType] || disc.issueType),
                    makeTableCell(
                      disc.expectedFromSource
                        ? `${disc.details}\nDle PDF: ${disc.expectedFromSource}`
                        : disc.details
                    ),
                    makeTableCell(disc.correctedApa7),
                  ],
                })
            ),
          ],
        })
      );
    }

    if (project.apaAudit.verifiedEntries.length > 0) {
      children.push(
        new Paragraph({
          spacing: { before: 200, after: 80 },
          children: [
            new TextRun({
              text: `Položky bez zjištěných závad (${project.apaAudit.verifiedEntries.length}):`,
              bold: true,
            }),
          ],
        })
      );
      for (const entry of project.apaAudit.verifiedEntries) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 60 },
            text: entry,
          })
        );
      }
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const baseName = (project.manuscriptName || 'posudek-prace').replace(/\.[^.]+$/, '');
  triggerBlobDownload(blob, `recenzni-posudek-${baseName}.docx`);
}
