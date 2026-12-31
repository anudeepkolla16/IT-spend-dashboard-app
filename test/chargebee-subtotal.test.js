// Run with: node --test
//
// Chargebee's December invoice was written to the sheet as $152.14. It was
// $161.65, and the invoice says so four times — as the invoice amount, the
// total, the payment and the paid-on line. 152.14 is the SUB total, before
// Massachusetts sales tax.
//
// Two faults, and the second is why the first went unnoticed.
//
// 1. `\btotal\b` matched the "Total" in "Sub Total". The guard that exists
//    for exactly this — written after "Tax Total*" turned a $2,828.58
//    Docusign invoice into $143.44 — covered tax, VAT and GST, and its
//    comment reasoned that "Subtotal" is one word so needs no guard.
//    Chargebee writes it as two.
//
// 2. The reconciliation that should have caught it reads the subtotal and
//    the tax and checks whether their sum is printed on the page. From
//    "MA State Tax @ 6.25% $9.51" it took 6.25 — the RATE. 152.14 + 6.25 is
//    158.39, which is printed nowhere, so the check gave up and the figure
//    went through unquestioned.

const test = require('node:test');
const assert = require('node:assert');
const { extractInvoiceTotal } = require('../lib/invoice-amount.js');

// The real text, as the PDF reader returns it.
const CHARGEBEE = `CHARGEBEE INC.
909 Rose Avenue, Suite 950
INVOICE
Invoice Date— Dec 31, 2026
Invoice Amount— $161.65 (USD)
Payment Terms— Due Upon Receipt
PAID
Next Billing Date— Jan 31, 2027 DESCRIPTION UNITS UNIT PRICE AMOUNT (USD) Go Plan
Dec 31, 2026 to Jan 31, 2027
1 $119.00 $119.00
Charges based on invoiced value (at 0.5%)
Nov 30 to Dec 30, 2026
1 $33.14 $33.14  Sub Total $152.14
MA State Tax @ 6.25% $9.51   Total $161.65
Payments ($161.65)   Amount Due (USD) $0.00   PAYMENTS
$161.65 (USD) was paid on 31 Dec, 2026 00:05 PST.`;

test('Chargebee December reads as the total, not the subtotal', () => {
  const r = extractInvoiceTotal(CHARGEBEE);
  assert.strictEqual(r.amount, 161.65, 'the charge is the taxed total that was actually paid');
  assert.strictEqual(r.currency, 'USD');
  assert.strictEqual(r.usable, true);
});

test('"Sub Total" written as two words is not a total', () => {
  // The same shape, without the real total printed at all: better to find
  // nothing than to write a pre-tax figure into the sheet as the charge.
  const r = extractInvoiceTotal('Widgets 1 $100.00\n Sub Total $100.00\n State Tax $6.25\n');
  assert.notStrictEqual(r.amount, 100, 'a subtotal must never be read as the total');
});

test('the tax line takes the amount, not the percentage', () => {
  // This is the check that is supposed to catch a misread total, so it being
  // quietly wrong disabled the safety net rather than firing it.
  const r = extractInvoiceTotal(
    'Sub Total $152.14\nMA State Tax @ 6.25% $9.51\nTotal $161.65\n');
  assert.strictEqual(r.amount, 161.65);
  assert.strictEqual(r.usable, true, 'subtotal + tax = the printed total, so nothing is in doubt');
});

test('a total that disagrees with the subtotal and its rate-written tax is held', () => {
  // With the rate no longer mistaken for the tax, the reconciliation works on
  // this layout: 152.14 + 9.51 is 161.65, so a total read as 152.14 is wrong
  // and must not reach the sheet unquestioned.
  const r = extractInvoiceTotal(
    'Sub Total $152.14\nMA State Tax @ 6.25% $9.51\nAmount Payable $152.14\n');
  assert.ok(r.usable === false || r.amount === 161.65,
    'either corrected or held, never written as 152.14');
});

test('Docusign\'s "Tax Total*" guard still holds', () => {
  // The bug this guard was written for: the tax alone, printed above the
  // total, read as a $2,828.58 invoice's charge.
  const r = extractInvoiceTotal('SubTotal 2,685.14\nTax Total*  143.44\nTotal  2,828.58\nUSD');
  assert.strictEqual(r.amount, 2828.58);
});
