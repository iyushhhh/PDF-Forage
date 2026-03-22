const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const util = require('util');
const pdfParse = require('pdf-parse');
const { v4: uuidv4 } = require('uuid');

const execAsync = util.promisify(exec);
const app = express();

// Render assigns PORT dynamically — always use process.env.PORT
const PORT = process.env.PORT || 3000;
const IS_WINDOWS = process.platform === 'win32';

// ─── Directories ──────────────────────────────────────────────────────────────
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const OUTPUT_DIR = path.join(__dirname, 'outputs');
[UPLOAD_DIR, OUTPUT_DIR].forEach(d => fs.mkdirSync(d, { recursive: true }));

// ─── Logger ───────────────────────────────────────────────────────────────────
const log = {
  info:  (...a) => console.log (`[${new Date().toISOString()}] [INFO] `, ...a),
  warn:  (...a) => console.warn(`[${new Date().toISOString()}] [WARN] `, ...a),
  error: (...a) => console.error(`[${new Date().toISOString()}] [ERROR]`, ...a),
};

// ─── Windows Tool Path Resolution ─────────────────────────────────────────────
function findTool(name) {
  if (!IS_WINDOWS) return name;
  const candidates = {
    libreoffice: [
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    ],
    magick: [
      'C:\\Program Files\\ImageMagick-7.1.2-Q16-HDRI\\magick.exe',
      'C:\\ProgramData\\chocolatey\\bin\\magick.exe',
    ],
    pdftocairo: [
      'C:\\poppler\\poppler-24.08.0\\Library\\bin\\pdftocairo.exe',
      'C:\\poppler\\bin\\pdftocairo.exe',
    ],
    'ebook-convert': [
      'C:\\Program Files\\Calibre2\\ebook-convert.exe',
      'C:\\Program Files (x86)\\Calibre2\\ebook-convert.exe',
    ],
  };
  const paths = candidates[name] || [];
  for (const p of paths) {
    if (fs.existsSync(p)) return `"${p}"`;
  }
  return name;
}

function getIMCommand() {
  if (!IS_WINDOWS) return 'convert';
  return `${findTool('magick')} convert`;
}

function q(p) { return `"${p}"`; }

// ─── Multer ───────────────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename:    (req, file, cb) => cb(null, `${uuidv4()}.pdf`),
});
const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB on Render free tier
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are accepted'));
    }
  },
});

// ─── Format Groups ────────────────────────────────────────────────────────────
const FORMAT_MAP = {
  docx: 'libreoffice', doc: 'libreoffice', rtf: 'libreoffice',
  xlsx: 'libreoffice', xls: 'libreoffice',
  ppt:  'libreoffice', pptx: 'libreoffice',
  jpg: 'imagemagick', jpeg: 'imagemagick', png: 'imagemagick',
  gif: 'imagemagick', bmp: 'imagemagick', tiff: 'imagemagick',
  tga: 'imagemagick', ppm: 'imagemagick',
  svg: 'poppler',
  epub: 'calibre',
  txt: 'custom', html: 'custom', xml: 'custom',
  eml: 'email', msg: 'email',
  emf: 'libreoffice_emf',
};

const LIBREOFFICE_FORMAT_MAP = {
  docx: 'docx', doc: 'doc', rtf: 'rtf',
  xlsx: 'xlsx', xls: 'xls',
  ppt: 'ppt', pptx: 'pptx',
};

// ─── LibreOffice ──────────────────────────────────────────────────────────────
async function convertWithLibreOffice(inputPath, outputDir, format) {
  const loFormat = LIBREOFFICE_FORMAT_MAP[format] || format;
  const lo = findTool('libreoffice');
  const userProfile = path.join('/tmp', `lo-profile-${uuidv4()}`);

  const cmd = IS_WINDOWS
    ? `${lo} --headless -env:UserInstallation=file:///${userProfile.replace(/\\/g, '/')} --infilter="impress_pdf_import" --convert-to ${loFormat} ${q(inputPath)} --outdir ${q(outputDir)}`
    : `libreoffice --headless -env:UserInstallation=file://${userProfile} --infilter="impress_pdf_import" --convert-to ${loFormat} ${q(inputPath)} --outdir ${q(outputDir)}`;

  log.info(`[LibreOffice] ${cmd}`);
  const { stdout, stderr } = await execAsync(cmd, { timeout: 120000 });
  if (stdout) log.info(`[LO stdout] ${stdout.trim()}`);
  if (stderr) log.warn(`[LO stderr] ${stderr.trim()}`);
  try { fs.rmSync(userProfile, { recursive: true, force: true }); } catch (_) {}

  const base = path.basename(inputPath, '.pdf');
  const outFile = path.join(outputDir, `${base}.${loFormat}`);
  if (!fs.existsSync(outFile)) throw new Error(`LibreOffice did not produce: ${outFile}`);
  return outFile;
}

