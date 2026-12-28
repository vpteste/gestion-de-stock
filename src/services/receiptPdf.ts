import { formatDateTime } from '../lib/dates';
import { formatMoneyPdf, formatQuantity } from '../lib/money';
import type { Sale, Settings } from '../types';
import { PAYMENT_METHOD_LABELS } from './exporters';

type JsPdfDoc = InstanceType<typeof import('jspdf').jsPDF>;
type Style = 'normal' | 'bold';
type Align = 'left' | 'center' | 'right';
type Rgb = [number, number, number];

const PAGE_WIDTH = 80;
const MARGIN = 5;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const PT_TO_MM = 25.4 / 72;
const INK: Rgb = [28, 25, 23];
const MUTED: Rgb = [87, 83, 78];
const RULE: Rgb = [168, 162, 158];

type Command =
  | { kind: 'text'; text: string; x: number; y: number; size: number; style: Style; align: Align; color: Rgb }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; dashed: boolean }
  | { kind: 'image'; data: string; format: 'PNG' | 'JPEG'; x: number; y: number; w: number; h: number };

/** jsPDF utilise les polices standard (WinAnsi) : on remplace les caractères typographiques non pris en charge. */
export function pdfSafe(value: string): string {
  return String(value ?? '')
    .replace(/[\u00a0\u202f\u2009\u2007]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[•·]/g, '-')
    .replace(/×/g, 'x')
    .replace(/\t/g, ' ');
}

function safeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'recu';
}

function productLabel(item: { name: string; variantLabel?: string }): string {
  return item.variantLabel ? `${item.name} — ${item.variantLabel}` : item.name;
}

function buildPlan(sale: Sale, settings: Settings, probe: JsPdfDoc): { height: number; commands: Command[] } {
  const commands: Command[] = [];
  const currency = settings.currency;
  let y = MARGIN;

  const lineHeight = (size: number) => size * PT_TO_MM * 1.32;
  const setProbeFont = (size: number, style: Style) => {
    probe.setFont('helvetica', style);
    probe.setFontSize(size);
  };

  const pushText = (
    text: string,
    options: { size: number; style?: Style; align?: Align; color?: Rgb; maxWidth?: number },
  ): void => {
    const style = options.style ?? 'normal';
    const align = options.align ?? 'center';
    setProbeFont(options.size, style);
    const width = options.maxWidth ?? CONTENT_WIDTH;
    const lines: string[] = probe.splitTextToSize(pdfSafe(text), width);
    const lh = lineHeight(options.size);
    const x = align === 'center' ? PAGE_WIDTH / 2 : align === 'right' ? PAGE_WIDTH - MARGIN : MARGIN;
    for (const line of lines) {
      commands.push({
        kind: 'text',
        text: line,
        x,
        y: y + lh * 0.78,
        size: options.size,
        style,
        align,
        color: options.color ?? INK,
      });
      y += lh;
    }
  };

  const pushRow = (
    label: string,
    value: string,
    options: { size: number; bold?: boolean; color?: Rgb } = { size: 9 },
  ): void => {
    const style: Style = options.bold ? 'bold' : 'normal';
    const lh = lineHeight(options.size);
    setProbeFont(options.size, style);
    const leftLines: string[] = probe.splitTextToSize(pdfSafe(label), CONTENT_WIDTH * 0.62);
    const rightLines: string[] = probe.splitTextToSize(pdfSafe(value), CONTENT_WIDTH * 0.36);
    const count = Math.max(leftLines.length, rightLines.length);
    for (let i = 0; i < count; i++) {
      const baseline = y + lh * 0.78 + i * lh;
      if (leftLines[i] !== undefined) {
        commands.push({
          kind: 'text',
          text: leftLines[i],
          x: MARGIN,
          y: baseline,
          size: options.size,
          style,
          align: 'left',
          color: options.color ?? INK,
        });
      }
      if (rightLines[i] !== undefined) {
        commands.push({
          kind: 'text',
          text: rightLines[i],
          x: PAGE_WIDTH - MARGIN,
          y: baseline,
          size: options.size,
          style,
          align: 'right',
          color: options.color ?? INK,
        });
      }
    }
    y += count * lh;
  };

  const separator = (gap = 1.6): void => {
    y += gap;
    commands.push({ kind: 'line', x1: MARGIN, y1: y, x2: PAGE_WIDTH - MARGIN, y2: y, dashed: true });
    y += gap;
  };

  // Logo (PNG ou JPEG uniquement ; les autres formats sont ignorés silencieusement).
  if (settings.logo) {
    const match = /^data:image\/(png|jpe?g);base64,/.exec(settings.logo);
    if (match) {
      const format = match[1].toLowerCase() === 'png' ? 'PNG' : 'JPEG';
      try {
        const properties = probe.getImageProperties(settings.logo);
        const ratio = properties.width / properties.height;
        const maxW = 24;
        const maxH = 18;
        let width = maxW;
        let height = width / ratio;
        if (height > maxH) {
          height = maxH;
          width = height * ratio;
        }
        commands.push({ kind: 'image', data: settings.logo, format, x: (PAGE_WIDTH - width) / 2, y, w: width, h: height });
        y += height + 2;
      } catch {
        // Logo illisible : le reçu reste généré sans image.
      }
    }
  }

  pushText(settings.businessName, { size: 13, style: 'bold' });
  if (settings.address) pushText(settings.address, { size: 8.5 });
  const contact = [settings.phone, settings.email].filter(Boolean).join(' · ');
  if (contact) pushText(contact, { size: 8.5 });

  separator();

  pushText(`Reçu ${sale.receiptNumber}`, { size: 10, style: 'bold' });
  pushText(formatDateTime(sale.createdAt), { size: 8.5 });
  pushText(`Vendeur : ${sale.userName}`, { size: 8.5 });

  separator();

  for (const item of sale.items) {
    const name = productLabel(item);
    const amount = formatMoneyPdf(item.lineTotal, currency);
    const itemSize = 9;
    setProbeFont(itemSize, 'bold');
    const nameWidth = CONTENT_WIDTH - 24;
    const nameLines: string[] = probe.splitTextToSize(pdfSafe(name), nameWidth);
    const lh = lineHeight(itemSize);
    nameLines.forEach((line, index) => {
      commands.push({
        kind: 'text',
        text: line,
        x: MARGIN,
        y: y + lh * 0.78 + index * lh,
        size: itemSize,
        style: 'bold',
        align: 'left',
        color: INK,
      });
    });
    commands.push({
      kind: 'text',
      text: amount,
      x: PAGE_WIDTH - MARGIN,
      y: y + lh * 0.78,
      size: itemSize,
      style: 'bold',
      align: 'right',
      color: INK,
    });
    y += nameLines.length * lh;

    const metaSize = 8;
    const metaLh = lineHeight(metaSize);
    setProbeFont(metaSize, 'normal');
    const metaLeft = `${formatQuantity(item.quantity)} ${item.unit} x ${formatMoneyPdf(item.unitPrice, currency)}`;
    const metaRight = item.lineDiscountAmount > 0 ? `Remise -${formatMoneyPdf(item.lineDiscountAmount, currency)}` : '';
    const leftLines: string[] = probe.splitTextToSize(pdfSafe(metaLeft), metaRight ? CONTENT_WIDTH - 28 : CONTENT_WIDTH);
    leftLines.forEach((line, index) => {
      commands.push({
        kind: 'text',
        text: line,
        x: MARGIN,
        y: y + metaLh * 0.78 + index * metaLh,
        size: metaSize,
        style: 'normal',
        align: 'left',
        color: MUTED,
      });
    });
    if (metaRight) {
      commands.push({
        kind: 'text',
        text: pdfSafe(metaRight),
        x: PAGE_WIDTH - MARGIN,
        y: y + metaLh * 0.78,
        size: metaSize,
        style: 'normal',
        align: 'right',
        color: MUTED,
      });
    }
    y += leftLines.length * metaLh + 1.4;
  }

  separator();

  pushRow('Sous-total', formatMoneyPdf(sale.subtotal, currency), { size: 9 });
  if (sale.discountAmount > 0) {
    const suffix =
      sale.discountType === 'percent' && sale.discountValue > 0 ? ` (${formatQuantity(sale.discountValue)} %)` : '';
    pushRow(`Remise${suffix}`, `-${formatMoneyPdf(sale.discountAmount, currency)}`, { size: 9 });
  }
  pushRow('TOTAL', formatMoneyPdf(sale.total, currency), { size: 11, bold: true });
  y += 0.6;
  pushRow('Mode de paiement', PAYMENT_METHOD_LABELS[sale.paymentMethod] ?? sale.paymentMethod, { size: 9 });
  pushRow('Montant reçu', formatMoneyPdf(sale.amountPaid, currency), { size: 9 });
  if (sale.changeGiven > 0) {
    pushRow('Monnaie rendue', formatMoneyPdf(sale.changeGiven, currency), { size: 9 });
  }
  if (sale.customerName) pushRow('Client', sale.customerName, { size: 9 });
  if (sale.pointsEarned > 0) pushRow('Points de fidélité gagnés', `+${sale.pointsEarned}`, { size: 9 });
  if (sale.note) pushRow('Note', sale.note, { size: 8.5, color: MUTED });

  separator();

  if (settings.receiptFooter) pushText(settings.receiptFooter, { size: 8.5 });
  pushText('Reçu généré par StockFacile', { size: 7, color: MUTED });

  return { height: y + MARGIN, commands };
}

