import 'server-only';
import { ZodError } from 'zod';
import { noteExtraction, timetableExtraction } from '../contracts/study';
import { extractEmbeddedTimetable } from '../domain/timetable-import';
import { aiConfigured } from './block-b';
import { ProviderError, structuredExtraction } from './ai-provider';
import { readPdf } from './document-files';

export type DocumentInput = { mime: string; kind: 'timetable'|'notes'; pages: number; base64: string };
export async function extractDocument(doc: DocumentInput) {
  const embedded = doc.mime === 'application/pdf'
    ? (await readPdf(Buffer.from(doc.base64, 'base64'), true)).pages : [];
  const readable = embedded.filter(page => page.text.trim().length >= 12);
  const whole = readable.map(page => 'Page ' + page.page + '\n' + page.text).join('\n').slice(0, 45000);
  const needsVision = readable.length < doc.pages;
  try {
    if (doc.kind === 'timetable') {
      const local = extractEmbeddedTimetable(whole);
      if (local.rows.length && !needsVision && (!local.warning || !aiConfigured())) return local;
      if (!aiConfigured() && local.rows.length) return { ...local,
        warning: 'Some pages or lines need manual review. Compare these rows with the original.' };
      if (!aiConfigured() && !needsVision) throw new ProviderError('no_text');
      // Successfully parsed readable PDFs return locally above. Only scans or
      // layouts the local parser cannot reliably extract need the original.
      const complexLayout = !local.rows.length || !!local.warning;
      const source = needsVision || complexLayout ? doc : null;
      const data = timetableExtraction.parse(await structuredExtraction(source, whole || 'Read the attached timetable.',
        'Return {"rows":[{"subject":"verbatim label","weekday":1,"local_start":"HH:MM","local_end":"HH:MM",' +
        '"lecture_type":"theory","batch":null,"room":null,"issues":[]}],"warning":null}. Monday=1. Maximum 25 weekly rows.' +
        ' Use null for unknown times, weekdays, lecture types, rooms and batches, and flag uncertainty in issues. ' +
        'Use practical for lab. Do not invent entries. If rows are omitted or ambiguous, include a warning.', timetableExtraction));
      if (!data.rows.length) throw new ProviderError('no_text');
      return data;
    }
    let extracted: { page: number; text: string }[] = [];
    let warning = needsVision ? 'Some pages have no readable text.' : null;
    if (needsVision && aiConfigured()) {
      const data = noteExtraction.parse(await structuredExtraction(doc, 'Transcribe pages in original order. Expected page count: ' + doc.pages,
        'Return {"pages":[{"page":1,"text":"transcribed text, maximum 4200 characters"}],"warning":null}. ' +
        'Page numbers must refer to the original physical pages. Omit unreadable pages, and never infer missing text.', noteExtraction));
      extracted = data.pages.filter(page => page.page <= doc.pages);
      warning = data.warning ?? (new Set([...readable, ...extracted].map(page => page.page)).size < doc.pages
        ? 'Some pages have no readable text.' : 'Scanned text may contain transcription errors.');
    }
    const pages = [...new Map([...extracted, ...readable].map(page => [page.page, { ...page, text: page.text.slice(0,4200) }])).values()]
      .sort((a,b) => a.page-b.page);
    if (!pages.length) throw new ProviderError(needsVision && !aiConfigured() ? 'needs_vision' : 'no_text');
    return { pages, warning };
  } catch (error) {
    if (error instanceof ZodError) throw new ProviderError('provider_unavailable', 30);
    throw error;
  }
}
