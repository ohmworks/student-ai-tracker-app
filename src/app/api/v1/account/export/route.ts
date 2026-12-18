import { z } from 'zod';
import { exportResponse } from '../../../../../contracts/accounts';
import { uuid } from '../../../../../contracts/schemas';
import { accountLimit, accountRequest } from '../../../../../server/account-http';
import { studyDb } from '../../../../../server/block-b';
import { success } from '../../../../../server/http';

export function GET(request: Request) {
  return accountRequest(async (student, id) => {
    const throttled = await accountLimit(student, id, 'export');
    if (throttled) return throttled;
    const { data, error } = await student.db.rpc('account_export');
    if (error) throw error;
    const exported = exportResponse.parse(data);
    if (new URL(request.url).searchParams.get('include') !== 'documents') {
      const response = success(exported, id);
      response.headers.set('Content-Disposition', 'attachment; filename="student-tracker-export.json"');
      return response;
    }
    const parsed = z.array(z.object({ id:uuid })).max(50).parse(exported.block_b?.documents ?? []);
    const encoder = new TextEncoder();
    let position = -1;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (position === -1) {
          controller.enqueue(encoder.encode(JSON.stringify(exported).slice(0,-1)+',"original_documents":['));
          position++;
          return;
        }
        if (position === parsed.length) {
          controller.enqueue(encoder.encode(']}'));
          controller.close();
          return;
        }
        const { id: documentId } = parsed[position];
        try {
          const original = await studyDb(student).rpc('block_b_original', { document:documentId });
          if (original.error) throw original.error;
          controller.enqueue(encoder.encode((position ? ',' : '')+JSON.stringify({ id:documentId, original:original.data })));
          position++;
        } catch { controller.error(new Error('Document export interrupted')); }
      },
    });
    return new Response(stream,{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
      'Content-Disposition':'attachment; filename="student-tracker-export-with-documents.json"'}});
  });
}
