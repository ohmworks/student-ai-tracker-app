const { parentPort, workerData } = require('node:worker_threads');
const { dirname, join, sep } = require('node:path');
const { pathToFileURL } = require('node:url');

async function parse() {
  const modulePath = require.resolve('pdfjs-dist/legacy/build/pdf.mjs');
  const assets = dirname(require.resolve('pdfjs-dist/package.json'));
  const { getDocument } = await import(pathToFileURL(modulePath).href);
  const task = getDocument({
    data:workerData.bytes,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,
    stopAtErrors:true,maxImageSize:20_000_000,
    standardFontDataUrl:join(assets,'standard_fonts').split(sep).join('/')+'/',
    cMapUrl:join(assets,'cmaps').split(sep).join('/')+'/',cMapPacked:true,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages < 1 || pdf.numPages > workerData.limit) return { error:'too_many_pages' };
    if (workerData.preview) {
      if (workerData.preview>pdf.numPages) return { error:'unreadable_pdf' };
      const { createCanvas } = require('@napi-rs/canvas');
      const page = await pdf.getPage(workerData.preview);
      const original = page.getViewport({scale:1});
      if (!(original.width>0 && original.height>0)) return { error:'unreadable_pdf' };
      const scale = Math.min(900/original.width,1200/original.height);
      const viewport = page.getViewport({scale});
      const canvas = createCanvas(Math.max(1,Math.ceil(viewport.width)),Math.max(1,Math.ceil(viewport.height)));
      await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport,annotationMode:0}).promise;
      return { png:canvas.toBuffer('image/png') };
    }
    const pages = [];
    if (workerData.extract) for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      let text = '';
      let previousY;
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const y = item.transform[5];
        if (previousY !== undefined && Math.abs(y-previousY)>3 && !text.endsWith('\n')) text += '\n';
        text += item.str + (item.hasEOL ? '\n' : ' ');
        previousY = y;
        if (text.length > 12000) break;
      }
      pages.push({ page:number,text:text.trim() });
      page.cleanup();
    }
    return { count:pdf.numPages,pages };
  } finally { await task.destroy().catch(()=>{}); }
}
function respond(result) {
  parentPort.postMessage(result);
  parentPort.close();
}
parse().then(respond,()=>respond({error:'unreadable_pdf'}));
