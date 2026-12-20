import type { PresentationDeck } from '../shared/types';

export interface RenderProgressCallback {
  (current: number, total: number, statusText: string): void;
}

function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Falha ao converter página para imagem.'));
      },
      type,
      quality
    );
  });
}

async function renderPdfToBlobs(
  file: File,
  onProgress?: RenderProgressCallback
): Promise<Blob[]> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;
  const blobs: Blob[] = [];

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    onProgress?.(pageNum, totalPages, `Renderizando página ${pageNum} de ${totalPages} do PDF...`);
    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    // Target ~1600px width for crisp visual fidelity while keeping upload fast
    const targetScale = Math.min(2.4, Math.max(1.4, 1600 / baseViewport.width));
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto 2D indisponível.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    blobs.push(await canvasToBlob(canvas, 'image/png'));
  }

  return blobs;
}

async function renderDocxToBlobs(
  file: File,
  onProgress?: RenderProgressCallback
): Promise<Blob[]> {
  onProgress?.(0, 1, 'Preparando visualização fiel do documento Word...');
  const [{ renderAsync }, { toBlob }] = await Promise.all([
    import('docx-preview'),
    import('html-to-image'),
  ]);
  const arrayBuffer = await file.arrayBuffer();

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '1000px';
  host.style.background = '#FFFFFF';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  try {
    await renderAsync(arrayBuffer, host, undefined, {
      className: 'docx-visual-page',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      breakPages: true,
      useBase64URL: true,
    });

    // Wait briefly for embedded images/fonts to settle
    await new Promise((r) => setTimeout(r, 150));

    const pageElements = Array.from(host.querySelectorAll('section.docx-visual-page'));
    const targets = pageElements.length > 0 ? pageElements : [host];
    const blobs: Blob[] = [];

    for (let i = 0; i < targets.length; i++) {
      const el = targets[i] as HTMLElement;
      onProgress?.(i + 1, targets.length, `Fotografando página ${i + 1} de ${targets.length}...`);
      const blob = await toBlob(el, {
        backgroundColor: '#FFFFFF',
        pixelRatio: 1.5,
      });
      if (blob) {
        blobs.push(blob);
      }
    }

    if (blobs.length === 0) {
      throw new Error('Não foi possível renderizar páginas visuais do documento.');
    }
    return blobs;
  } finally {
    document.body.removeChild(host);
  }
}

