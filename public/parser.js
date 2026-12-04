const UBL_INVOICE_NS = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
const UBL_CREDIT_NS = "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2";
const CBC_NS = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
const CAC_NS = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
const CII_NS = "urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100";
const RSM_NS = CII_NS;
const RAM_NS = "urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100";
const UDT_NS = "urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100";

const emptyParty = () => ({ name: "", address: [], vatId: "", taxId: "", email: "" });
const emptyPayment = () => ({ means: "", reference: "", terms: "", iban: "", bic: "", accountName: "" });

function direct(parent, namespace, localName) {
  if (!parent) return null;
  for (const node of Array.from(parent.childNodes || [])) {
    if (node.nodeType === 1 && node.namespaceURI === namespace && node.localName === localName) return node;
  }
  return null;
}

function directs(parent, namespace, localName) {
  if (!parent) return [];
  return Array.from(parent.childNodes || []).filter(
    (node) => node.nodeType === 1 && node.namespaceURI === namespace && node.localName === localName,
  );
}

function descendants(parent, namespace, localName) {
  if (!parent) return [];
  return Array.from(parent.getElementsByTagNameNS(namespace, localName));
}

function text(node) {
  return node?.textContent?.trim() || "";
}

function value(parent, namespace, localName) {
  return text(direct(parent, namespace, localName));
}

function path(parent, steps) {
  return steps.reduce((node, [namespace, localName]) => direct(node, namespace, localName), parent);
}

function pathValue(parent, steps) {
  return text(path(parent, steps));
}