// ─── ImageMagick ─────────────────────────────────────────────────────────────
async function convertWithImageMagick(inputPath, outputDir, format) {
  const base = path.basename(inputPath, '.pdf');
  const outFile = path.join(outputDir, `${base}.${format}`);
  const flattenFormats = ['jpg', 'jpeg', 'bmp', 'tga', 'ppm'];
  const flatten = flattenFormats.includes(format) ? '-flatten' : '';
  const imCmd = getIMCommand();
  const cmd = `${imCmd} -density 150 ${q(inputPath)} ${flatten} ${q(outFile)}`;
  log.info(`[ImageMagick] ${cmd}`);
  const { stderr } = await execAsync(cmd, { timeout: 180000 });
  if (stderr) log.warn(`[IM stderr] ${stderr.trim()}`);
  if (!fs.existsSync(outFile)) {
    const page0 = path.join(outputDir, `${base}-0.${format}`);
    if (fs.existsSync(page0)) return page0;
    throw new Error(`ImageMagick did not produce: ${outFile}`);
  }
  return outFile;
}

// ─── Poppler ──────────────────────────────────────────────────────────────────
async function convertWithPoppler(inputPath, outputDir) {
  const base = path.basename(inputPath, '.pdf');
  const outFile = path.join(outputDir, `${base}.svg`);
  const pdftocairo = findTool('pdftocairo');
  const cmd = `${pdftocairo} -svg ${q(inputPath)} ${q(outFile)}`;
  log.info(`[Poppler] ${cmd}`);
  const { stderr } = await execAsync(cmd, { timeout: 60000 });
  if (stderr) log.warn(`[Poppler stderr] ${stderr.trim()}`);
  if (!fs.existsSync(outFile)) throw new Error(`pdftocairo did not produce: ${outFile}`);
  return outFile;
}

// ─── Calibre ─────────────────────────────────────────────────────────────────
async function convertWithCalibre(inputPath, outputDir) {
  const base = path.basename(inputPath, '.pdf');
  const outFile = path.join(outputDir, `${base}.epub`);
  const ebookConvert = findTool('ebook-convert');
  const cmd = `${ebookConvert} ${q(inputPath)} ${q(outFile)}`;
  log.info(`[Calibre] ${cmd}`);
  const { stderr } = await execAsync(cmd, { timeout: 180000 });
  if (stderr) log.warn(`[Calibre stderr] ${stderr.trim()}`);
  if (!fs.existsSync(outFile)) throw new Error(`ebook-convert did not produce: ${outFile}`);
  return outFile;
}

