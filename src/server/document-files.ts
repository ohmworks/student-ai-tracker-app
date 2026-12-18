import 'server-only';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { imageSize } from 'image-size';
import { uploadLimit, uploadPageLimit } from '../contracts/study';

export class DocumentError extends Error {
  constructor(readonly code: string) { super(code); }
}
export async function readUpload(request: Request) {
  if (Number(request.headers.get('content-length')) > uploadLimit) throw new DocumentError('file_too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new DocumentError('invalid_file');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > uploadLimit) { await reader.cancel(); throw new DocumentError('file_too_large'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
type PdfText = { count:number; pages:{ page:number; text:string }[] };
function pdfWork<Result>(bytes:Buffer, options:{ extract?:boolean; preview?:number }) {
  return new Promise<Result>((complete,fail)=>{
    // Load the traced Node file directly so PDF.js can find its packaged assets.
    const worker = Reflect.construct(Worker,[join(process.cwd(),'scripts','pdf-parser.cjs'), {
      workerData:{ bytes:new Uint8Array(bytes),...options,limit:uploadPageLimit }, execArgv:[], env:{},
      resourceLimits:{ maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:24,stackSizeMb:4 },
    }]) as Worker;
    let settled = false;
    const unreadable = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate().catch(()=>{});
      fail(new DocumentError('unreadable_pdf'));
    };
    const timer = setTimeout(unreadable,8000);
    worker.once('message',(result:(Result & object) | {error:string})=>{
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Let PDF.js/native canvas finish teardown normally. Terminating a
      // successful worker mid-teardown can crash the host on Windows.
      if ('error' in result) fail(new DocumentError(result.error));
      else complete(result);
    });
    worker.once('error',unreadable);
    worker.once('exit',()=>{ if (!settled) unreadable(); });
  });
}
export const readPdf = (bytes:Buffer,extract:boolean) => pdfWork<PdfText>(bytes,{extract});
export const previewPdf = async (bytes:Buffer,page:number) =>
  (await pdfWork<{png:Uint8Array}>(bytes,{preview:page})).png;

export async function inspectFile(bytes: Buffer, imageOnly: boolean) {
  if (bytes.subarray(0, 5).toString('ascii') === '%PDF-' && !imageOnly) {
    return { mime: 'application/pdf', pages: (await readPdf(bytes, false)).count };
  }
  const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpg = bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!png && !jpg) throw new DocumentError('invalid_file');
  try {
    const { width, height } = imageSize(bytes);
    if (!width || !height || width * height > 20_000_000) throw new Error('Dimensions');
  } catch { throw new DocumentError('image_dimensions'); }
  return { mime: png ? 'image/png' : 'image/jpeg', pages: 1 };
}
export const documentErrorText: Record<string,string> = {
  invalid_file: 'Choose a PDF, JPG or PNG. Question attachments must be JPG or PNG.',
  file_too_large: 'Choose a file of 3 MiB or less.',
  too_many_pages: 'Choose a PDF with at most 15 pages.',
  image_dimensions: 'Choose a valid image of at most 20 megapixels.',
  unreadable_pdf: 'The PDF could not be opened. Try an unlocked copy.',
  needs_vision: 'This file needs vision extraction. Try again once the AI provider is configured.',
  no_text: 'No readable material was found. Try a clearer document.',
  provider_unavailable: 'The provider could not process this file. Retry or enter it manually.',
  lease_expired: 'Processing was interrupted. Retry when the worker is available.',
};