function firstValue(parent, paths) {
  for (const steps of paths) {
    const result = pathValue(parent, steps);
    if (result) return result;
  }
  return "";
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function isoDate(raw) {
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}`;
  return raw;
}

function makeAllowance(charge, reason, basis, percent, amount) {
  return { charge: charge === "true" || charge === "1", reason, basis, percent, amount };
}

function allowanceLabel(item) {
  const parts = [];
  if (item.reason) parts.push(item.reason);
  if (item.percent) parts.push(`${item.percent}%`);
  if (item.amount) parts.push(item.amount);
  return parts.join(" · ");
}

function parseXml(xmlString) {
  if (typeof xmlString !== "string" || !xmlString.trim()) throw new Error("Die XML-Datei ist leer.");
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xmlString)) {
    throw new Error("DOCTYPE- und ENTITY-Deklarationen sind aus Sicherheitsgründen nicht erlaubt.");
  }
  if (typeof globalThis.DOMParser !== "function") throw new Error("DOMParser ist in dieser Umgebung nicht verfügbar.");

  const parserMessages = [];
  let parser;
  try {
    parser = new globalThis.DOMParser({
      errorHandler: {
        warning: (message) => parserMessages.push(String(message)),
        error: (message) => parserMessages.push(String(message)),
        fatalError: (message) => parserMessages.push(String(message)),
      },
    });
  } catch {
    parser = new globalThis.DOMParser();
  }
  const document = parser.parseFromString(xmlString, "application/xml");
  const parserErrors = document ? descendants(document, "http://www.mozilla.org/newlayout/xml/parsererror.xml", "parsererror") : [];
  if (!document?.documentElement || parserMessages.length || parserErrors.length || document.documentElement.localName === "parsererror") {
    throw new Error("Die XML-Datei ist nicht wohlgeformt.");
  }
  return document.documentElement;
}

function ublParty(container) {
  const party = direct(container, CAC_NS, "Party");
  if (!party) return emptyParty();
  const address = direct(party, CAC_NS, "PostalAddress");
  const taxSchemes = directs(party, CAC_NS, "PartyTaxScheme");
  const taxId = (vat) => {
    const match = taxSchemes.find((scheme) => {
      const schemeId = pathValue(scheme, [[CAC_NS, "TaxScheme"], [CBC_NS, "ID"]]).toUpperCase();
      return vat ? schemeId === "VAT" : schemeId !== "VAT";
    });
    return value(match, CBC_NS, "CompanyID");
  };
  return {
    name: firstValue(party, [
      [[CAC_NS, "PartyLegalEntity"], [CBC_NS, "RegistrationName"]],
      [[CAC_NS, "PartyName"], [CBC_NS, "Name"]],
    ]),
    address: unique([
      value(address, CBC_NS, "StreetName"),
      value(address, CBC_NS, "AdditionalStreetName"),
      ...directs(address, CAC_NS, "AddressLine").map((line) => value(line, CBC_NS, "Line")),
      [value(address, CBC_NS, "PostalZone"), value(address, CBC_NS, "CityName")].filter(Boolean).join(" "),
      value(address, CBC_NS, "CountrySubentity"),
      pathValue(address, [[CAC_NS, "Country"], [CBC_NS, "IdentificationCode"]]),
    ]),
    vatId: taxId(true),
    taxId: taxId(false),
    email: pathValue(party, [[CAC_NS, "Contact"], [CBC_NS, "ElectronicMail"]]),
  };
}

function ublAllowance(node) {
  return makeAllowance(
    value(node, CBC_NS, "ChargeIndicator").toLowerCase(),
    firstValue(node, [[[CBC_NS, "AllowanceChargeReason"]], [[CBC_NS, "AllowanceChargeReasonCode"]]]),
    value(node, CBC_NS, "BaseAmount"),
    value(node, CBC_NS, "MultiplierFactorNumeric"),
    value(node, CBC_NS, "Amount"),
  );
}

function ublTax(subtotal) {
  const category = direct(subtotal, CAC_NS, "TaxCategory");
  return {
    category: value(category, CBC_NS, "ID"),
    percent: value(category, CBC_NS, "Percent"),
    basis: value(subtotal, CBC_NS, "TaxableAmount"),
    amount: value(subtotal, CBC_NS, "TaxAmount"),
    reason: firstValue(category, [[[CBC_NS, "TaxExemptionReason"]], [[CBC_NS, "TaxExemptionReasonCode"]]]),
  };
}

function ublLine(node) {
  const item = direct(node, CAC_NS, "Item");
  const price = direct(node, CAC_NS, "Price");
  const quantityNode = direct(node, CBC_NS, node.localName === "CreditNoteLine" ? "CreditedQuantity" : "InvoicedQuantity");
  const category = firstValue(item, [
    [[CAC_NS, "ClassifiedTaxCategory"], [CBC_NS, "Percent"]],
  ]);
  const lineTax = firstValue(node, [
    [[CAC_NS, "TaxTotal"], [CAC_NS, "TaxSubtotal"], [CAC_NS, "TaxCategory"], [CBC_NS, "Percent"]],
  ]);
  const allowanceItems = directs(node, CAC_NS, "AllowanceCharge").map(ublAllowance);
  return {
    id: value(node, CBC_NS, "ID"),
    name: value(item, CBC_NS, "Name"),
    description: directs(item, CBC_NS, "Description").map(text).filter(Boolean).join("\n"),
    quantity: text(quantityNode),
    unit: quantityNode?.getAttribute("unitCode") || "",
    price: value(price, CBC_NS, "PriceAmount"),
    baseQuantity: value(price, CBC_NS, "BaseQuantity"),
    net: value(node, CBC_NS, "LineExtensionAmount"),
    taxPercent: category || lineTax,
    allowances: allowanceItems.map(allowanceLabel).filter(Boolean),
  };
}

function ublPayment(root) {
  const means = direct(root, CAC_NS, "PaymentMeans");
  const account = direct(means, CAC_NS, "PayeeFinancialAccount");
  const meansCode = direct(means, CBC_NS, "PaymentMeansCode");
  const terms = direct(root, CAC_NS, "PaymentTerms");
  return {
    means: text(meansCode) || meansCode?.getAttribute("name") || "",
    reference: firstValue(means, [[[CBC_NS, "PaymentID"]], [[CBC_NS, "InstructionID"]]]),
    terms: firstValue(terms, [[[CBC_NS, "Note"]], [[CBC_NS, "PaymentTermsDetailsURI"]]]),
    iban: value(account, CBC_NS, "ID"),
    bic: firstValue(account, [
      [[CAC_NS, "FinancialInstitutionBranch"], [CBC_NS, "ID"]],
      [[CAC_NS, "FinancialInstitutionBranch"], [CAC_NS, "FinancialInstitution"], [CBC_NS, "ID"]],
    ]),
    accountName: value(account, CBC_NS, "Name"),
  };
}

function parseUbl(root, kind) {
  const monetary = direct(root, CAC_NS, "LegalMonetaryTotal");
  const lineName = kind === "credit-note" ? "CreditNoteLine" : "InvoiceLine";
  const attachments = directs(root, CAC_NS, "AdditionalDocumentReference").flatMap((reference) => {
    const attachment = direct(reference, CAC_NS, "Attachment");
    const binary = direct(attachment, CBC_NS, "EmbeddedDocumentBinaryObject");
    if (!attachment) return [];
    return [{
      name: binary?.getAttribute("filename") || value(reference, CBC_NS, "ID"),
      mime: binary?.getAttribute("mimeCode") || "",
      description: firstValue(reference, [[[CBC_NS, "DocumentDescription"]], [[CBC_NS, "DocumentType"]]]),
    }];
  });
  const supplementalNotes = [];
  for (const period of directs(root, CAC_NS, "InvoicePeriod")) {
    const start = value(period, CBC_NS, "StartDate");
    const end = value(period, CBC_NS, "EndDate");
    if (start || end) supplementalNotes.push(`Leistungszeitraum: ${start || "?"} bis ${end || "?"}`);
  }
  const deliveryDate = pathValue(root, [[CAC_NS, "Delivery"], [CBC_NS, "ActualDeliveryDate"]]);
  if (deliveryDate) supplementalNotes.push(`Leistungsdatum: ${deliveryDate}`);
  for (const billing of directs(root, CAC_NS, "BillingReference")) {
    const previous = pathValue(billing, [[CAC_NS, "InvoiceDocumentReference"], [CBC_NS, "ID"]]);
    if (previous) supplementalNotes.push(`Vorgängerrechnung: ${previous}`);
  }
  const taxTotals = directs(root, CAC_NS, "TaxTotal");
  const documentCurrency = value(root, CBC_NS, "DocumentCurrencyCode");
  const invoiceTaxTotals = [];
  for (const taxTotal of taxTotals) {
    const amountNode = direct(taxTotal, CBC_NS, "TaxAmount");
    const amount = text(amountNode);
    const currency = amountNode?.getAttribute("currencyID") || "";
    if (!amount) continue;
    if (!currency || currency === documentCurrency) invoiceTaxTotals.push({ label: "Steuerbetrag", value: amount });
    else supplementalNotes.push(`Steuerbetrag (${currency}): ${amount}`);
  }
  const monetaryTotal = (label, field) => {
    const amount = value(monetary, CBC_NS, field);
    return amount ? [{ label, value: amount }] : [];
  };
  const model = {
    format: "UBL",
    kind,
    id: value(root, CBC_NS, "ID"),
    issueDate: value(root, CBC_NS, "IssueDate"),
    dueDate: firstValue(root, [[[CBC_NS, "DueDate"]], [[CAC_NS, "PaymentMeans"], [CBC_NS, "PaymentDueDate"]]]),
    currency: documentCurrency,
    buyerReference: value(root, CBC_NS, "BuyerReference"),
    orderReference: pathValue(root, [[CAC_NS, "OrderReference"], [CBC_NS, "ID"]]),
    seller: ublParty(direct(root, CAC_NS, "AccountingSupplierParty")),
    buyer: ublParty(direct(root, CAC_NS, "AccountingCustomerParty")),
    lines: directs(root, CAC_NS, lineName).map(ublLine),
    totals: [
      ...monetaryTotal("Positionssumme", "LineExtensionAmount"),
      ...monetaryTotal("Nachlässe", "AllowanceTotalAmount"),
      ...monetaryTotal("Zuschläge", "ChargeTotalAmount"),
      ...monetaryTotal("Nettosumme", "TaxExclusiveAmount"),
      ...invoiceTaxTotals,
      ...monetaryTotal("Bruttosumme", "TaxInclusiveAmount"),
      ...monetaryTotal("Vorausbezahlt", "PrepaidAmount"),
      ...monetaryTotal("Rundung", "PayableRoundingAmount"),
      ...monetaryTotal("Zahlbetrag", "PayableAmount"),
    ],
    taxes: taxTotals.flatMap((taxTotal) => directs(taxTotal, CAC_NS, "TaxSubtotal").map(ublTax)),
    notes: [...directs(root, CBC_NS, "Note").map(text).filter(Boolean), ...supplementalNotes],
    payment: ublPayment(root),
    allowances: directs(root, CAC_NS, "AllowanceCharge").map(ublAllowance),
    attachments,
    warnings: [],
  };
  if (!model.id) model.warnings.push("Keine Rechnungsnummer gefunden.");
  if (!model.lines.length) model.warnings.push("Keine Rechnungspositionen gefunden.");
  if (directs(root, CAC_NS, "PaymentMeans").length > 1) model.warnings.push("Mehrere Zahlungswege vorhanden; angezeigt wird der erste.");
  return model;
}

function ciiDate(parent, field) {
  const date = direct(parent, RAM_NS, field);
  return isoDate(firstValue(date, [[[UDT_NS, "DateTimeString"]], [[RAM_NS, "DateTimeString"]]]));
}

function ciiParty(node) {
  if (!node) return emptyParty();
  const address = direct(node, RAM_NS, "PostalTradeAddress");
  const registrations = directs(node, RAM_NS, "SpecifiedTaxRegistration");
  const registration = (scheme) => {
    const match = registrations.map((entry) => direct(entry, RAM_NS, "ID")).find((id) => id?.getAttribute("schemeID")?.toUpperCase() === scheme);
    return text(match);
  };
  return {
    name: firstValue(node, [[[RAM_NS, "Name"]], [[RAM_NS, "SpecifiedLegalOrganization"], [RAM_NS, "TradingBusinessName"]]]),
    address: unique([
      value(address, RAM_NS, "LineOne"), value(address, RAM_NS, "LineTwo"), value(address, RAM_NS, "LineThree"),
      [value(address, RAM_NS, "PostcodeCode"), value(address, RAM_NS, "CityName")].filter(Boolean).join(" "),
      value(address, RAM_NS, "CountrySubDivisionName"), value(address, RAM_NS, "CountryID"),
    ]),
    vatId: registration("VA"),
    taxId: registration("FC"),
    email: firstValue(node, [
      [[RAM_NS, "DefinedTradeContact"], [RAM_NS, "EmailURIUniversalCommunication"], [RAM_NS, "URIID"]],
      [[RAM_NS, "URIUniversalCommunication"], [RAM_NS, "URIID"]],
    ]),
  };
}

function ciiAllowance(node) {
  return makeAllowance(
    value(node, RAM_NS, "ChargeIndicator").toLowerCase(),
    firstValue(node, [[[RAM_NS, "Reason"]], [[RAM_NS, "ReasonCode"]]]),
    value(node, RAM_NS, "BasisAmount"),
    value(node, RAM_NS, "CalculationPercent"),
    value(node, RAM_NS, "ActualAmount"),
  );
}

function ciiLine(node) {
  const product = direct(node, RAM_NS, "SpecifiedTradeProduct");
  const agreement = direct(node, RAM_NS, "SpecifiedLineTradeAgreement");
  const delivery = direct(node, RAM_NS, "SpecifiedLineTradeDelivery");
  const settlement = direct(node, RAM_NS, "SpecifiedLineTradeSettlement");
  const price = direct(agreement, RAM_NS, "NetPriceProductTradePrice");
  const quantity = direct(delivery, RAM_NS, "BilledQuantity");
  const taxes = directs(settlement, RAM_NS, "ApplicableTradeTax");
  const allowances = [
    ...descendants(direct(agreement, RAM_NS, "GrossPriceProductTradePrice"), RAM_NS, "AppliedTradeAllowanceCharge"),
    ...directs(settlement, RAM_NS, "SpecifiedTradeAllowanceCharge"),
  ].map(ciiAllowance);
  return {
    id: pathValue(node, [[RAM_NS, "AssociatedDocumentLineDocument"], [RAM_NS, "LineID"]]),
    name: value(product, RAM_NS, "Name"),
    description: value(product, RAM_NS, "Description"),
    quantity: text(quantity),
    unit: quantity?.getAttribute("unitCode") || "",
    price: value(price, RAM_NS, "ChargeAmount"),
    baseQuantity: value(price, RAM_NS, "BasisQuantity"),
    net: pathValue(settlement, [[RAM_NS, "SpecifiedTradeSettlementLineMonetarySummation"], [RAM_NS, "LineTotalAmount"]]),
    taxPercent: taxes.map((tax) => value(tax, RAM_NS, "RateApplicablePercent")).find(Boolean) || "",
    allowances: allowances.map(allowanceLabel).filter(Boolean),
  };
}

function ciiPayment(settlement) {
  const means = direct(settlement, RAM_NS, "SpecifiedTradeSettlementPaymentMeans");
  const account = direct(means, RAM_NS, "PayeePartyCreditorFinancialAccount");
  const institution = direct(means, RAM_NS, "PayeeSpecifiedCreditorFinancialInstitution");
  const terms = direct(settlement, RAM_NS, "SpecifiedTradePaymentTerms");
  return {
    means: firstValue(means, [[[RAM_NS, "TypeCode"]], [[RAM_NS, "Information"]]]),
    reference: firstValue(settlement, [[[RAM_NS, "PaymentReference"]], [[RAM_NS, "ReceivableSpecifiedTradeAccountingAccount"], [RAM_NS, "ID"]]]),
    terms: value(terms, RAM_NS, "Description"),
    iban: firstValue(account, [[[RAM_NS, "IBANID"]], [[RAM_NS, "ProprietaryID"]]]),
    bic: firstValue(institution, [[[RAM_NS, "BICID"]], [[RAM_NS, "GermanBankleitzahlID"]]]),
    accountName: value(account, RAM_NS, "AccountName"),
  };
}

function parseCii(root) {
  const transaction = direct(root, RSM_NS, "SupplyChainTradeTransaction");
  const document = direct(root, RSM_NS, "ExchangedDocument");
  const agreement = direct(transaction, RAM_NS, "ApplicableHeaderTradeAgreement");
  const delivery = direct(transaction, RAM_NS, "ApplicableHeaderTradeDelivery");
  const settlement = direct(transaction, RAM_NS, "ApplicableHeaderTradeSettlement");
  const summary = direct(settlement, RAM_NS, "SpecifiedTradeSettlementHeaderMonetarySummation");
  const typeCode = value(document, RAM_NS, "TypeCode");
  const totalLabels = [
    ["Positionssumme", "LineTotalAmount"], ["Zuschläge", "ChargeTotalAmount"], ["Nachlässe", "AllowanceTotalAmount"],
    ["Steuerbasis", "TaxBasisTotalAmount"], ["Bruttosumme", "GrandTotalAmount"],
    ["Vorausbezahlt", "TotalPrepaidAmount"], ["Rundung", "RoundingAmount"], ["Zahlbetrag", "DuePayableAmount"],
  ];
  const terms = direct(settlement, RAM_NS, "SpecifiedTradePaymentTerms");
  const attachmentDocs = directs(agreement, RAM_NS, "AdditionalReferencedDocument");
  const supplementalNotes = [];
  const deliveryDate = isoDate(pathValue(delivery, [
    [RAM_NS, "ActualDeliverySupplyChainEvent"], [RAM_NS, "OccurrenceDateTime"], [UDT_NS, "DateTimeString"],
  ]));
  if (deliveryDate) supplementalNotes.push(`Leistungsdatum: ${deliveryDate}`);
  for (const reference of directs(settlement, RAM_NS, "InvoiceReferencedDocument")) {
    const previous = value(reference, RAM_NS, "IssuerAssignedID");
    if (previous) supplementalNotes.push(`Vorgängerrechnung: ${previous}`);
  }
  const billingPeriod = direct(settlement, RAM_NS, "BillingSpecifiedPeriod");
  const periodStart = isoDate(pathValue(billingPeriod, [[RAM_NS, "StartDateTime"], [UDT_NS, "DateTimeString"]]));
  const periodEnd = isoDate(pathValue(billingPeriod, [[RAM_NS, "EndDateTime"], [UDT_NS, "DateTimeString"]]));
  if (periodStart || periodEnd) supplementalNotes.push(`Leistungszeitraum: ${periodStart || "?"} bis ${periodEnd || "?"}`);
  for (const line of directs(transaction, RAM_NS, "IncludedSupplyChainTradeLineItem")) {
    const lineId = pathValue(line, [[RAM_NS, "AssociatedDocumentLineDocument"], [RAM_NS, "LineID"]]);
    const linePeriod = path(line, [[RAM_NS, "SpecifiedLineTradeSettlement"], [RAM_NS, "BillingSpecifiedPeriod"]]);
    const lineStart = isoDate(pathValue(linePeriod, [[RAM_NS, "StartDateTime"], [UDT_NS, "DateTimeString"]]));
    const lineEnd = isoDate(pathValue(linePeriod, [[RAM_NS, "EndDateTime"], [UDT_NS, "DateTimeString"]]));
    if (lineStart || lineEnd) {
      const position = lineId ? ` Position ${lineId}` : "";
      supplementalNotes.push(`Leistungszeitraum${position}: ${lineStart || "?"} bis ${lineEnd || "?"}`);
    }
  }
  const documentCurrency = value(settlement, RAM_NS, "InvoiceCurrencyCode");
  const ciiTaxTotals = [];
  for (const amountNode of directs(summary, RAM_NS, "TaxTotalAmount")) {
    const amount = text(amountNode);
    const currency = amountNode.getAttribute("currencyID") || "";
    if (!amount) continue;
    if (!currency || currency === documentCurrency) ciiTaxTotals.push({ label: "Steuerbetrag", value: amount });
    else supplementalNotes.push(`Steuerbetrag (${currency}): ${amount}`);
  }
  const ciiMonetaryTotal = (label, field) => {
    const amount = value(summary, RAM_NS, field);
    return amount ? [{ label, value: amount }] : [];
  };
  const model = {
    format: "CII",
    kind: ["381", "261", "396"].includes(typeCode) ? "credit-note" : "invoice",
    id: value(document, RAM_NS, "ID"),
    issueDate: ciiDate(document, "IssueDateTime"),
    dueDate: ciiDate(terms, "DueDateDateTime"),
    currency: documentCurrency,
    buyerReference: value(agreement, RAM_NS, "BuyerReference"),
    orderReference: firstValue(agreement, [
      [[RAM_NS, "BuyerOrderReferencedDocument"], [RAM_NS, "IssuerAssignedID"]],
      [[RAM_NS, "SellerOrderReferencedDocument"], [RAM_NS, "IssuerAssignedID"]],
    ]),
    seller: ciiParty(direct(agreement, RAM_NS, "SellerTradeParty")),
    buyer: ciiParty(direct(agreement, RAM_NS, "BuyerTradeParty")),
    lines: directs(transaction, RAM_NS, "IncludedSupplyChainTradeLineItem").map(ciiLine),
    totals: [
      ...totalLabels.slice(0, 4).flatMap(([label, field]) => ciiMonetaryTotal(label, field)),
      ...ciiTaxTotals,
      ...totalLabels.slice(4).flatMap(([label, field]) => ciiMonetaryTotal(label, field)),
    ],
    taxes: directs(settlement, RAM_NS, "ApplicableTradeTax").map((tax) => ({
      category: value(tax, RAM_NS, "CategoryCode"),
      percent: value(tax, RAM_NS, "RateApplicablePercent"),
      basis: value(tax, RAM_NS, "BasisAmount"),
      amount: value(tax, RAM_NS, "CalculatedAmount"),
      reason: firstValue(tax, [[[RAM_NS, "ExemptionReason"]], [[RAM_NS, "ExemptionReasonCode"]]]),
    })),
    notes: [...directs(document, RAM_NS, "IncludedNote").map((note) => value(note, RAM_NS, "Content")).filter(Boolean), ...supplementalNotes],
    payment: ciiPayment(settlement),
    allowances: directs(settlement, RAM_NS, "SpecifiedTradeAllowanceCharge").map(ciiAllowance),
    attachments: attachmentDocs.flatMap((reference) => {
      const binary = direct(reference, RAM_NS, "AttachmentBinaryObject");
      if (!binary) return [];
      return [{
        name: binary.getAttribute("filename") || value(reference, RAM_NS, "IssuerAssignedID"),
        mime: binary.getAttribute("mimeCode") || "",
        description: firstValue(reference, [[[RAM_NS, "Name"]], [[RAM_NS, "TypeCode"]]]),
      }];
    }),
    warnings: [],
  };
  if (!model.id) model.warnings.push("Keine Rechnungsnummer gefunden.");
  if (!model.lines.length) model.warnings.push("Keine Rechnungspositionen gefunden.");
  if (!delivery) model.warnings.push("Keine Lieferinformationen gefunden.");
  if (directs(settlement, RAM_NS, "SpecifiedTradeSettlementPaymentMeans").length > 1) model.warnings.push("Mehrere Zahlungswege vorhanden; angezeigt wird der erste.");
  return model;
}

export function parseInvoice(xmlString) {
  const root = parseXml(xmlString);
  if (root.localName === "Invoice" && root.namespaceURI === UBL_INVOICE_NS) return parseUbl(root, "invoice");
  if (root.localName === "CreditNote" && root.namespaceURI === UBL_CREDIT_NS) return parseUbl(root, "credit-note");
  if (root.localName === "CrossIndustryInvoice" && root.namespaceURI === CII_NS) return parseCii(root);
  throw new Error(`Nicht unterstütztes Rechnungsformat: ${root.localName || "unbekannt"}.`);
}
