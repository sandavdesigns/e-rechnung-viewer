import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DOMParser } from "@xmldom/xmldom";

globalThis.DOMParser = DOMParser;
const { parseInvoice } = await import("../public/parser.js");
const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

test("parses a namespace-qualified UBL invoice without recalculating monetary strings", async () => {
  const invoice = parseInvoice(await fixture("ubl-invoice.xml"));

  assert.equal(invoice.format, "UBL");
  assert.equal(invoice.kind, "invoice");
  assert.equal(invoice.id, "RE-2026-0042");
  assert.equal(invoice.issueDate, "2026-12-01");
  assert.equal(invoice.dueDate, "2026-12-15");
  assert.equal(invoice.currency, "EUR");
  assert.equal(invoice.buyerReference, "Leitweg-123");
  assert.equal(invoice.orderReference, "PO-77");
  assert.deepEqual(invoice.seller, {
    name: "Beispiel GmbH",
    address: ["Markt 1", "Hinterhaus", "Gebäude A", "10115 Berlin", "DE"],
    vatId: "DE123456789",
    taxId: "12/345/67890",
    email: "rechnung@example.test",
  });
  assert.equal(invoice.buyer.name, "Kunde AG");
  assert.deepEqual(invoice.lines[0], {
    id: "1", name: "IT-Beratung", description: "Beratung Dezember", quantity: "2", unit: "HUR",
    price: "50.00", baseQuantity: "1", net: "100.00", taxPercent: "19",
    allowances: ["Positionsrabatt · 10.00"],
  });
  assert.deepEqual(invoice.totals, [
    { label: "Positionssumme", value: "100.00" }, { label: "Nachlässe", value: "5.00" },
    { label: "Zuschläge", value: "0.00" }, { label: "Nettosumme", value: "95.00" },
    { label: "Steuerbetrag", value: "18.05" }, { label: "Bruttosumme", value: "113.05" },
    { label: "Vorausbezahlt", value: "10.00" },
    { label: "Rundung", value: "-0.05" }, { label: "Zahlbetrag", value: "103.00" },
  ]);
  assert.deepEqual(invoice.taxes, [{ category: "S", percent: "19", basis: "95.00", amount: "18.05", reason: "" }]);
  assert.deepEqual(invoice.allowances[0], { charge: false, reason: "Treuerabatt", basis: "100.00", percent: "5", amount: "5.00" });
  assert.deepEqual(invoice.payment, { means: "58", reference: "RF18539007547034", terms: "Zahlbar innerhalb von 14 Tagen.", iban: "DE02120300000000202051", bic: "BYLADEM1001", accountName: "Beispiel GmbH" });
  assert.deepEqual(invoice.attachments, [{ name: "nachweis.pdf", mime: "application/pdf", description: "Leistungsnachweis" }]);
  assert.deepEqual(invoice.notes, [
    "Vielen Dank für Ihren Auftrag.", "Leistungszeitraum: 2026-11-01 bis 2026-11-30",
    "Leistungsdatum: 2026-11-30", "Vorgängerrechnung: RE-ALT-1", "Steuerbetrag (USD): 19.50",
  ]);
  assert.deepEqual(invoice.warnings, ["Mehrere Zahlungswege vorhanden; angezeigt wird der erste."]);
});

test("parses CII/XRechnung fields, dates, totals, payment, taxes and attachment metadata", async () => {
  const invoice = parseInvoice(await fixture("cii-invoice.xml"));

  assert.equal(invoice.format, "CII");
  assert.equal(invoice.kind, "invoice");
  assert.equal(invoice.id, "CII-2026-7");
  assert.equal(invoice.issueDate, "2026-12-02");
  assert.equal(invoice.dueDate, "2027-01-01");
  assert.equal(invoice.currency, "EUR");
  assert.equal(invoice.buyerReference, "BR-88");
  assert.equal(invoice.orderReference, "ORDER-5");
  assert.equal(invoice.seller.name, "CII Lieferant GmbH");
  assert.equal(invoice.seller.vatId, "DE987654321");
  assert.equal(invoice.seller.taxId, "214/9999/0000");
  assert.equal(invoice.seller.email, "cii@example.test");
  assert.deepEqual(invoice.lines[0], {
    id: "10", name: "Wartung", description: "Jahreswartung", quantity: "1", unit: "C62",
    price: "120.00", baseQuantity: "1", net: "120.00", taxPercent: "19.00",
    allowances: ["Rabatt · 5.00"],
  });
  assert.deepEqual(invoice.totals.map(({ label, value }) => [label, value]), [
    ["Positionssumme", "120.00"], ["Zuschläge", "0.00"], ["Nachlässe", "1.00"],
    ["Steuerbasis", "119.00"], ["Steuerbetrag", "22.61"], ["Bruttosumme", "141.61"],
    ["Vorausbezahlt", "20.00"], ["Rundung", "-0.01"], ["Zahlbetrag", "121.60"],
  ]);
  assert.deepEqual(invoice.taxes, [{ category: "S", percent: "19.00", basis: "120.00", amount: "22.80", reason: "" }]);
  assert.deepEqual(invoice.payment, { means: "58", reference: "CII-2026-7", terms: "30 Tage netto", iban: "DE89370400440532013000", bic: "COBADEFFXXX", accountName: "CII Lieferant GmbH" });
  assert.deepEqual(invoice.allowances, [{ charge: false, reason: "Skonto", basis: "10.00", percent: "10", amount: "1.00" }]);
  assert.deepEqual(invoice.attachments, [{ name: "vertrag.pdf", mime: "application/pdf", description: "Vertrag" }]);
  assert.deepEqual(invoice.notes, [
    "CII-Hinweis", "Leistungsdatum: 2026-11-30", "Vorgängerrechnung: CII-ALT-2",
    "Leistungszeitraum: 2026-01-01 bis 2026-12-31", "Steuerbetrag (USD): 23.00",
  ]);
});

