// Loaded only on XLSX export. Use the existing Three.js fflate distribution for ZIP.
import { strToU8, zipSync } from 'three/addons/libs/fflate.module.js';
import { exportRows, groupLines, safeProductUrl, shoppingLabels, summarizeLines } from './shopping.js';

const SS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPES = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const xml = value => String(value ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const relationships = rows =>
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  rows.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${xml(target)}"${type === 'hyperlink' ? ' TargetMode="External"' : ''}/>`).join('') +
  '</Relationships>';

const styles = `<styleSheet xmlns="${SS}">
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font>
    <font><u/><color rgb="FF215B4C"/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF215B4C"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf xfId="0"><alignment wrapText="1" vertical="center"/></xf>
    <xf xfId="0" fontId="1" fillId="2" applyFill="1" applyFont="1"><alignment wrapText="1" vertical="center"/></xf>
    <xf xfId="0" numFmtId="4" applyNumberFormat="1"><alignment vertical="center"/></xf>
    <xf xfId="0" fontId="2" applyFont="1"><alignment vertical="center"/></xf>
    <xf xfId="0" fontId="1" fillId="2" numFmtId="4" applyNumberFormat="1" applyFont="1" applyFill="1"/>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function worksheet(rows, widths, priceCols, links = null) {
  const columns = widths.map((w, index) => `<col min="${index + 1}" max="${index + 1}" width="${w}" customWidth="1"/>`);
  const cells = rows.map((row, i) => {
    const band = i === 0 || i === rows.length - 1;
    const values = row.map((value, j) => {
      const ref = String.fromCharCode(65 + j) + (i + 1);
      const currency = priceCols.includes(j) && typeof value === 'number';
      const style = band ? (currency ? 4 : 1) : currency ? 2 : links && j === 10 ? 3 : 0;
      // Keep references and all untrusted text as literal strings, even if they look like formulas.
      return typeof value === 'number'
        ? `<c r="${ref}" s="${style}"><v>${value}</v></c>`
        : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    });
    return `<row r="${i + 1}" ht="${band ? 34 : links ? 50 : 26}" customHeight="1">${values.join('')}</row>`;
  });
  const targets = links?.map(({ ref }, i) => `<hyperlink ref="${ref}" r:id="rId${i + 1}"/>`);
  const filter = links && rows.length > 2 ? `<autoFilter ref="A1:M${rows.length - 1}"/>` : '';
  return `<worksheet xmlns="${SS}" xmlns:r="${REL}">
    <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols>${columns.join('')}</cols><sheetData>${cells.join('')}</sheetData>${filter}
    ${targets?.length ? '<hyperlinks>' + targets.join('') + '</hyperlinks>' : ''}
    <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>
  </worksheet>`;
}

export function exportBudgetXlsx(budget, locale = 'en') {
  const { lines } = budget;
  const labels = shoppingLabels(locale);
  const links = lines.map((row, i) => ({ ref: 'K' + (i + 2), url: safeProductUrl(row.url) })).filter(link => link.url);
  const totals = summarizeLines(lines);
  const summary = [
    [labels.summary, locale === 'fr' ? 'Groupe' : 'Group', labels.headers[9], labels.sources.unknown],
    ...['room', 'brand'].flatMap((key, index) => groupLines(lines, key).map(group =>
      [labels.headers[index * 2], group.key || labels.missing, group.totalEur, group.unpriced])),
    [labels.total, '', totals.totalEur, totals.unpriced]
  ];
  const paths = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${TYPES}sheet.main+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${TYPES}styles+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPES}worksheet+xml"/>
      <Override PartName="/xl/worksheets/sheet2.xml" ContentType="${TYPES}worksheet+xml"/>
    </Types>`,
    '_rels/.rels': relationships([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${SS}" xmlns:r="${REL}"><sheets>
      <sheet name="${labels.sheet}" sheetId="1" r:id="rId1"/>
      <sheet name="${labels.summary}" sheetId="2" r:id="rId2"/>
    </sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relationships([
      ['worksheet', 'worksheets/sheet1.xml'], ['worksheet', 'worksheets/sheet2.xml'], ['styles', 'styles.xml']
    ]),
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': worksheet(exportRows(lines, locale), [19, 26, 19, 26, 20, 23, 24, 10, 15, 15, 30, 16, 50], [8, 9], links),
    'xl/worksheets/sheet2.xml': worksheet(summary, [23, 45, 20, 22], [2])
  };
  if (links.length) {
    paths['xl/worksheets/_rels/sheet1.xml.rels'] = relationships(links.map(link => ['hyperlink', link.url]));
  }
  return zipSync(Object.fromEntries(Object.entries(paths).map(([name, data]) => [name, strToU8(data)])));
}
