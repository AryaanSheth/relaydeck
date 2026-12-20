---
name: relaydeck-document-tools
description: Use alongside docx, pptx, xlsx and pdf skills for local document generation, extraction, spreadsheets, presentation decks and artifact verification.
---

# Relaydeck document tools

Use the document-specific upstream skill for format guidance. Check ai --tools before choosing an optional document runtime. Keep the project dependencies unchanged.

- `relaydeck-doc-python` provides python-docx, python-pptx, openpyxl, pandas, PyMuPDF, pypdf, pdfplumber, reportlab, Pillow and lxml.
- `relaydeck-doc-node` resolves the pinned npm packages docx and pptxgenjs for CommonJS scripts. Use it for standalone document-generation scripts.
- For PDF rendering use PyMuPDF (`fitz`) and inspect pages as images. LibreOffice, Pandoc and Poppler are not guaranteed to be installed. Do not claim a DOCX/PPTX visual render or recalculated spreadsheet formulas unless a suitable renderer/calculation engine actually succeeded.
- Keep repository-specific Python and Node dependencies independent. Save deliverables to the user's requested location, validate structure, reopen the produced file and verify representative data. Use real render/visual verification when available.
