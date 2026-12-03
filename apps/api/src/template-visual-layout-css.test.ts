import assert from "node:assert/strict";
import test from "node:test";

import { analyzeOoxmlVisualLayout } from "@docomator/document-intake";
import { buildZipFixture, minimalDocxEntries, minimalXlsxEntries } from "@docomator/document-intake/testing";
import { buildTemplateVisualLayoutCss } from "./template-visual-layout-css.js";

async function report() {
  const buffer = buildZipFixture(minimalDocxEntries().map((entry) => entry.name === "word/document.xml" ? {
    ...entry,
    content: `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:t>Интервал</w:t></w:r></w:p>
      <w:tbl><w:tblPr><w:tblW w:type="pct" w:w="5000"/><w:jc w:val="center"/><w:tblCellMar><w:left w:type="dxa" w:w="120"/></w:tblCellMar></w:tblPr><w:tr><w:tc><w:tcPr><w:tcW w:type="pct" w:w="5000"/></w:tcPr><w:p><w:r><w:t>Таблица</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="720" w:bottom="1440" w:left="720"/></w:sectPr>
    </w:body></w:document>`
  } : entry));
  return analyzeOoxmlVisualLayout({ buffer, fileName: "Геометрия.docx" });
}

test("Office source CSS wins over generic controls and retains page, line and table geometry", async () => {
  const css = buildTemplateVisualLayoutCss(await report());
  assert.match(css, /#documentStructureResult \.template-visual-editor \[data-visual-style="docx-page"\]/u);
  assert.match(css, /--template-page-width:595\.3pt/u);
  assert.match(css, /--template-page-height:841\.9pt/u);
  assert.match(css, /\[data-visual-style="docx-p-0"\]\{line-height:1\.5\}/u);
  assert.match(css, /font-size:14pt/u);
  assert.match(css, /\[data-visual-style="docx-t-0"\]\{width:100%;margin-left:auto;margin-right:auto\}/u);
  assert.match(css, /\[data-visual-style="docx-t-0-r-0-c-0"\]\{width:100%;padding-left:6pt\}/u);
});

test("Office CSS rejects unsafe font/color and out-of-range document dimensions", async () => {
  const visual = await report();
  assert.ok(visual.docx);
  visual.docx.page.widthPt = Infinity;
  visual.docx.page.margins.leftPt = 50_000;
  const run = visual.docx.paragraphs[0]?.runs[0];
  assert.ok(run);
  run.fontFamily = 'bad";}body{background:url(https://example.invalid)}';
  run.color = "red;display:none";
  run.fontSizePt = 100_000;
  const css = buildTemplateVisualLayoutCss(visual);
  assert.doesNotMatch(css, /url\s*\(|@import|https:|display:none|Infinity|100000|50000/u);
  assert.doesNotMatch(css, /--template-page-width:|--template-page-left:|font-family:/u);
});

test("XLSX source widths and short rows are not clamped to UI control sizes", async () => {
  const buffer = buildZipFixture([
    ...minimalXlsxEntries().map((entry) => entry.name === "xl/workbook.xml" ? { ...entry, content: '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Лист" sheetId="1" r:id="rId1"/></sheets></workbook>' } : entry),
    { name: "xl/_rels/workbook.xml.rels", content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: "xl/worksheets/sheet1.xml", content: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="1"/><col min="2" max="2" width="80"/><col min="3" max="3" width="8.7109375"/></cols><sheetData><row r="1" ht="5"><c r="C1"><v>1</v></c></row></sheetData></worksheet>' }
  ]);
  const css = buildTemplateVisualLayoutCss(await analyzeOoxmlVisualLayout({ buffer, fileName: "Ширина.xlsx" }));
  assert.match(css, /\[data-visual-style="xlsx-s-0-col-1"\]\{width:7px\}/u);
  assert.match(css, /\[data-visual-style="xlsx-s-0-col-2"\]\{width:560px\}/u);
  assert.match(css, /\[data-visual-style="xlsx-s-0-col-3"\]\{width:61px\}/u);
  assert.match(css, /\[data-visual-style="xlsx-s-0-row-1"\]\{height:5pt\}/u);
});