function parseHexColor(val: string | null | undefined): string | null {
  if (!val) return null;
  const clean = val.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean}`;
  return null;
}

function resolveZipPath(baseDir: string, target: string): string {
  const parts = (baseDir ? `${baseDir}/${target}` : target).split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

function loadImgFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

async function renderPptxToBlobs(
  file: File,
  onProgress?: RenderProgressCallback
): Promise<Blob[]> {
  onProgress?.(0, 1, 'Carregando slides da apresentação...');
  const JSZip = (await import('jszip')).default;
  const arrayBuffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);
  const parser = new DOMParser();

  // Read presentation dimensions
  let slideWidthEmu = 12192000; // default 16:9 (13.333 in)
  let slideHeightEmu = 6858000; // default 7.5 in
  const presXmlText = await zip.file('ppt/presentation.xml')?.async('string');
  const slideOrder: string[] = [];

  if (presXmlText) {
    const presDoc = parser.parseFromString(presXmlText, 'application/xml');
    const sldSz = presDoc.getElementsByTagName('p:sldSz')[0];
    if (sldSz) {
      const cx = Number(sldSz.getAttribute('cx'));
      const cy = Number(sldSz.getAttribute('cy'));
      if (cx > 0 && cy > 0) {
        slideWidthEmu = cx;
        slideHeightEmu = cy;
      }
    }

    const presRelsText = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string');
    if (presRelsText) {
      const relsDoc = parser.parseFromString(presRelsText, 'application/xml');
      const relMap = new Map<string, string>();
      for (const rel of Array.from(relsDoc.getElementsByTagName('Relationship'))) {
        const id = rel.getAttribute('Id');
        const target = rel.getAttribute('Target');
        if (id && target) relMap.set(id, resolveZipPath('ppt', target));
      }
      for (const sldId of Array.from(presDoc.getElementsByTagName('p:sldId'))) {
        const rId = sldId.getAttribute('r:id');
        if (rId && relMap.has(rId)) {
          slideOrder.push(relMap.get(rId)!);
        }
      }
    }
  }

  if (slideOrder.length === 0) {
    const matched = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] || 0);
        return na - nb;
      });
    slideOrder.push(...matched);
  }

  if (slideOrder.length === 0) {
    throw new Error('Nenhum slide encontrado no arquivo PPTX.');
  }

  const canvasWidth = 1600;
  const canvasHeight = Math.round((canvasWidth * slideHeightEmu) / slideWidthEmu);
  const scaleX = canvasWidth / slideWidthEmu;
  const scaleY = canvasHeight / slideHeightEmu;
  const blobs: Blob[] = [];

  for (let i = 0; i < slideOrder.length; i++) {
    const slidePath = slideOrder[i];
    onProgress?.(i + 1, slideOrder.length, `Renderizando slide ${i + 1} de ${slideOrder.length}...`);

    const slideXmlText = await zip.file(slidePath)?.async('string');
    if (!slideXmlText) continue;

    const slideDoc = parser.parseFromString(slideXmlText, 'application/xml');
    const slideBase = slidePath.split('/').slice(0, -1).join('/');
    const slideFile = slidePath.split('/').pop() || '';
    const relsPath = `${slideBase}/_rels/${slideFile}.rels`;
    const relsText = await zip.file(relsPath)?.async('string');

    const relTargets = new Map<string, string>();
    if (relsText) {
      const relsDoc = parser.parseFromString(relsText, 'application/xml');
      for (const rel of Array.from(relsDoc.getElementsByTagName('Relationship'))) {
        const id = rel.getAttribute('Id');
        const target = rel.getAttribute('Target');
        if (id && target) {
          relTargets.set(id, resolveZipPath(slideBase, target));
        }
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    // Background fill
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const bgEl = slideDoc.getElementsByTagName('p:bg')[0];
    if (bgEl) {
      const srgb = bgEl.getElementsByTagName('a:srgbClr')[0];
      const bgHex = parseHexColor(srgb?.getAttribute('val'));
      if (bgHex) {
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      }
      const bgBlip = bgEl.getElementsByTagName('a:blip')[0];
      const embedId = bgBlip?.getAttribute('r:embed');
      if (embedId && relTargets.has(embedId)) {
        const mediaBlob = await zip.file(relTargets.get(embedId)!)?.async('blob');
        if (mediaBlob) {
          try {
            const img = await loadImgFromBlob(mediaBlob);
            ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
          } catch {
            // ignore broken bg image
          }
        }
      }
    }

    const spTree = slideDoc.getElementsByTagName('p:spTree')[0];
    if (spTree) {
      for (const child of Array.from(spTree.children)) {
        const tag = child.tagName;
        if (tag === 'p:pic') {
          const blip = child.getElementsByTagName('a:blip')[0];
          const embedId = blip?.getAttribute('r:embed');
          const off = child.getElementsByTagName('a:off')[0];
          const ext = child.getElementsByTagName('a:ext')[0];
          if (embedId && relTargets.has(embedId) && off && ext) {
            const x = Number(off.getAttribute('x') || 0) * scaleX;
            const y = Number(off.getAttribute('y') || 0) * scaleY;
            const w = Number(ext.getAttribute('cx') || 0) * scaleX;
            const h = Number(ext.getAttribute('cy') || 0) * scaleY;
            const mediaBlob = await zip.file(relTargets.get(embedId)!)?.async('blob');
            if (mediaBlob && w > 0 && h > 0) {
              try {
                const img = await loadImgFromBlob(mediaBlob);
                ctx.drawImage(img, x, y, w, h);
              } catch {
                // skip
              }
            }
          }
        } else if (tag === 'p:sp') {
          const xfrm = child.getElementsByTagName('a:xfrm')[0];
          const off = xfrm?.getElementsByTagName('a:off')[0];
          const ext = xfrm?.getElementsByTagName('a:ext')[0];
          if (!off || !ext) continue;

          const x = Number(off.getAttribute('x') || 0) * scaleX;
          const y = Number(off.getAttribute('y') || 0) * scaleY;
          const w = Number(ext.getAttribute('cx') || 0) * scaleX;
          const h = Number(ext.getAttribute('cy') || 0) * scaleY;

          // Shape fill & border
          const spPr = child.getElementsByTagName('p:spPr')[0];
          if (spPr) {
            const solidFill = Array.from(spPr.children).find((el) => el.tagName === 'a:solidFill');
            const fillHex = parseHexColor(
              solidFill?.getElementsByTagName('a:srgbClr')[0]?.getAttribute('val')
            );
            const prstGeom = spPr.getElementsByTagName('a:prstGeom')[0]?.getAttribute('prst');
            if (fillHex && w > 0 && h > 0) {
              ctx.fillStyle = fillHex;
              if (prstGeom === 'ellipse') {
                ctx.beginPath();
                ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
                ctx.fill();
              } else {
                ctx.fillRect(x, y, w, h);
              }
            }
            const ln = spPr.getElementsByTagName('a:ln')[0];
            const lnHex = parseHexColor(
              ln?.getElementsByTagName('a:srgbClr')[0]?.getAttribute('val')
            );
            if (lnHex && w > 0 && h > 0) {
              ctx.strokeStyle = lnHex;
              ctx.lineWidth = Math.max(1.5, (Number(ln?.getAttribute('w') || 12700) / 12700) * 1.5);
              ctx.strokeRect(x, y, w, h);
            }
          }

          // Text body positioned in shape box
          const txBody = child.getElementsByTagName('p:txBody')[0];
          if (txBody && w > 0 && h > 0) {
            let cursorY = y + 14;
            const padX = 14;
            const maxW = Math.max(40, w - padX * 2);

            for (const pEl of Array.from(txBody.getElementsByTagName('a:p'))) {
              const pPr = pEl.getElementsByTagName('a:pPr')[0];
              const align = pPr?.getAttribute('algn') || 'l';
              const runs = Array.from(pEl.getElementsByTagName('a:r'));
              if (runs.length === 0) {
                cursorY += 22;
                continue;
              }

              // Combine runs for clean line wrapping using first run style as anchor
              const firstRPr = runs[0].getElementsByTagName('a:rPr')[0];
              const szHundredths = Number(firstRPr?.getAttribute('sz') || 1800);
              const fontPx = Math.max(14, Math.round((szHundredths / 100) * (canvasWidth / 960)));
              const isBold = firstRPr?.getAttribute('b') === '1';
              const colorHex =
                parseHexColor(
                  firstRPr?.getElementsByTagName('a:srgbClr')[0]?.getAttribute('val')
                ) || '#0F172A';

              const lineText = runs
                .map((r) => r.getElementsByTagName('a:t')[0]?.textContent || '')
                .join('');

              ctx.font = `${isBold ? '700' : '400'} ${fontPx}px "DM Sans", sans-serif`;
              ctx.fillStyle = colorHex;
              ctx.textBaseline = 'top';

              const words = lineText.split(/\s+/).filter(Boolean);
              const lines: string[] = [];
              let currentLine = '';
              for (const word of words) {
                const candidate = currentLine ? `${currentLine} ${word}` : word;
                if (ctx.measureText(candidate).width > maxW && currentLine) {
                  lines.push(currentLine);
                  currentLine = word;
                } else {
                  currentLine = candidate;
                }
              }
              if (currentLine) lines.push(currentLine);

              for (const ln of lines) {
                let drawX = x + padX;
                if (align === 'ctr') {
                  drawX = x + w / 2;
                  ctx.textAlign = 'center';
                } else if (align === 'r') {
                  drawX = x + w - padX;
                  ctx.textAlign = 'right';
                } else {
                  ctx.textAlign = 'left';
                }
                if (cursorY < y + h - 4) {
                  ctx.fillText(ln, drawX, cursorY);
                }
                cursorY += fontPx * 1.28;
              }
              cursorY += fontPx * 0.25;
            }
            ctx.textAlign = 'left';
          }
        }
      }
    }

    blobs.push(await canvasToBlob(canvas, 'image/png'));
  }

  return blobs;
}

export async function processAndUploadPresentationFiles(
  fileList: FileList | File[],
  uploadedBy: string,
  onProgress?: RenderProgressCallback
): Promise<PresentationDeck> {
  const files = Array.from(fileList);
  if (files.length === 0) {
    throw new Error('Selecione ao menos um arquivo.');
  }

  const first = files[0];
  const ext = first.name.split('.').pop()?.toLowerCase() || '';

  let pageBlobs: Blob[] = [];
  let title = first.name.replace(/\.[^/.]+$/, '');
  let fileType = ext.toUpperCase() || 'ARQUIVO';

  if (files.length === 1 && ext === 'pdf') {
    pageBlobs = await renderPdfToBlobs(first, onProgress);
    fileType = 'PDF';
  } else if (files.length === 1 && ext === 'docx') {
    pageBlobs = await renderDocxToBlobs(first, onProgress);
    fileType = 'DOCX';
  } else if (files.length === 1 && ext === 'pptx') {
    pageBlobs = await renderPptxToBlobs(first, onProgress);
    fileType = 'PPTX';
  } else if (files.every((f) => /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name))) {
    fileType = files.length > 1 ? 'SLIDESHOW' : ext.toUpperCase();
    if (files.length > 1) {
      title = `${title} (+${files.length - 1} slides)`;
    }
    for (let i = 0; i < files.length; i++) {
      onProgress?.(i + 1, files.length, `Preparando slide ${i + 1} de ${files.length}...`);
      pageBlobs.push(files[i]);
    }
  } else {
    throw new Error(
      'Formato não suportado diretamente. Envie arquivos PDF, imagens (PNG, JPG, WebP, SVG), DOCX ou PPTX.'
    );
  }

  onProgress?.(pageBlobs.length, pageBlobs.length, 'Enviando páginas visuais para a sala...');

  const formData = new FormData();
  formData.append('title', title);
  formData.append('fileType', fileType);

  pageBlobs.forEach((blob, idx) => {
    const extName = blob.type.includes('jpeg')
      ? 'jpg'
      : blob.type.includes('webp')
        ? 'webp'
        : blob.type.includes('svg')
          ? 'svg'
          : 'png';
    formData.append('pages', blob, `page-${idx + 1}.${extName}`);
  });

  const resp = await fetch('/api/presentations', {
    method: 'POST',
    body: formData,
  });

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody.error || 'Erro ao enviar apresentação.');
  }

  const data = await resp.json();
  return {
    id: data.id,
    title: data.title,
    fileType: data.fileType,
    uploadedBy,
    totalPages: data.totalPages,
    pageUrls: data.pageUrls,
    currentPage: 1,
  };
}
