import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { analyzeOoxmlVisualLayout } from "./visual-layout-projection.js";
import { buildZipFixture, minimalDocxEntries, minimalXlsxEntries } from "./zip-fixture.js";

function word(body: string, styles = ""): Buffer {
  return buildZipFixture([
    ...minimalDocxEntries().map((entry) => entry.name === "word/document.xml" ? {
      ...entry,
      content: `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`
    } : entry),
    { name: "word/styles.xml", content: `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${styles}</w:styles>` }
  ]);
}

test("visual DOCX inherits document/default/character styles without erasing unrelated attributes", async () => {
  const buffer = word(`
    <w:p><w:pPr><w:spacing w:before="60"/><w:ind w:left="240"/></w:pPr><w:r><w:rPr><w:rStyle w:val="Emphasis"/></w:rPr><w:t>Наследуемое оформление</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading"/></w:pPr><w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>Прямой сброс</w:t></w:r></w:p>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="720" w:bottom="1440" w:left="1440"/></w:sectPr>`, `
    <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman"/><w:sz w:val="28"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="auto" w:after="160"/><w:ind w:firstLine="720"/></w:pPr></w:pPrDefault></w:docDefaults>
    <w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:pPr><w:jc w:val="both"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="Heading"><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="240"/></w:pPr></w:style>
    <w:style w:type="character" w:styleId="Emphasis"><w:rPr><w:i/></w:rPr></w:style>`);
  const before = createHash("sha256").update(buffer).digest("hex");
  const report = await analyzeOoxmlVisualLayout({ buffer, fileName: "Стили.docx" });
  const first = report.docx?.paragraphs[0];
  assert.ok(first);
  assert.equal(first.paragraphStyle.alignment, "justify");
  assert.equal(first.paragraphStyle.lineHeightMultiple, 1.5);
  assert.equal(first.paragraphStyle.lineHeightPt, null);
  assert.equal(first.paragraphStyle.spaceBeforePt, 3);
  assert.equal(first.paragraphStyle.spaceAfterPt, 8);
  assert.equal(first.paragraphStyle.marginLeftPt, 12);
  assert.equal(first.paragraphStyle.firstLinePt, 36);
  assert.equal(first.runs[0]?.fontFamily, "Times New Roman");
  assert.equal(first.runs[0]?.fontSizePt, 14);
  assert.equal(first.runs[0]?.bold, true);
  assert.equal(first.runs[0]?.italic, true);
  assert.equal(report.docx?.paragraphs[1]?.runs[0]?.bold, false);
  assert.equal(report.docx?.paragraphs[1]?.paragraphStyle.spaceAfterPt, 12);
  assert.equal(report.docx?.page.widthPt, 595.3);
  assert.equal(report.docx?.page.heightPt, 841.9);
  assert.equal(report.sourceSha256, before);
  assert.equal(createHash("sha256").update(buffer).digest("hex"), before);
});

test("visual DOCX distinguishes automatic, exact and minimum line spacing", async () => {
  const report = await analyzeOoxmlVisualLayout({ fileName: "Интервал.docx", buffer: word([
    '<w:spacing w:line="276"/>',
    '<w:spacing w:line="360" w:lineRule="exact"/>',
    '<w:spacing w:line="400" w:lineRule="atLeast"/>'
  ].map((spacing) => `<w:p><w:pPr>${spacing}</w:pPr><w:r><w:t>Строка</w:t></w:r></w:p>`).join("")) });
  assert.deepEqual(report.docx?.paragraphs.map(({ paragraphStyle: s }) => [s.lineHeightMultiple, s.lineHeightPt, s.lineHeightRule]), [
    [1.15, null, "auto"], [null, 18, "exact"], [null, 20, "atLeast"]
  ]);
});

test("visual DOCX resolves local theme fonts and keeps font inheritance when only a hint changes", async () => {
  const entries = minimalDocxEntries().map((entry) => entry.name === "word/document.xml" ? { ...entry, content: '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:rFonts w:hint="default"/></w:rPr><w:t>Тема документа</w:t></w:r></w:p></w:body></w:document>' } : entry);
  entries.push({ name: "word/styles.xml", content: '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:asciiTheme="minorHAnsi"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>' });
  entries.push({ name: "word/theme/theme1.xml", content: '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:fontScheme name="Тема"><a:minorFont><a:latin typeface="Cambria"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>' });
  const report = await analyzeOoxmlVisualLayout({ buffer: buildZipFixture(entries), fileName: "Тема.docx" });
  assert.equal(report.docx?.paragraphs[0]?.runs[0]?.fontFamily, "Cambria");
});

test("visual DOCX inherits line spacing value and rule independently", async () => {
  const buffer = word(`
    <w:p><w:pPr><w:spacing w:line="480"/></w:pPr><w:r><w:t>Новая высота</w:t></w:r></w:p>
    <w:p><w:pPr><w:spacing w:lineRule="auto"/></w:pPr><w:r><w:t>Новое правило</w:t></w:r></w:p>`, `
    <w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="exact"/></w:pPr></w:pPrDefault></w:docDefaults>`);
  const report = await analyzeOoxmlVisualLayout({ buffer, fileName: "Наследование интервала.docx" });
  assert.deepEqual(report.docx?.paragraphs.map(({ paragraphStyle: s }) => [s.lineHeightPt, s.lineHeightMultiple, s.lineHeightRule]), [
    [24, null, "exact"], [null, 1.5, "auto"]
  ]);
  assert.ok(report.docx?.paragraphs.every((paragraph) => !("lineValue" in paragraph.paragraphStyle)));
});

