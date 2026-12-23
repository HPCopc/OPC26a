/**
 * pdf.ts
 * Invoice and receipt PDFs for a registration (US Letter, Helvetica).
 * The invoice number is the registration number (OPC27-0001).
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { formatCents, parseSettings } from '../../shared/conferenceEvent';
import { paymentSummary, type Payment } from '../../shared/registration';
import { addressLines, isSponsor, localToday, parseList, type AttendeeItem, type EventItem, type RegistrationItem } from './db';

export type DocKind = 'invoice' | 'receipt';

const EXTRA_LATIN: Record<string, string> = {
  'Ł': 'L', 'ł': 'l', 'Đ': 'D', 'đ': 'd', 'Œ': 'OE', 'œ': 'oe', 'ı': 'i', 'Ħ': 'H', 'ħ': 'h',
};

/** -50000 → "-$500.00" */
const money = (c: number) => (c < 0 ? `-${formatCents(-c)}` : formatCents(c));

// Helvetica covers Latin-1 only: strip accents where possible, else "?".
function safe(text: string): string {
  return [...(text ?? '').normalize('NFC')].map(ch => {
    const c = ch.codePointAt(0)!;
    if (c === 10 || (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) return ch;
    if (ch === '–' || ch === '—') return '-';
    if (ch === '‘' || ch === '’') return "'";
    if (ch === '“' || ch === '”') return '"';
    if (ch === '\t') return ' ';
    if (ch in EXTRA_LATIN) return EXTRA_LATIN[ch];
    const base = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '');
    return /^[\x20-\x7e]+$/.test(base) ? base : '?';
  }).join('');
}

const longDate = (ymd: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd ?? '')) return ymd ?? '';
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
};

const eventDates = (e: EventItem) =>
  e.startDate === e.endDate ? longDate(e.startDate) : `${longDate(e.startDate)} - ${longDate(e.endDate)}`;