test("parses the official KoSIT CII 01.01a standard invoice with RAM transaction children", async () => {
  // Source and Apache-2.0 attribution: tests/fixtures/KOSIT-SOURCE.md
  const invoice = parseInvoice(await fixture("kosit-01.01a-INVOICE_uncefact.xml"));
  assert.equal(invoice.format, "CII");
  assert.equal(invoice.id, "123456XX");
  assert.equal(invoice.issueDate, "2016-04-04");
  assert.equal(invoice.lines.length, 2);
  assert.equal(invoice.lines[0].net, "288.79");
  assert.equal(invoice.lines[1].net, "26.07");
  assert.equal(invoice.seller.name, "[Seller name]");
  assert.equal(invoice.seller.email, "seller@email.de");
  assert.equal(invoice.currency, "EUR");
  assert.deepEqual(invoice.totals.find(({ label }) => label === "Steuerbetrag"), { label: "Steuerbetrag", value: "22.04" });
  assert.deepEqual(invoice.totals.find(({ label }) => label === "Zahlbetrag"), { label: "Zahlbetrag", value: "336.9" });
  assert.equal(invoice.payment.iban, "DE79000000001234567890");
  assert.ok(invoice.notes.includes("Leistungszeitraum Position Zeitschrift [...]: 2016-01-01 bis 2016-12-31"));
});

test("recognizes UBL CreditNote and credited quantity", async () => {
  const credit = parseInvoice(await fixture("ubl-credit-note.xml"));
  assert.equal(credit.kind, "credit-note");
  assert.equal(credit.lines[0].quantity, "1");
  assert.equal(credit.lines[0].unit, "C62");
  assert.equal(credit.lines[0].net, "-25.00");
  assert.deepEqual(credit.totals, [{ label: "Zahlbetrag", value: "-29.75" }]);
});

test("rejects DOCTYPE and entity declarations before XML parsing", async () => {
  const xml = await fixture("malicious.xml");
  assert.throws(() => parseInvoice(xml), /DOCTYPE.*ENTITY|ENTITY.*DOCTYPE/);
});

test("rejects malformed XML", async () => {
  const xml = await fixture("invalid.xml");
  assert.throws(() => parseInvoice(xml), /nicht wohlgeformt/);
});

test("rejects supported-looking roots with an incorrect namespace", () => {
  assert.throws(() => parseInvoice("<Invoice xmlns='urn:wrong'><ID>1</ID></Invoice>"), /Nicht unterstütztes Rechnungsformat/);
  assert.throws(() => parseInvoice("<CrossIndustryInvoice xmlns='urn:wrong'/>"), /Nicht unterstütztes Rechnungsformat/);
});

test("returns the complete stable top-level contract for sparse valid XML", () => {
  const invoice = parseInvoice(`<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
    xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:ID>X</cbc:ID></Invoice>`);
  assert.deepEqual(Object.keys(invoice), [
    "format", "kind", "id", "issueDate", "dueDate", "currency", "buyerReference", "orderReference",
    "seller", "buyer", "lines", "totals", "taxes", "notes", "payment", "allowances", "attachments", "warnings",
  ]);
  assert.equal(invoice.currency, "");
  assert.deepEqual(invoice.lines, []);
  assert.match(invoice.warnings[0], /Keine Rechnungspositionen/);
});