test("visual DOCX table borders inherit only where cell borders are not explicitly disabled", async () => {
  const report = await analyzeOoxmlVisualLayout({ fileName: "Границы.docx", buffer: word('<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="8"/><w:insideV w:val="dashed" w:sz="4"/></w:tblBorders></w:tblPr><w:tr><w:tc><w:tcPr><w:tcBorders><w:top w:val="nil"/></w:tcBorders></w:tcPr><w:p><w:r><w:t>Первая</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Вторая</w:t></w:r></w:p></w:tc></w:tr></w:tbl>') });
  const cells = report.docx?.tables[0]?.cells;
  assert.equal(cells?.[0]?.style.borders.top.style, "nil");
  assert.equal(cells?.[0]?.style.borders.right.style, "dashed");
  assert.equal(cells?.[1]?.style.borders.top.widthPt, 1);
  assert.equal(cells?.[1]?.style.borders.left.style, "dashed");
});

test("visual DOCX keeps percentage table widths and inherited cell padding in their own units", async () => {
  const buffer = word(`<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:jc w:val="center"/><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="1800"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="2500" w:type="pct"/><w:tcMar><w:left w:w="200" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:r><w:t>Ячейка</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`);
  const report = await analyzeOoxmlVisualLayout({ buffer, fileName: "Таблица.docx" });
  const table = report.docx?.tables[0];
  assert.ok(table);
  assert.equal(table.widthPt, null);
  assert.equal(table.widthPercent, 100);
  assert.equal(table.alignment, "center");
  assert.equal(table.cells[0]?.style.widthPt, null);
  assert.equal(table.cells[0]?.style.widthPercent, 50);
  assert.deepEqual(table.cells[0]?.style.paddingPt, { top: 3, right: 4, bottom: null, left: 10 });
});

function workbook(sheet: string): Buffer {
  return buildZipFixture([
    ...minimalXlsxEntries().map((entry) => entry.name === "xl/workbook.xml" ? { ...entry, content: '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Лист" sheetId="1" r:id="rId1"/></sheets></workbook>' } : entry),
    { name: "xl/_rels/workbook.xml.rels", content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: "xl/worksheets/sheet1.xml", content: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sheet}</worksheet>` }
  ]);
}

test("visual XLSX preserves blank coordinate gaps, source dimensions and hidden rows", async () => {
  const buffer = workbook('<cols><col min="2" max="2" width="4"/></cols><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Заголовок</t></is></c></row><row r="2" ht="30" hidden="1"/><row r="3"><c r="C3" t="inlineStr"><is><t>Значение</t></is></c></row></sheetData>');
  const report = await analyzeOoxmlVisualLayout({ buffer, fileName: "Пробелы.xlsx" });
  const sheet = report.xlsx?.sheets[0];
  assert.deepEqual(sheet?.rows.map((row) => row.row), [1, 2, 3]);
  assert.deepEqual(sheet?.columns.map((column) => column.column), [1, 2, 3]);
  assert.equal(sheet?.rows[1]?.heightPt, 30);
  assert.equal(sheet?.rows[1]?.hidden, true);
  assert.equal(sheet?.columns[1]?.widthChars, 4);
  assert.deepEqual(sheet?.cells.map((cell) => cell.address), ["A1", "C3"]);
});

test("visual XLSX bounds distant cells and combined merge expansion without silently claiming full geometry", async () => {
  const buffer = workbook('<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="1048576"><c r="XFD1048576"><v>2</v></c></row></sheetData><mergeCells><mergeCell ref="A1:CB200"/><mergeCell ref="XFC1048575:XFD1048576"/></mergeCells>');
  const report = await analyzeOoxmlVisualLayout({ buffer, fileName: "Разреженный.xlsx" });
  const sheet = report.xlsx?.sheets[0];
  assert.ok(sheet);
  assert.ok(sheet.rows.length <= 200);
  assert.ok(sheet.columns.length <= 80);
  assert.deepEqual(sheet.cells.map((cell) => cell.address), ["A1", "XFD1048576"]);
  assert.ok(report.warnings.some((warning) => warning.includes("пустые промежутки сокращены")));
  assert.ok(!sheet.merges.includes("A1:CB200"));
});

test("visual XLSX inherits sheet defaults in both omitted and explicit blank coordinates", async () => {
  const buffer = workbook('<sheetFormatPr defaultColWidth="12" defaultRowHeight="18"/><cols><col min="2" max="2" width="1"/><col min="3" max="3"/></cols><sheetData><row r="1" ht="5"/><row r="3"><c r="C3"><v>1</v></c></row></sheetData>');
  const report = await analyzeOoxmlVisualLayout({ buffer, fileName: "Размеры.xlsx" });
  assert.deepEqual(report.xlsx?.sheets[0]?.columns.map((column) => column.widthChars), [12, 1, 12]);
  assert.deepEqual(report.xlsx?.sheets[0]?.rows.map((row) => row.heightPt), [5, 18, 18]);
});

test("visual XLSX caps overlapping column expansion before allocating an unbounded projection", async () => {
  const buffer = workbook(`<cols>${'<col min="1" max="16384" width="8"/>'.repeat(5)}</cols><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>`);
  await assert.rejects(analyzeOoxmlVisualLayout({ buffer, fileName: "Диапазоны.xlsx" }), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /слишком много перекрывающихся диапазонов/u);
    return true;
  });
});
