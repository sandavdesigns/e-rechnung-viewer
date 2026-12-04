import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const fixture = (name) => path.resolve('tests/fixtures', name);

test('loads demo, switches theme and produces a print-only PDF', async ({page}, testInfo) => {
  await page.goto('/');
  await page.getByRole('button', {name:'Beispiel ansehen'}).click();
  await expect(page.locator('#invoice')).toContainText('856,80 EUR');
  await expect(page.locator('#invoice h2')).toHaveText('Rechnung');
  await page.getByRole('button', {name:'Dunkel', exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.screenshot({path:testInfo.outputPath('viewer.png'), fullPage:true});
  await page.emulateMedia({media:'print'});
  await expect(page.locator('.sidebar')).toBeHidden();
  await expect(page.locator('.tool-window')).toBeHidden();
  await expect(page.locator('#invoice')).toBeVisible();
  await expect(page.locator('#invoice')).toHaveCSS('background-color','rgb(255, 255, 255)');
  const pdf = await page.pdf({path:testInfo.outputPath('invoice.pdf'), format:'A4', preferCSSPageSize:true});
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length).toBe(1);
});

test('reads CII and credit note, switches documents and clears data without uploading', async ({page}) => {
  const posts=[];
  page.on('request', request=>{if(request.method()==='POST') posts.push(request.url());});
  await page.goto('/');
  await page.locator('#files').setInputFiles([fixture('cii-invoice.xml'),fixture('ubl-credit-note.xml')]);
  await expect(page.locator('#status')).toContainText('2 Rechnungen geöffnet');
  await expect(page.locator('#invoice')).toContainText('CII Lieferant GmbH');
  await expect(page.locator('#invoice')).toContainText('121,60 EUR');
  await page.locator('#document-select').selectOption('1');
  await expect(page.locator('#invoice h2')).toHaveText('Gutschrift');
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
  await expect(page.locator('#viewer')).toBeHidden();
  await expect(page.locator('#invoice')).toBeEmpty();
  expect(posts).toEqual([]);
});

test('rejects hostile and malformed files without leaving an old invoice printable', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'Beispiel ansehen'}).click();
  await expect(page.locator('#viewer')).toBeVisible();
  await page.locator('#files').setInputFiles(fixture('malicious.xml'));
  await expect(page.locator('#error')).toContainText('DOCTYPE');
  await expect(page.locator('#viewer')).toBeHidden();
  await page.locator('#files').setInputFiles(fixture('invalid.xml'));
  await expect(page.locator('#error')).toContainText('nicht wohlgeformt');
  await expect(page.locator('#viewer')).toBeHidden();
  const broken = (await readFile('public/example.xml','utf8')).replace('</Invoice>','');
  await page.locator('#files').setInputFiles({name:'broken.xml',mimeType:'application/xml',buffer:Buffer.from(broken)});
  await expect(page.locator('#error')).toContainText('nicht wohlgeformt');
  await expect(page.locator('#viewer')).toBeHidden();
});

test('renders XML markup as text and handles long invoice print layout', async ({page},testInfo) => {
  let xml = await readFile('public/example.xml','utf8');
  const line = xml.match(/<cac:InvoiceLine>[\s\S]*?<\/cac:InvoiceLine>/)[0];
  xml = xml.replace(/<cac:InvoiceLine>[\s\S]*<\/cac:InvoiceLine>/, Array.from({length:60},(_,i)=>line.replace('<cbc:ID>1</cbc:ID>',`<cbc:ID>${i+1}</cbc:ID>`)).join(''));
  xml = xml.replace('Gestaltung &amp; Beratung','&lt;img src=x onerror=alert(1)&gt;');
  await page.goto('/');
  await page.locator('#files').setInputFiles({name:'long.xml',mimeType:'application/xml',buffer:Buffer.from(xml)});
  await expect(page.locator('#invoice tbody tr')).toHaveCount(60);
  await expect(page.locator('#invoice img')).toHaveCount(0);
  await expect(page.locator('#invoice')).toContainText('<img src=x onerror=alert(1)>');
  await page.emulateMedia({media:'print'});
  await page.pdf({path:testInfo.outputPath('long-invoice.pdf'),format:'A4',preferCSSPageSize:true});
});

test('mobile controls fit the viewport', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('button',{name:'Beispiel ansehen'}).click();
  await expect(page.locator('#invoice')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('button',{name:'Drucken / PDF'})).toBeVisible();
});