/** Génère le reçu au format PDF 80 mm et déclenche son téléchargement. jsPDF est chargé à la demande. */
export async function downloadReceiptPdf(sale: Sale, settings: Settings): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const probe = new jsPDF({ unit: 'mm', format: [PAGE_WIDTH, 300], orientation: 'portrait' });
  const plan = buildPlan(sale, settings, probe);
  const doc = new jsPDF({
    unit: 'mm',
    format: [PAGE_WIDTH, Math.max(100, Math.ceil(plan.height))],
    orientation: 'portrait',
    compress: true,
  });
  doc.setProperties({
    title: `Reçu ${sale.receiptNumber}`,
    subject: `Reçu de vente — ${settings.businessName}`,
    author: settings.businessName,
    creator: 'StockFacile',
  });

  for (const command of plan.commands) {
    if (command.kind === 'text') {
      doc.setFont('helvetica', command.style);
      doc.setFontSize(command.size);
      doc.setTextColor(command.color[0], command.color[1], command.color[2]);
      doc.text(command.text, command.x, command.y, { align: command.align });
    } else if (command.kind === 'line') {
      doc.setDrawColor(RULE[0], RULE[1], RULE[2]);
      doc.setLineWidth(0.2);
      if (command.dashed) doc.setLineDashPattern([0.8, 0.8], 0);
      else doc.setLineDashPattern([], 0);
      doc.line(command.x1, command.y1, command.x2, command.y2);
      doc.setLineDashPattern([], 0);
    } else {
      doc.addImage(command.data, command.format, command.x, command.y, command.w, command.h);
    }
  }

  doc.save(`Recu-${safeFileName(sale.receiptNumber)}.pdf`);
}
