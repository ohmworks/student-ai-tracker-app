import { z } from 'zod';
import { appOrigin } from '../../../../../auth-policy';
import { uuid } from '../../../../../contracts/schemas';
import { documentKinds } from '../../../../../contracts/study';
import { accountMutation, accountRequest, limited } from '../../../../../server/account-http';
import { failure, success } from '../../../../../server/http';
import { DocumentError, documentErrorText, inspectFile, readUpload } from '../../../../../server/document-files';
import { studyDb, studyService, workerConfigured } from '../../../../../server/block-b';

const upload = z.object({ id: uuid, semester_id: uuid, course_id: uuid.nullable(), kind: z.enum(documentKinds),
  filename: z.string().trim().min(1).max(160) });
const action = z.strictObject({ id: uuid, action: z.enum(['delete','retry']) });
export const runtime = 'nodejs';
export function POST(request: Request) {
  return accountRequest(async (student, requestId) => {
    if (request.headers.get('origin') !== appOrigin()) return failure('PERMISSION_DENIED', 'Request origin was denied.', requestId);
    if (!workerConfigured()) return failure('EXTERNAL_SERVICE_UNAVAILABLE', 'Document processing is unavailable until the worker is configured.', requestId);
    let filename: string;
    try { filename = decodeURIComponent(request.headers.get('x-filename') ?? ''); }
    catch { return failure('VALIDATION_ERROR', 'The file name is invalid.', requestId); }
    const details = upload.safeParse({
      id: request.headers.get('idempotency-key'), semester_id: request.headers.get('x-semester'),
      course_id: request.headers.get('x-course'), kind: request.headers.get('x-document-kind'), filename,
    });
    if (!details.success || request.headers.get('content-type') !== 'application/octet-stream') {
      return failure('VALIDATION_ERROR', 'Choose a file and a published subject where required.', requestId);
    }
    const intake = await studyDb(student).rpc('block_b_allow_upload');
    if (intake.error) throw intake.error;
    if (!intake.data) return limited(requestId);
    try {
      const bytes = await readUpload(request);
      const file = await inspectFile(bytes, details.data.kind === 'question');
      const { data, error } = await studyService().rpc('block_b_upload', {
        student: student.userId, input: { ...details.data, ...file, base64: bytes.toString('base64') },
      });
      if (error?.code === '42501') return failure('PERMISSION_DENIED', 'Choose a published semester and subject.', requestId);
      if (error?.code === '23505') return failure('RESOURCE_CONFLICT', 'This upload changed. Choose the file again.', requestId);
      if (error) throw error;
      if ((data as {limited?: boolean}).limited) return failure('RATE_LIMITED', 'You reached the document quota. Remove unused files or try tomorrow.', requestId);
      return success(data, requestId, { status: 202 });
    } catch (error) {
      if (error instanceof DocumentError) {
        return failure('VALIDATION_ERROR', documentErrorText[error.code], requestId, error.code === 'file_too_large' ? 413 : 422);
      }
      throw error;
    }
  });
}
export function PATCH(request: Request) {
  return accountMutation(request, action, async (student,id,body,key) => {
    if (body.action === 'retry' && !workerConfigured()) return failure('EXTERNAL_SERVICE_UNAVAILABLE','Document processing is unavailable.',id);
    const { data, error } = await studyDb(student).rpc('block_b_document_action',
      { document: body.id, action: body.action, request_key: key });
    if (error?.code === '23505') return limited(id);
    if (error) throw error;
    return data ? success({ saved:true }, id) : failure('RESOURCE_NOT_FOUND','This document could not be changed.',id);
  });
}
