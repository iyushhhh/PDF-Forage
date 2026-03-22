# PDF Forge — Multi-Format PDF Converter

🌐 **Live Demo**: https://pdf-forage.onrender.com

Convert any PDF to DOCX, PNG, SVG, EPUB, TXT, HTML and more.
Powered by LibreOffice, ImageMagick, Poppler, Calibre.










# PDF Forge — Multi-Format PDF Converter

> Full-stack, 100% free & open-source PDF converter.  
> Runs entirely locally. No paid APIs. No cloud.

## Engine Stack

| Engine       | Formats                                     |
|--------------|---------------------------------------------|
| LibreOffice  | DOCX, DOC, RTF, XLSX, XLS, PPTX, PPT       |
| ImageMagick  | JPG, PNG, GIF, BMP, TIFF, TGA, PPM         |
| Poppler      | SVG                                         |
| Calibre      | EPUB                                        |
| pdf-parse    | TXT, HTML, XML                              |
| Custom       | EML (email file)                            |
| Experimental | EMF (via LibreOffice)                       |

---

## 1. System Dependencies (Ubuntu / Debian)

```bash
# Update package index
sudo apt update

# LibreOffice (headless)
sudo apt install -y libreoffice libreoffice-impress libreoffice-writer libreoffice-calc

# ImageMagick + Ghostscript (required for PDF reading)
sudo apt install -y imagemagick ghostscript

# Allow ImageMagick to read PDFs (security policy fix)
sudo sed -i 's|<policy domain="coder" rights="none" pattern="PDF" />|<policy domain="coder" rights="read|write" pattern="PDF" />|g' /etc/ImageMagick-6/policy.xml

# Poppler utilities (pdftocairo)
sudo apt install -y poppler-utils

# Calibre
sudo apt install -y calibre

# Verify installations
libreoffice --version
convert --version
pdftocairo --help
ebook-convert --version
```

---

## 2. Node.js Setup

```bash
# Requires Node.js >= 18
node --version

# Clone / unzip project, then:
cd pdf-converter
npm install
```

---

## 3. Start the Server

```bash
# Production
npm start

# Development (with auto-reload)
npm run dev

# Server starts at: http://localhost:3000
```

---

## 4. API Reference

### POST /convert

Converts an uploaded PDF to the specified format.

**Request** (multipart/form-data):

| Field    | Type   | Required | Description                    |
|----------|--------|----------|--------------------------------|
| `pdf`    | file   | ✅       | PDF file to convert            |
| `format` | string | ✅       | Target format (e.g. `docx`)    |

**Response**: Binary file download

---

## 5. curl Examples

```bash
# PDF → DOCX
curl -X POST http://localhost:3000/convert \
  -F "pdf=@/path/to/document.pdf" \
  -F "format=docx" \
  -o output.docx

# PDF → PNG
curl -X POST http://localhost:3000/convert \
  -F "pdf=@/path/to/document.pdf" \
  -F "format=png" \
  -o output.png

# PDF → SVG
curl -X POST http://localhost:3000/convert \
  -F "pdf=@/path/to/document.pdf" \
  -F "format=svg" \
  -o output.svg

# PDF → EPUB
curl -X POST http://localhost:3000/convert \
  -F "pdf=@/path/to/document.pdf" \
  -F "format=epub" \
  -o output.epub

# PDF → TXT
curl -X POST http://localhost:3000/convert \
  -F "pdf=@/path/to/document.pdf" \
  -F "format=txt" \
  -o output.txt

# PDF → HTML
curl -X POST http://localhost:3000/convert \
  -F "pdf=@/path/to/document.pdf" \
  -F "format=html" \
  -o output.html

# PDF → EML
curl -X POST http://localhost:3000/convert \
  -F "pdf=@/path/to/document.pdf" \
  -F "format=eml" \
  -o output.eml

# List supported formats
curl http://localhost:3000/formats
```

---

## 6. Postman Setup

1. Method: `POST`
2. URL: `http://localhost:3000/convert`
3. Body → `form-data`:
   - Key: `pdf` → Type: **File** → Value: select your PDF
   - Key: `format` → Type: **Text** → Value: `docx`
4. Click **Send** → **Save Response** → **Save to a file**

---

## 7. Project Structure

```
pdf-converter/
├── server.js          ← Express backend (all conversion logic)
├── package.json
├── public/
│   └── index.html     ← Frontend UI
├── uploads/           ← Temporary input files (auto-created)
├── outputs/           ← Temporary output files (auto-created, cleaned after 5 min)
└── README.md
```

---

## 8. Configuration

| Env Var | Default | Description              |
|---------|---------|--------------------------|
| `PORT`  | `3000`  | HTTP port to listen on   |

---

## 9. Notes & Limitations

- **LibreOffice PDF import**: Quality depends on PDF complexity. Scanned/image PDFs will produce poor DOCX/XLSX output without OCR.
- **ImageMagick multi-page**: For multi-page PDFs, ImageMagick produces multiple files (e.g. `output-0.png`, `output-1.png`). The server currently returns the first page. Zip bundling can be added if needed.
- **EMF**: Marked experimental. LibreOffice support for EMF export from PDF is inconsistent.
- **MSG**: Not supported. EML is the open alternative.
- **Cleanup**: Uploaded and output files are deleted after 5 minutes automatically.
- **File size limit**: 100 MB per upload.