// ─── Custom Parsing ───────────────────────────────────────────────────────────
async function convertWithPdfParse(inputPath, outputDir, format) {
  const dataBuffer = fs.readFileSync(inputPath);
  const data = await pdfParse(dataBuffer);
  const base = path.basename(inputPath, '.pdf');
  let outFile, content;

  if (format === 'txt') {
    outFile = path.join(outputDir, `${base}.txt`);
    content = data.text;
  } else if (format === 'html') {
    outFile = path.join(outputDir, `${base}.html`);
    const esc = data.text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const paras = esc.split('\n\n').filter(p => p.trim())
      .map(p => `  <p>${p.replace(/\n/g,'<br/>')}</p>`).join('\n');
    content = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <title>${base}</title>
  <style>body{font-family:Georgia,serif;max-width:860px;margin:2rem auto;line-height:1.7;color:#222;padding:0 1rem}p{margin-bottom:1em}</style>
</head>
<body>
  <h1>${base}</h1>
${paras}
</body>
</html>`;
  } else if (format === 'xml') {
    outFile = path.join(outputDir, `${base}.xml`);
    const esc = data.text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const pages = data.text.split('\f').map((page, i) =>
      `  <page number="${i+1}"><text><![CDATA[${page.trim()}]]></text></page>`
    ).join('\n');
    content = `<?xml version="1.0" encoding="UTF-8"?>\n<document>\n  <metadata><filename>${base}</filename><pages>${data.numpages}</pages></metadata>\n  <content>\n${pages}\n  </content>\n</document>`;
  }

  fs.writeFileSync(outFile, content, 'utf8');
  return outFile;
}

// ─── EML ──────────────────────────────────────────────────────────────────────
async function convertToEml(inputPath, outputDir) {
  const dataBuffer = fs.readFileSync(inputPath);
  const data = await pdfParse(dataBuffer);
  const base = path.basename(inputPath, '.pdf');
  const outFile = path.join(outputDir, `${base}.eml`);
  const pdfB64 = fs.readFileSync(inputPath).toString('base64');
  const boundary = `----=_Part_${uuidv4().replace(/-/g,'')}`;
  const body = `MIME-Version: 1.0\r\nFrom: pdf-converter@localhost\r\nTo: recipient@example.com\r\nSubject: Converted PDF: ${base}\r\nDate: ${new Date().toUTCString()}\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\n\r\n${data.text.substring(0,2000)}\r\n\r\n--${boundary}\r\nContent-Type: application/pdf; name="${base}.pdf"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${base}.pdf"\r\n\r\n${pdfB64}\r\n\r\n--${boundary}--\r\n`;
  fs.writeFileSync(outFile, body, 'utf8');
  return outFile;
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────
function scheduleCleanup(...files) {
  setTimeout(() => {
    files.forEach(f => { try { if (f && fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {} });
  }, 5 * 60 * 1000);
}

// ─── Static Frontend ──────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ─── POST /convert ────────────────────────────────────────────────────────────
app.post('/convert', upload.single('pdf'), async (req, res) => {
  const inputPath = req.file?.path;
  let outputPath = null;

  try {
    if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded.' });
    const format = (req.body.format || '').toLowerCase().trim();
    if (!format) return res.status(400).json({ error: 'Missing "format" parameter.' });

    const engine = FORMAT_MAP[format];
    if (!engine) {
      return res.status(400).json({ error: `Unsupported format: "${format}"`, supported: Object.keys(FORMAT_MAP) });
    }

    log.info(`Converting "${req.file.originalname}" → .${format} via ${engine}`);

    switch (engine) {
      case 'libreoffice':     outputPath = await convertWithLibreOffice(inputPath, OUTPUT_DIR, format); break;
      case 'imagemagick':     outputPath = await convertWithImageMagick(inputPath, OUTPUT_DIR, format); break;
      case 'poppler':         outputPath = await convertWithPoppler(inputPath, OUTPUT_DIR); break;
      case 'calibre':         outputPath = await convertWithCalibre(inputPath, OUTPUT_DIR); break;
      case 'custom':          outputPath = await convertWithPdfParse(inputPath, OUTPUT_DIR, format); break;
      case 'email':
        if (format === 'msg') return res.status(501).json({ error: 'MSG not supported. Use EML instead.' });
        outputPath = await convertToEml(inputPath, OUTPUT_DIR);
        break;
      case 'libreoffice_emf':
        log.warn('EMF is experimental');
        outputPath = await convertWithLibreOffice(inputPath, OUTPUT_DIR, 'emf');
        break;
      default:
        return res.status(400).json({ error: `No handler for: ${engine}` });
    }

    log.info(`Success → ${path.basename(outputPath)}`);
    scheduleCleanup(inputPath, outputPath);
    res.download(outputPath, path.basename(outputPath), err => {
      if (err) log.error('Download error:', err.message);
    });

  } catch (err) {
    log.error('Conversion failed:', err.message);
    try { if (inputPath && fs.existsSync(inputPath)) fs.unlinkSync(inputPath); } catch (_) {}
    try { if (outputPath && fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
    res.status(500).json({ error: err.message || 'Conversion failed.' });
  }
});

// ─── GET /formats ─────────────────────────────────────────────────────────────
app.get('/formats', (req, res) => {
  res.json({
    'LibreOffice': ['docx','doc','rtf','xlsx','xls','ppt','pptx'],
    'ImageMagick': ['jpg','jpeg','png','gif','bmp','tiff','tga','ppm'],
    'Poppler':     ['svg'],
    'Calibre':     ['epub'],
    'Custom':      ['txt','html','xml'],
    'Email':       ['eml'],
    'Experimental':['emf'],
  });
});

// ─── GET /health ─────────────────────────────────────────────────────────────
// Render uses this to check if the container is alive
app.get('/health', (req, res) => {
  res.json({ status: 'ok', platform: process.platform, node: process.version, uptime: process.uptime() });
});

// ─── Error middleware ─────────────────────────────────────────────────────────
app.use((err, req, res, _next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large. Max 50MB on this plan.' });
  res.status(500).json({ error: err.message || 'Internal server error.' });
});

app.listen(PORT, '0.0.0.0', () => {
  log.info(`PDF Forge running on http://0.0.0.0:${PORT}`);
  log.info(`Platform: ${process.platform} | Node: ${process.version}`);
});