export function personName(a: { firstName?: string; lastName?: string }) {
  return `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim();
}

export function lineLabel(reg: RegistrationItem, a: AttendeeItem) {
  const how = a.attendance === 'virtual' ? 'virtual' : 'in person';
  const kind = reg.type === 'group' ? 'Group registration' : reg.type === 'virtual' ? 'Virtual registration' : 'Registration';
  return `${kind}, ${how}: ${personName(a)}`;
}

class Writer {
  y = 0;
  constructor(public doc: PDFDocument, public page: PDFPage, public font: PDFFont, public bold: PDFFont) {
    this.y = page.getHeight() - 54;
  }
  static readonly L = 54;
  static readonly R = 612 - 54;

  ensure(space: number) {
    if (this.y - space < 54) {
      this.page = this.doc.addPage([612, 792]);
      this.y = this.page.getHeight() - 54;
    }
  }
  text(t: string, x: number, size = 10, opts: { bold?: boolean; color?: [number, number, number]; right?: boolean } = {}) {
    const f = opts.bold ? this.bold : this.font;
    const s = safe(t);
    const w = f.widthOfTextAtSize(s, size);
    this.page.drawText(s, {
      x: opts.right ? x - w : x, y: this.y, size, font: f,
      color: opts.color ? rgb(...opts.color) : rgb(0.1, 0.1, 0.1),
    });
  }
  /** Wrapped paragraph from x to maxX; moves y down. */
  para(t: string, x: number, maxX: number, size = 10, bold = false) {
    const f = bold ? this.bold : this.font;
    for (const raw of safe(t).split('\n')) {
      const words = raw.split(/ +/);
      let line = '';
      const flush = () => { this.ensure(size + 4); this.text(line, x, size, { bold }); this.y -= size + 4; line = ''; };
      for (const w of words) {
        const next = line ? `${line} ${w}` : w;
        if (f.widthOfTextAtSize(next, size) > maxX - x && line) { flush(); line = w; }
        else line = next;
      }
      flush();
    }
  }
  rule(gap = 8) {
    this.page.drawLine({
      start: { x: Writer.L, y: this.y + gap / 2 }, end: { x: Writer.R, y: this.y + gap / 2 },
      thickness: 0.5, color: rgb(0.75, 0.75, 0.75),
    });
    this.y -= gap;
  }
}

export async function buildPdf(
  kind: DocKind, reg: RegistrationItem, attendees: AttendeeItem[], event: EventItem,
): Promise<Uint8Array> {
  const s = parseSettings(event.settings, '');
  const payments = parseList<Payment>(reg.payments);
  const total = reg.totalCents ?? 0;
  const sum = paymentSummary(total, payments);

  const doc = await PDFDocument.create();
  doc.setTitle(`${kind === 'invoice' ? 'Invoice' : 'Receipt'} ${reg.number}`);
  doc.setAuthor(s.invoiceCompany || 'Opportunity Crudes Conference');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, doc.addPage([612, 792]), font, bold);
  const { L, R } = Writer;
  const grey: [number, number, number] = [0.4, 0.4, 0.4];

  // ── Header: seller on the left, title on the right ──
  const top = w.y;
  w.text(s.invoiceCompany || 'Opportunity Crudes Conference', L, 13, { bold: true });
  w.y -= 16;
  const sellerLines = [
    ...s.invoiceAddress.split('\n'),
    s.invoiceEmail, s.invoicePhone, s.invoiceTaxId ? `Tax ID: ${s.invoiceTaxId}` : '',
  ].map(x => x.trim()).filter(Boolean);
  for (const line of sellerLines) { w.text(line, L, 9, { color: grey }); w.y -= 12; }
  const leftBottom = w.y;

  w.y = top;
  w.text(kind === 'invoice' ? 'INVOICE' : 'RECEIPT', R, 20, { bold: true, right: true });
  w.y -= 24;
  const meta: [string, string][] = [
    [kind === 'invoice' ? 'Invoice no.' : 'Receipt for', reg.number],
    ['Date', longDate(localToday())],
    [isSponsor(reg) ? 'Signed up' : 'Registered', longDate(reg.priceDate ?? '')],
  ];
  if (kind === 'invoice' && sum.balanceCents > 0) meta.push(['Payment due', longDate(reg.dueDate ?? '')]);
  if (reg.status === 'cancelled') meta.push(['Status', 'CANCELLED']);
  for (const [k, v] of meta) {
    w.text(k, R - 110, 9, { color: grey, right: true });
    w.text(v, R, 9, { bold: true, right: true });
    w.y -= 13;
  }
  w.y = Math.min(w.y, leftBottom) - 14;
  if (reg.isTest) {
    w.text('TEST REGISTRATION - NOT VALID FOR PAYMENT', L, 10, { bold: true, color: [0.75, 0.2, 0.1] });
    w.y -= 16;
  }

  // ── Bill to / event ──
  const blockTop = w.y;
  w.text('BILL TO', L, 8, { bold: true, color: grey }); w.y -= 13;
  for (const line of [
    personName({ firstName: reg.contactFirstName, lastName: reg.contactLastName }),
    reg.contactJobTitle ?? '', reg.contactCompany ?? '', ...addressLines(reg), reg.contactEmail ?? '',
  ].filter(Boolean)) w.para(line, L, 310, 10);
  const billBottom = w.y;
  w.y = blockTop;
  const mid = 330;
  w.text('EVENT', mid, 8, { bold: true, color: grey }); w.y -= 13;
  w.para(event.name, mid, R, 10, true);
  for (const line of [eventDates(event), [event.venue, event.city].filter(Boolean).join(', ')].filter(Boolean)) {
    w.text(line, mid, 10); w.y -= 13;
  }
  w.y = Math.min(w.y, billBottom) - 16;

  // ── Lines ──
  w.text('Description', L, 9, { bold: true });
  w.text('Amount (USD)', R, 9, { bold: true, right: true });
  w.y -= 6; w.rule(10);
  const active = attendees.filter(a => a.status === 'active');
  let linesSum = 0;
  for (const a of active) {
    w.ensure(16);
    w.para(lineLabel(reg, a), L, R - 110, 10);
    w.y += 14;
    w.text(money(a.priceCents ?? 0), R, 10, { right: true });
    w.y -= 14;
    linesSum += a.priceCents ?? 0;
  }
  if (isSponsor(reg) && reg.status !== 'cancelled') {
    linesSum = reg.sponsorPriceCents ?? total;
    w.ensure(16);
    w.text(reg.sponsorLevel || 'Sponsorship', L, 10);
    w.text(money(linesSum), R, 10, { right: true });
    w.y -= 14;
  }
  if (total !== linesSum) {
    w.ensure(16);
    const label = reg.status === 'cancelled'
      ? (total > 0 ? 'Cancellation fee' : `Cancelled ${isSponsor(reg) ? 'sponsorship' : 'registration'}`)
      : 'Adjustment';
    w.text(label, L, 10);
    w.text(money(total - linesSum), R, 10, { right: true });
    w.y -= 14;
  }
  w.rule(10);

  const totalsRow = (k: string, cents: number, strong = false) => {
    w.ensure(16);
    w.text(k, R - 110, 10, { bold: strong, right: true });
    w.text(money(cents), R, 10, { bold: strong, right: true });
    w.y -= 15;
  };
  totalsRow('Total', total, true);
  if (sum.paidCents) totalsRow('Paid', -sum.paidCents);
  if (sum.refundedCents) totalsRow('Refunded', sum.refundedCents);
  totalsRow(sum.balanceCents < 0 ? 'Refund due' : 'Balance due', Math.abs(sum.balanceCents), true);
  w.y -= 10;

  // ── Payments received (receipt) ──
  if (kind === 'receipt' && payments.length) {
    w.ensure(40);
    w.text('PAYMENTS', L, 8, { bold: true, color: grey }); w.y -= 14;
    for (const p of payments) {
      w.ensure(14);
      const what = `${longDate(p.date)}  ${p.kind === 'refund' ? 'Refund' : 'Payment'} by ${p.method}${p.reference ? ` (${p.reference})` : ''}`;
      w.text(what, L, 10);
      w.text(money(p.kind === 'refund' ? -p.cents : p.cents), R, 10, { right: true });
      w.y -= 14;
    }
    w.y -= 10;
  }

  // ── How to pay (invoice with a balance) ──
  if (kind === 'invoice' && sum.balanceCents > 0) {
    w.ensure(60);
    w.text('HOW TO PAY', L, 8, { bold: true, color: grey }); w.y -= 14;
    w.para(`Please quote ${reg.number} with your payment.`, L, R, 10);
    w.y -= 4;
    if (s.checkPayableTo || s.checkMailingAddress) {
      w.para('By check', L, R, 10, true);
      if (s.checkPayableTo) w.para(`Payable to: ${s.checkPayableTo}`, L, R, 10);
      if (s.checkMailingAddress) w.para(`Mail to: ${s.checkMailingAddress}`, L, R, 10);
      w.y -= 4;
    }
    if (s.wireInstructions) {
      w.para('By wire transfer', L, R, 10, true);
      w.para(s.wireInstructions, L, R, 10);
    }
  }
  if (kind === 'receipt' && sum.balanceCents <= 0 && total > 0) {
    w.ensure(20);
    w.text('Paid in full. Thank you.', L, 11, { bold: true });
    w.y -= 16;
  }

  w.ensure(20);   // footer on a new page if the content reaches the bottom
  w.y = 54;
  w.text(`Questions: ${s.invoiceEmail}`, L, 8, { color: grey });
  return doc.save();
}
