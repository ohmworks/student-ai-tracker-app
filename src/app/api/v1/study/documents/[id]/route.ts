import { uuid } from '../../../../../../contracts/schemas';
import { accountRequest } from '../../../../../../server/account-http';
import { failure } from '../../../../../../server/http';
import { studyDb } from '../../../../../../server/block-b';
import { previewPdf, DocumentError } from '../../../../../../server/document-files';

export const runtime = 'nodejs';

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return accountRequest(async (student, id) => {
    const document = uuid.safeParse((await context.params).id);
    if (!document.success) return failure('RESOURCE_NOT_FOUND', 'This document is unavailable.', id);
    const result = await studyDb(student).rpc('block_b_original', { document: document.data });
    if (result.error) throw result.error;
    if (!result.data) return failure('RESOURCE_NOT_FOUND', 'This document is unavailable.', id);
    const data = result.data as { base64: string; filename: string; mime: string };
    const query = new URL(request.url).searchParams;
    const inline = query.get('preview') === '1';
    let bytes = new Uint8Array(Buffer.from(data.base64,'base64'));
    let mime = data.mime;
    if (inline && mime === 'application/pdf') {
      const page = Number(query.get('page') ?? 1);
      if (!Number.isInteger(page) || page<1 || page>15) return failure('VALIDATION_ERROR','Choose a valid page.',id);
      try { bytes = new Uint8Array(await previewPdf(Buffer.from(bytes),page)); mime='image/png'; }
      catch (error) {
        if (error instanceof DocumentError) return failure('PROCESSING_FAILED','Preview unavailable. Download the original PDF.',id);
        throw error;
      }
    }
    const filename = encodeURIComponent(data.filename).replace(/['()*]/g, value => '%' + value.charCodeAt(0).toString(16));
    return new Response(bytes, { headers: {
      'Content-Type': mime,
      'Content-Disposition': inline ? 'inline' : "attachment; filename*=UTF-8''" + filename,
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'self'",
    } });
  });
}
