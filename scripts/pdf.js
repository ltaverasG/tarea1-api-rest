// Convierte docs/DOCUMENTACION.md en PDF (docs/Tarea1-API-REST-Luis-Taveras.pdf).
import puppeteer from 'puppeteer-core';
import { marked } from 'marked';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = fileURLToPath(new URL('../', import.meta.url));
const DOCS = join(RAIZ, 'docs');
const SALIDA = join(DOCS, 'Tarea1-API-REST-Luis-Taveras.pdf');

const ejecutable = [
  process.env.NAVEGADOR,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
  .filter(Boolean)
  .find((r) => existsSync(r));
if (!ejecutable) throw new Error('No se encontró Chrome ni Edge; indique la ruta en la variable NAVEGADOR');

const markdown = readFileSync(join(DOCS, 'DOCUMENTACION.md'), 'utf8')
  // El índice con enlaces internos no aplica en papel: se reemplaza por la portada.
  .replace(/## Contenido[\s\S]*?---\n/, '');
const cuerpo = marked.parse(markdown.split('\n').slice(1).join('\n'));

const html = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<base href="${pathToFileURL(DOCS).href}/">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700&display=swap">
<style>
  @page { size: A4; margin: 18mm 16mm 18mm; }
  body { font: 10.5pt/1.5 system-ui, "Segoe UI", sans-serif; color: #1b2236; }
  .portada { height: 250mm; display: flex; flex-direction: column; align-items: center; text-align: center; page-break-after: always; font-family: Montserrat, system-ui, sans-serif; color: #1b2236; }
  .portada img.logo { width: 92mm; border: 0; border-radius: 0; margin: 14mm auto 16mm; }
  .portada .etiqueta { font-weight: 700; font-size: 12.5pt; margin: 0 0 6px; }
  .portada .tema { font-size: 17pt; color: #174a6b; margin: 6px 0 2px; }
  .portada .subtema { font-size: 11pt; color: #5f6b85; margin: 0 0 14mm; }
  .portada .dato { font-size: 11.5pt; margin: 0 0 16mm; }
  .portada b { font-weight: 700; }
  h1 { font-size: 20pt; }
  h2 { font-size: 16pt; border-bottom: 2px solid #4f5bd5; padding-bottom: 4px; margin-top: 26px; page-break-after: avoid; }
  h2:not(:first-of-type) { page-break-before: always; }
  h3 { font-size: 12.5pt; page-break-after: avoid; }
  table { border-collapse: collapse; width: 100%; margin: 10px 0; font-size: 9pt; page-break-inside: avoid; }
  th, td { border: 1px solid #d8deea; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #f0f2f8; }
  code { font-family: Consolas, ui-monospace, monospace; font-size: 8.8pt; background: #f0f2f8; padding: 1px 4px; border-radius: 3px; }
  pre { background: #0f1424; color: #d6dcef; padding: 10px 12px; border-radius: 6px; white-space: pre-wrap; font-size: 8.5pt; page-break-inside: avoid; }
  pre code { background: none; color: inherit; padding: 0; }
  img { max-width: 100%; display: block; margin: 8px auto 14px; border: 1px solid #e2e7f0; border-radius: 6px; page-break-inside: avoid; }
  img[alt^="HTTP"], img[alt^="Swagger"], img[alt^="Pruebas"] { max-height: 235mm; width: auto; }
  blockquote { margin: 10px 0; padding: 6px 12px; border-left: 4px solid #d48a00; background: #fff8e8; color: #6b4a00; }
  p, li { orphans: 3; widows: 3; }
  a { color: #4f5bd5; text-decoration: none; }
</style></head><body>
<section class="portada">
  <img class="logo" src="img/logo-unapec.png" alt="UNAPEC">
  <p class="etiqueta">TAREA #1</p>
  <p class="tema">Implementación de una API REST</p>
  <p class="subtema">Mercadito RD: integración de un Inventario y una Tienda en línea</p>
  <p class="etiqueta">Presentado por:</p>
  <p class="dato">Luis Eduardo Taveras Gonzalez <b>|</b> ID: A00116688</p>
  <p class="etiqueta">Asignatura:</p>
  <p class="dato">ISO-810</p>
</section>
${cuerpo.replace(/^[\s\S]*?(?=<h2)/, '')}
</body></html>`;

const navegador = await puppeteer.launch({ executablePath: ejecutable, headless: true, args: ['--allow-file-access-from-files'] });
const pagina = await navegador.newPage();
const temporal = join(DOCS, '.pdf-temporal.html');
writeFileSync(temporal, html);
try {
  await pagina.goto(pathToFileURL(temporal).href, { waitUntil: 'networkidle0' });
  await pagina.pdf({
    path: SALIDA,
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate:
      '<div style="font-size:8px;color:#8c96b3;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>Tarea #1 — Implementación de una API · ISO-810 · Luis E. Taveras Gonzalez (A00116688)</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
  });
  console.log(`PDF generado: ${SALIDA}`);
} finally {
  rmSync(temporal, { force: true });
  await navegador.close();
}
