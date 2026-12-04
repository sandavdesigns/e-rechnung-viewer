import { parseInvoice } from './parser.js';

const $ = (id) => document.getElementById(id);
const MAX_BYTES = 10 * 1024 * 1024;
let documents = [];
let operation = 0;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}
function add(parent, ...children) { parent.append(...children.filter(Boolean)); return parent; }
function date(value) {
  const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(value || '');
  return match ? `${match[3]}.${match[2]}.${match[1]}` : value || '–';
}
// Keep XML decimal precision; do not convert invoice amounts to floating point.
function decimal(value, minDigits = 0) {
  if (value === '' || value === null || value === undefined) return '–';
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match) return String(value);
  const whole = match[2].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = (match[3] || '').padEnd(minDigits, '0');
  return match[1] + whole + (fraction ? ',' + fraction : '');
}
function amount(value, currency) { return `${decimal(value, 2)}${currency ? ` ${currency}` : ''}`; }
function detail(label, value) {
  if (!value) return null;
  return add(el('p'), el('span', label), el('strong', value));
}
function section(title) { return add(el('section', null, 'invoice-section'), el('h3', title)); }
function party(title, data) {
  const block = add(el('section', null, 'party'), el('h3', title), el('strong', data.name || 'Nicht angegeben'));
  for (const address of data.address || []) block.append(el('p', address));
  for (const [label, value] of [['USt-IdNr.', data.vatId], ['Steuernummer', data.taxId], ['E-Mail', data.email]]) {
    if (value) block.append(el('p', `${label}: ${value}`, 'secondary'));
  }
  return block;
}
const unitNames = { C62: 'Stück', H87: 'Stück', HUR: 'Std.', DAY: 'Tage', KGM: 'kg', GRM: 'g', MTR: 'm', MTK: 'm²', MTQ: 'm³', LTR: 'l', MON: 'Monate', KWH: 'kWh' };
const meansNames = { '10': 'Barzahlung', '30': 'Überweisung', '42': 'Zahlung auf Bankkonto', '48': 'Kartenzahlung', '49': 'Lastschrift', '58': 'SEPA-Überweisung', '59': 'SEPA-Lastschrift', '97': 'Verrechnung' };
function renderInvoice(doc) {
  const data = doc.data;
  const invoice = $('invoice');
  invoice.replaceChildren();
  const heading = add(el('div'), el('p', data.format, 'invoice-kicker'), el('h2', data.kind === 'credit-note' ? 'Gutschrift' : 'Rechnung'), el('p', data.id || 'Ohne Rechnungsnummer', 'invoice-id'));
  const meta = add(el('div', null, 'invoice-meta'), el('p', 'Rechnungsdatum'), el('strong', date(data.issueDate)));
  if (data.dueDate) add(meta, el('p', 'Fällig am'), el('strong', date(data.dueDate)));
  invoice.append(add(el('header', null, 'invoice-header'), heading, meta));
  invoice.append(add(el('div', null, 'parties'), party('Rechnungssteller', data.seller), party('Rechnungsempfänger', data.buyer)));
  const refs = add(el('div', null, 'reference-grid'), detail('Käuferreferenz / Leitweg-ID', data.buyerReference), detail('Bestellreferenz', data.orderReference), detail('Währung', data.currency));
  if (refs.childElementCount) invoice.append(refs);
  const table = el('table', null, 'lines-table');
  const header = el('tr');
  ['Pos.', 'Beschreibung', 'Menge', 'Einzelpreis', 'USt.', 'Netto'].forEach((label, index) => {
    const cell = el('th', label, index > 1 ? 'number' : ''); cell.scope = 'col'; header.append(cell);
  });
  table.append(add(el('thead'), header));
  const body = el('tbody');
  for (const [index, line] of data.lines.entries()) {
    const description = add(el('td', null, 'line-description'), el('strong', line.name || 'Ohne Bezeichnung'));
    if (line.description) description.append(el('small', line.description));
    for (const allowance of line.allowances || []) description.append(el('small', allowance));
    const price = el('td', decimal(line.price, 2), 'number');
    if (line.baseQuantity && line.baseQuantity !== '1') price.append(el('small', `je ${decimal(line.baseQuantity)} ${unitNames[line.unit] || line.unit || ''}`));
    add(body, add(el('tr'), el('td', line.id || index + 1), description, el('td', `${decimal(line.quantity)} ${unitNames[line.unit] || line.unit || ''}`, 'number'), price, el('td', line.taxPercent === '' ? '–' : `${decimal(line.taxPercent)} %`, 'number'), el('td', decimal(line.net, 2), 'number')));
  }
  table.append(body);
  invoice.append(table);
  if (!data.lines.length) invoice.append(el('p', 'Keine Rechnungspositionen in der XML-Datei enthalten.'));
  const totals = el('div', null, 'totals');
  for (const total of data.totals) totals.append(add(el('div', null, 'total-row'), el('span', total.label), el('span', amount(total.value, data.currency))));
  invoice.append(add(el('div', null, 'summary-row'), totals));
  if (data.taxes.length) {
    const taxes = section('Umsatzsteuer');
    for (const tax of data.taxes) {
      const rate = tax.percent ? `${decimal(tax.percent)} %` : tax.category || 'Steuer';
      taxes.append(el('p', `${rate} · Bemessungsgrundlage ${amount(tax.basis, data.currency)} · Steuer ${amount(tax.amount, data.currency)}${tax.category ? ` · Kategorie ${tax.category}` : ''}`));
      if (tax.reason) taxes.append(el('p', tax.reason));
    }
    invoice.append(taxes);
  }
  if (data.allowances.length) {
    const adjustments = section('Nachlässe und Zuschläge');
    for (const a of data.allowances) adjustments.append(el('p', `${a.charge ? 'Zuschlag' : 'Nachlass'}: ${a.reason || 'Ohne Begründung'} · ${amount(a.amount, data.currency)}${a.percent ? ` (${decimal(a.percent)} %)` : ''}${a.basis ? ` · Basis ${amount(a.basis, data.currency)}` : ''}`));
    invoice.append(adjustments);
  }
  const payment = data.payment;
  const paymentGrid = add(el('div', null, 'detail-grid'),
    detail('Zahlungsart', meansNames[payment.means] || payment.means),
    detail('Verwendungszweck', payment.reference), detail('IBAN / Konto', payment.iban),
    detail('BIC', payment.bic), detail('Kontoinhaber', payment.accountName));
  if (paymentGrid.childElementCount || payment.terms) {
    const paymentSection = add(section('Zahlung'), paymentGrid);
    if (payment.terms) paymentSection.append(el('p', payment.terms));
    invoice.append(paymentSection);
  }
  if (data.notes.length) {
    const notes = section('Hinweise zur Rechnung');
    for (const note of data.notes) notes.append(el('p', note));
    invoice.append(notes);
  }
  if (data.attachments.length) {
    const attachments = section('Anlagen in der XML-Datei');
    attachments.append(el('p', 'Metadaten der Anlagen; Inhalte werden nicht geöffnet oder gedruckt.'));
    for (const file of data.attachments) attachments.append(el('p', [file.name, file.mime, file.description].filter(Boolean).join(' · ')));
    invoice.append(attachments);
  }
  if (data.warnings.length) invoice.append(el('p', data.warnings.join('\n'), 'print-warning'));
  invoice.append(el('footer', `Lesedarstellung · ${doc.name} · Keine formale Validierung. Maßgeblich ist die XML-Originaldatei.`, 'invoice-footer'));
  $('warnings').textContent = data.warnings.join('\n');
  $('warnings').hidden = !data.warnings.length;
  document.title = `${data.id || 'E-Rechnung'} · Rechnungsansicht`;
}
function updateView() {
  const select = $('document-select'); select.replaceChildren();
  documents.forEach((doc, index) => { const option = el('option', doc.name); option.value = index; select.append(option); });
  $('viewer').hidden = !documents.length;
  if (documents.length) renderInvoice(documents[0]);
  else { $('invoice').replaceChildren(); $('warnings').hidden = true; document.title = 'E-Rechnung · Rechnungswerkzeuge'; }
}
function showError(message) { $('error').textContent = message; $('error').hidden = !message; }
function decodeXml(buffer) {
  const bytes = new Uint8Array(buffer);
  let encoding = 'utf-8';
  if (bytes[0] === 255 && bytes[1] === 254 || bytes[0] === 60 && bytes[1] === 0) encoding = 'utf-16le';
  else if (bytes[0] === 254 && bytes[1] === 255 || bytes[0] === 0 && bytes[1] === 60) encoding = 'utf-16be';
  else {
    const declaration = new TextDecoder('ascii').decode(bytes.slice(0, 250)).match(/^\s*(?:ï»¿)?<\?xml[^?]*encoding\s*=\s*["']([^"']+)["']/i);
    if (declaration) encoding = declaration[1];
  }
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { throw new Error('Die Zeichenkodierung der XML-Datei ist ungültig oder wird nicht unterstützt.'); }
}
async function openFiles(files) {
  const current = ++operation;
  showError('');
  if (files.length > 20) { showError('Bitte höchstens 20 Dateien gleichzeitig öffnen.'); return; }
  if (!files.length) return;
  $('status').textContent = 'Rechnungen werden im Browser geöffnet …';
  const next = [], errors = [];
  for (const file of files) {
    if (current !== operation) return;
    try {
      if (!/\.xml$/i.test(file.name)) throw new Error('Bitte eine XML-Datei auswählen. PDF-Dateien werden nicht unterstützt.');
      if (file.size > MAX_BYTES) throw new Error('Die Datei überschreitet die Grenze von 10 MB.');
      const xml = decodeXml(await file.arrayBuffer());
      next.push({name: file.name, data: parseInvoice(xml)});
    } catch (error) { errors.push(`${file.name}: ${error.message}`); }
  }
  if (current !== operation) return;
  documents = next; updateView();
  $('status').textContent = next.length ? `${next.length} ${next.length === 1 ? 'Rechnung geöffnet' : 'Rechnungen geöffnet'}. Kein Upload, keine Speicherung.` : '';
  showError(errors.join('\n'));
  $('files').value = '';
  if (next.length) $('document-select').focus({preventScroll:true});
}
$('files').addEventListener('change', (event) => openFiles(Array.from(event.target.files)));
$('document-select').addEventListener('change', (event) => renderInvoice(documents[Number(event.target.value)]));
$('clear').addEventListener('click', () => {
  operation++; documents = []; updateView(); $('invoice').replaceChildren(); $('files').value = '';
  $('status').textContent = ''; showError(''); document.title = 'E-Rechnung · Rechnungswerkzeuge'; $('files').focus();
});
$('print').addEventListener('click', () => window.print());
$('demo').addEventListener('click', async () => {
  const current = ++operation;
  showError('');
  try {
    const response = await fetch('example.xml');
    if (!response.ok) throw new Error('Die Beispielrechnung konnte nicht geladen werden.');
    const blob = await response.blob();
    if (current === operation) await openFiles([new File([blob], 'Beispielrechnung.xml', {type:'application/xml'})]);
  } catch (error) { if (current === operation) showError(error.message); }
});
const dropzone = $('dropzone');
for (const type of ['dragenter', 'dragover']) dropzone.addEventListener(type, (event) => { event.preventDefault(); dropzone.classList.add('drag-over'); });
for (const type of ['dragleave', 'drop']) dropzone.addEventListener(type, (event) => { event.preventDefault(); dropzone.classList.remove('drag-over'); });
dropzone.addEventListener('drop', (event) => openFiles(Array.from(event.dataTransfer.files)));
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());
