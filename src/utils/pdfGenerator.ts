import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  PalletRecord,
  DEFAULT_MASTER_WAREHOUSES,
  resolveBinWarehouseDisplayLabel,
  matchesBinCode,
  normalizeBinCode,
  isSja3RackLabelTarget
} from '../types/warehouse';
import { encodeCode128B } from './code128';
import { sortBinRecordsByLoadingOrder } from './binSorting';
import {
  formatPalletBatchNumbers,
  formatPalletBoxRanges,
  getPalletBatches
} from './batchCalculator';

function resolveThermalWarehouseHeading(record: PalletRecord): string {
  const fullLabel = resolveBinWarehouseDisplayLabel(
    record.lokasiBin || '',
    DEFAULT_MASTER_WAREHOUSES,
    [record]
  );
  const shortWh = fullLabel.split('·')[0].trim();
  return shortWh ? `LOKASI BIN ${shortWh}` : 'LOKASI BIN GUDANG';
}

/**
 * Generates and downloads a thermal label PDF (100mm x 150mm) for one or multiple pallet records.
 * Can be sent directly to thermal label printers (Zebra, TSC, Xprinter, Honeywell, Brother)
 * or standard printers, and saved as a crisp vector PDF file.
 */
export async function generatePalletLabelPdfDoc(
  records: PalletRecord[],
  enableAutoPrint = false
): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [100, 150]
  });

  if (enableAutoPrint) {
    doc.autoPrint();
  }

  for (let idx = 0; idx < records.length; idx++) {
    if (idx > 0) {
      doc.addPage([100, 150], 'portrait');
    }

    const record = records[idx];
    await renderSingleLabelOnDoc(doc, record);
  }

  return doc;
}

export async function downloadPalletLabelPdf(
  records: PalletRecord[],
  filename?: string
): Promise<void> {
  if (!records || records.length === 0) return;

  const doc = await generatePalletLabelPdfDoc(records, false);

  const defaultFilename =
    records.length === 1
      ? `Label_Pallet_${records[0].nomorPallet || 'PLT'}_${normalizeBinCode(records[0].lokasiBin) || 'Bin'}.pdf`
      : `Label_Pallet_Multi_${records.length}_items.pdf`;

  doc.save(filename || defaultFilename);
}

/**
 * Generates an A4 Table Summary Report PDF of Pallet History
 */
export async function downloadPalletHistoryReportPdf(
  records: PalletRecord[],
  filename = 'Laporan_Riwayat_Pallet_Gudang5.pdf'
): Promise<void> {
  if (!records || records.length === 0) return;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4' // 210 x 297 mm
  });

  const pageWidth = 210;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(margin, margin, contentWidth, 18, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('LAPORAN RIWAYAT PALLET INBOUND - GUDANG 5', margin + 6, margin + 8);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Total: ${records.length} Item · Dicetak pada: ${new Date().toLocaleString('id-ID')}`,
    margin + 6,
    margin + 14
  );

  // Table Headers
  let startY = margin + 24;
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, startY, contentWidth, 8, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.rect(margin, startY, contentWidth, 8, 'S');

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');

  doc.text('No', margin + 2, startY + 5.5);
  doc.text('No Pallet', margin + 10, startY + 5.5);
  doc.text('Bin', margin + 30, startY + 5.5);
  doc.text('Kode Item', margin + 45, startY + 5.5);
  doc.text('Nama Barang', margin + 74, startY + 5.5);
  doc.text('Qty', margin + 124, startY + 5.5);
  doc.text('No. Batch', margin + 142, startY + 5.5);
  doc.text('Rentang No. Box', margin + 162, startY + 5.5);

  startY += 8;

  // Rows
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);

  records.forEach((r, i) => {
    // Check if new page needed
    if (startY > 275) {
      doc.addPage('a4', 'portrait');
      startY = margin + 10;
    }

    const rowBg = i % 2 === 0 ? 255 : 248;
    doc.setFillColor(rowBg, rowBg, rowBg);
    doc.rect(margin, startY, contentWidth, 7, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, startY, contentWidth, 7, 'S');

    doc.setTextColor(51, 65, 85);
    doc.text(String(i + 1), margin + 2, startY + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(r.nomorPallet || '-', margin + 10, startY + 4.5);

    doc.setTextColor(29, 78, 216);
    doc.text(normalizeBinCode(r.lokasiBin) || '-', margin + 30, startY + 4.5);

    doc.setTextColor(51, 65, 85);
    doc.text(r.kodeItem || '-', margin + 45, startY + 4.5);

    doc.setFont('helvetica', 'normal');
    const truncatedName = r.namaBarang.length > 25 ? r.namaBarang.substring(0, 23) + '...' : r.namaBarang;
    doc.text(truncatedName, margin + 74, startY + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.text(`${r.qtyPallet} ${r.unit}`, margin + 124, startY + 4.5);

    doc.setTextColor(29, 78, 216);
    const batchText = doc.splitTextToSize(formatPalletBatchNumbers(r), 19)[0] || '-';
    doc.text(batchText, margin + 142, startY + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const boxRangeStr = doc.splitTextToSize(formatPalletBoxRanges(r), 33)[0] || '-';
    doc.text(boxRangeStr, margin + 162, startY + 4.5);

    startY += 7;
  });

  doc.save(filename);
}

/**
 * Helper to render a high-quality 100mm x 150mm thermal label into a jsPDF document instance
 */
async function renderSingleLabelOnDoc(doc: jsPDF, record: PalletRecord): Promise<void> {
  // Label border
  doc.setDrawColor(15, 23, 42); // slate-900
  doc.setLineWidth(0.8);
  doc.roundedRect(5, 5, 90, 140, 2, 2);

  // 1. Header: PALLET TAG & NOMOR PALLET
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(8, 8, 28, 7.5, 1, 1, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text('PALLET TAG', 22, 13, { align: 'center' });

  // Nomor Pallet Badge (black & white for clean printing)
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.roundedRect(38, 8, 34, 7.5, 1, 1, 'FD');
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`#${record.nomorPallet || 'PLT'}`, 55, 13.2, { align: 'center' });

  // Batch short code
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`#${record.batchId.slice(-6)}`, 91, 12.8, { align: 'right' });

  // Divider
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(8, 17.5, 92, 17.5);

  // 2. Lokasi Bin Box with QR Code (y: 20 to 45)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.roundedRect(8, 20, 84, 24, 1.5, 1.5, 'FD');

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text(resolveThermalWarehouseHeading(record), 34, 26, { align: 'center' });

  const displayBin = normalizeBinCode(record.lokasiBin) || '5A.01';
  doc.setFontSize(22);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(29, 78, 216); // blue-700 for Lokasi Bin
  doc.text(displayBin, 34, 38, { align: 'center' });

  // Generate QR Code URL
  const binScanUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?bin=${encodeURIComponent(
          displayBin
        )}`
      : `?bin=${displayBin}`;

  try {
    const qrDataUrl = await QRCode.toDataURL(binScanUrl, {
      margin: 1,
      width: 200,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    });
    // Place QR Code inside right side of bin box
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(68, 21.5, 21, 21, 1, 1, 'FD');
    doc.addImage(qrDataUrl, 'PNG', 69, 22.5, 19, 19);
  } catch (err) {
    console.error('Failed to generate QR in PDF', err);
  }

  // 3. Kode Item & Nama Barang (y: 47 to 69)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(8, 47, 84, 21, 1.5, 1.5, 'FD');

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('KODE ITEM:', 11, 52.5);

  doc.setTextColor(0, 0, 0);
  doc.setFontSize(8.5);
  doc.text(record.kodeItem || '-', 90, 52.5, { align: 'right' });

  doc.setTextColor(29, 78, 216); // blue-700 for Nama Item
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  const splitName = doc.splitTextToSize(record.namaBarang, 80);
  doc.text(splitName, 11, 59);

  // 4. QTY & Tanggal Input (y: 71 to 87)
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(8, 71, 92, 71);

  doc.setFontSize(7);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('QTY DALAM PALLET', 11, 76);

  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(29, 78, 216); // blue-700 for Qty Box
  doc.text(`${record.qtyPallet.toLocaleString('id-ID')} ${record.unit}`, 11, 83);

  doc.setFontSize(7);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('TANGGAL INPUT', 54, 76);

  const formattedDate = new Date(record.submittedAt).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(0, 0, 0);
  doc.text(formattedDate, 54, 82.5);

  doc.line(8, 87, 92, 87);

  // 5. No. Batch & Rentang No. Box (y: 89 to 107)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(8, 89, 84, 17, 1.5, 1.5, 'FD');

  const labelBatches = getPalletBatches(record);
  if (labelBatches.length > 1) {
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(`MULTI BATCH (${labelBatches.length} BATCH):`, 11, 93);

    labelBatches.slice(0, 3).forEach((b, bIdx) => {
      const yLine = 97.2 + bIdx * 3.8;
      doc.setFontSize(7.2);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(`${bIdx + 1}. ${b.noBatch || '-'}`, 11, yLine);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      const s = (b.boxAwal || '').trim() || '-';
      const e = (b.boxAkhir || '').trim() || '-';
      doc.text(`Box ${s} - ${e}`, 90, yLine, { align: 'right' });
    });
  } else {
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text('NO. BATCH:', 11, 93.5);

    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(record.noBatch || '-', 32, 93.5);

    doc.setFontSize(6.5);
    doc.setTextColor(0, 0, 0);
    doc.text('RENTANG NO. BOX', 11, 99);

    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    const boxStart = record.boxAwal || record.batchAwal || '-';
    const boxEnd = record.boxAkhir || record.batchAkhir || '-';
    doc.text(`Box: ${boxStart}`, 11, 104);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text('s/d', 50, 104, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(`Box: ${boxEnd}`, 90, 104, { align: 'right' });
  }

  // Keterangan if exists
  if (record.keterangan) {
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(0, 0, 0);
    doc.text(`Catatan: ${record.keterangan}`, 11, 108);
  }

  // 6. Barcode Code 128 (y: 110 to 138)
  doc.setDrawColor(148, 163, 184);
  doc.setLineDashPattern([1.5, 1.5], 0);
  doc.line(8, 109.5, 92, 109.5);
  doc.setLineDashPattern([], 0); // reset dash

  const { valid, modules } = encodeCode128B(record.barcodeNumber);
  if (valid && modules.length > 0) {
    const barcodeStartX = 11;
    const barcodeWidth = 78; // 78mm width
    const barUnitWidth = barcodeWidth / modules.length;
    const barcodeHeight = 17; // 17mm tall
    const barcodeStartY = 113;

    doc.setFillColor(0, 0, 0);

    let currentBarStart: number | null = null;
    for (let m = 0; m < modules.length; m++) {
      if (modules[m]) {
        if (currentBarStart === null) currentBarStart = m;
      } else {
        if (currentBarStart !== null) {
          const x = barcodeStartX + currentBarStart * barUnitWidth;
          const w = (m - currentBarStart) * barUnitWidth;
          doc.rect(x, barcodeStartY, w, barcodeHeight, 'F');
          currentBarStart = null;
        }
      }
    }
    if (currentBarStart !== null) {
      const x = barcodeStartX + currentBarStart * barUnitWidth;
      const w = (modules.length - currentBarStart) * barUnitWidth;
      doc.rect(x, barcodeStartY, w, barcodeHeight, 'F');
    }

    // Barcode human readable text
    doc.setFontSize(9);
    doc.setFont('courier', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(record.barcodeNumber, 50, 136, { align: 'center' });
  }
}

/**
 * Generates and downloads an official A4 Bin Manifest Card (Lembar Muatan Bin)
 * with large Bin QR Code, prominent Bin Code and Item Name visible from afar,
 * Gudang 5 in top right, newest pallet as row No. 1, and no barcode column or signature lines.
 */
/**
 * Generates an official A4 Portrait Bin Manifest Card (Lembar Muatan Bin)
 * Formatted cleanly without black blocking, with centered QR code and standard range notation.
 */
export async function generateBinManifestPdfDoc(
  binCode: string,
  records: PalletRecord[],
  warehouseLabel?: string
): Promise<jsPDF> {
  // A4 Portrait (210mm wide x 297mm tall)
  // Formatted so the manifest is placed strictly on the top 1/2 of the A4 page (~115-120mm height)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4' // 210 x 297 mm
  });

  const pageWidth = 210;
  const margin = 8;
  const contentWidth = pageWidth - margin * 2; // 194mm

  const targetBin = (binCode || '').trim();
  const binOnlyRecords = records.filter((r) => matchesBinCode(r.lokasiBin, targetBin, true));
  const resolvedWhLabel =
    warehouseLabel?.trim().toUpperCase() ||
    resolveBinWarehouseDisplayLabel(targetBin, DEFAULT_MASTER_WAREHOUSES, binOnlyRecords);

  // Khusus lokasi Rak SJA 3: gunakan format label 1/2 A4 Landscape (A5 Landscape: 210 x 148.5 mm)
  if (isSja3RackLabelTarget(targetBin, resolvedWhLabel)) {
    return buildSja3RackLabelPdfDoc(targetBin, binOnlyRecords, resolvedWhLabel);
  }

  // Separate active records from picked (OUT) records
  const activeRecords: PalletRecord[] = [];
  const pickedRecords: PalletRecord[] = [];

  binOnlyRecords.forEach((r) => {
    if (r.status === 'OUT') {
      pickedRecords.push(r);
    } else {
      activeRecords.push(r);
    }
  });

  // Sort active records: newest input at No. 1, earliest input at the bottom (slot 8)
  const sortedActiveRecords = sortBinRecordsByLoadingOrder(activeRecords);

  // Picked records sorted newest pick first
  pickedRecords.sort((a, b) => {
    const timeA = a.tanggalPengambilan ? new Date(a.tanggalPengambilan).getTime() : 0;
    const timeB = b.tanggalPengambilan ? new Date(b.tanggalPengambilan).getTime() : 0;
    return timeB - timeA;
  });

  // Extract unique item names from active records in this Bin (or fallback to all in this Bin)
  const dominantItemName =
    Array.from(
      new Set(
        (activeRecords.length > 0 ? activeRecords : binOnlyRecords)
          .map((r) => r.namaBarang)
          .filter(Boolean)
      )
    ).join(' / ') || '-';

  const uniqueActivePallets = new Set(activeRecords.map((r) => r.nomorPallet || r.id)).size;
  const totalActiveQty = activeRecords.reduce((sum, r) => sum + (Number(r.qtyPallet) || 0), 0);

  // 1. Header Box (40mm height, maximized clean white card with crisp border)
  const headerHeight = 40;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42); // slate-900 outline
  doc.setLineWidth(0.8);
  doc.roundedRect(margin, margin, contentWidth, headerHeight, 1.5, 1.5, 'FD');

  // Top right: Warehouse badge (large & bold, auto-sized to prevent clipping longer labels)
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  const measuredBadgeWidth = doc.getTextWidth(resolvedWhLabel);
  const badgeWidth = Math.max(32, Math.min(72, Math.ceil(measuredBadgeWidth + 6)));
  const badgeX = pageWidth - margin - badgeWidth - 3;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.roundedRect(badgeX, margin + 3.5, badgeWidth, 7.5, 1, 1, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.text(resolvedWhLabel, badgeX + badgeWidth / 2, margin + 8.6, { align: 'center' });

  // Large QR Code centered in its box (22mm x 22mm inside 32mm x 26mm box)
  const qrBoxWidth = 32;
  const qrBoxHeight = 26;
  const qrBoxX = pageWidth - margin - qrBoxWidth - 3;
  const qrBoxY = margin + 12;
  const qrSize = 22; // 22 x 22 mm
  const qrX = qrBoxX + (qrBoxWidth - qrSize) / 2;
  const qrY = qrBoxY + (qrBoxHeight - qrSize) / 2;

  const binScanUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?bin=${encodeURIComponent(binCode)}`
      : `?bin=${binCode}`;

  try {
    const qrDataUrl = await QRCode.toDataURL(binScanUrl, {
      margin: 0,
      width: 280,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    });
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.roundedRect(qrBoxX, qrBoxY, qrBoxWidth, qrBoxHeight, 1, 1, 'FD');
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
  } catch (err) {
    console.error('Failed to generate QR in PDF', err);
  }

  // Left Header Text: ENLARGED EXTRA BOLD LOKASI BIN (up to 26pt, auto-fit before badge) & NAMA BARANG (16pt)
  const normalizedBinDisplay = (normalizeBinCode(binCode) || binCode).toUpperCase();
  const binPrefixText = 'LOKASI BIN: ';
  const binHeaderText = `${binPrefixText}${normalizedBinDisplay}`;
  const maxBinHeaderWidth = Math.min(badgeX, qrBoxX) - (margin + 6) - 4;
  let binFontSize = 26;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(binFontSize);
  while (binFontSize > 16 && doc.getTextWidth(binHeaderText) > maxBinHeaderWidth) {
    binFontSize -= 1;
    doc.setFontSize(binFontSize);
  }
  doc.setTextColor(0, 0, 0);
  doc.text(binPrefixText, margin + 6, margin + 17);
  const binPrefixWidth = doc.getTextWidth(binPrefixText);
  doc.setTextColor(29, 78, 216); // blue-700 for Lokasi Bin code (e.g. 5A.01)
  doc.text(normalizedBinDisplay, margin + 6 + binPrefixWidth, margin + 17);

  doc.setTextColor(29, 78, 216); // blue-700 for top Nama Item
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  const splitItemName = doc.splitTextToSize(dominantItemName.toUpperCase(), contentWidth - 48);
  doc.text(splitItemName, margin + 6, margin + 28);

  // 2. Summary Metrics Bar (Enlarged to 8.5mm, 9pt font)
  let currentY = margin + headerHeight + 3;
  const metricsHeight = 8.5;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.4);
  doc.rect(margin, currentY, contentWidth, metricsHeight, 'FD');

  doc.setTextColor(0, 0, 0);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text(`Total Pallet: ${uniqueActivePallets} Pallet`, margin + 5, currentY + 5.8);

  const totalMuatanLabel = 'Total Muatan: ';
  doc.setTextColor(0, 0, 0);
  doc.text(totalMuatanLabel, margin + 46, currentY + 5.8);
  const totalMuatanLabelWidth = doc.getTextWidth(totalMuatanLabel);
  doc.setTextColor(29, 78, 216); // blue-700 for Qty Box summary
  doc.text(
    `${totalActiveQty.toLocaleString('id-ID')} Box`,
    margin + 46 + totalMuatanLabelWidth,
    currentY + 5.8
  );

  doc.setTextColor(0, 0, 0);
  doc.text(`Item Aktif: ${sortedActiveRecords.length} Baris`, margin + 98, currentY + 5.8);

  if (pickedRecords.length > 0) {
    doc.setTextColor(0, 0, 0);
    doc.text(`Diambil: ${pickedRecords.length} Pallet`, margin + 138, currentY + 5.8);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(`Waktu Cetak: ${new Date().toLocaleString('id-ID')}`, margin + 138, currentY + 5.8);
  }

  currentY += metricsHeight + 3;

  // 3. Table Headers (Enlarged to 8mm, 8.5pt font, with clear column dividers & generous spacing)
  const thHeight = 8;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(margin, currentY, contentWidth, thHeight, 'FD');

  // Column boundaries:
  // Margin = 8
  // Col 1 (No): 8 -> 16 (width 8mm, center 12)
  // Col 2 (No Pallet): 16 -> 34 (width 18mm, text 18)
  // Col 3 (Kode Item): 34 -> 76 (width 42mm, text 36, ends at ~66 -> 10mm space before line at 76)
  // Col 4 (Nama Barang): 76 -> 124 (width 48mm, text 79)
  // Col 5 (Qty): 124 -> 140 (width 16mm, text 126)
  // Col 6 (No. Batch): 140 -> 156 (width 16mm, text 142)
  // Col 7 (No. Box): 156 -> 202 (width 46mm, center 179)
  const colDividers = [16, 34, 76, 124, 140, 156];

  // Draw vertical dividers in table header
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  colDividers.forEach((x) => {
    doc.line(x, currentY, x, currentY + thHeight);
  });

  doc.setTextColor(15, 23, 42); // Solid black text
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');

  doc.text('No', 12, currentY + 5.5, { align: 'center' });
  doc.text('No Pallet', 18, currentY + 5.5);
  doc.text('Kode Item', 36, currentY + 5.5);
  doc.text('Nama Barang', 79, currentY + 5.5);
  doc.text('Qty', 126, currentY + 5.5);
  doc.text('No. Batch', 142, currentY + 5.5);
  doc.text('No. Box (Awal - Akhir)', 179, currentY + 5.5, { align: 'center' });

  currentY += thHeight;

  // 4. Rows (Enlarged height 8mm, 8.5pt font, with crisp vertical dividers between all columns)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const rowHeight = 8;

  if (sortedActiveRecords.length === 0) {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, currentY, contentWidth, 12, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, currentY, contentWidth, 12, 'S');
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Semua pallet di Bin ${binCode} telah selesai diambil (Outbound).`,
      margin + 45,
      currentY + 7.5
    );
    currentY += 12;
  } else {
    sortedActiveRecords.forEach((r, i) => {
      // In case of extra items, add page
      if (currentY > 275) {
        doc.addPage('a4', 'portrait');
        currentY = margin + 4;
      }

      const rowBg = i % 2 === 0 ? 255 : 248;
      doc.setFillColor(rowBg, rowBg, rowBg);
      doc.rect(margin, currentY, contentWidth, rowHeight, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, currentY, contentWidth, rowHeight, 'S');

      // Draw subtle vertical column divider lines in each row
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      colDividers.forEach((x) => {
        doc.line(x, currentY, x, currentY + rowHeight);
      });

      // Col 1: No
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(8.5);
      doc.text(String(i + 1), 12, currentY + 5.3, { align: 'center' });

      // Col 2: No Pallet
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(r.nomorPallet || '-', 18, currentY + 5.3);

      // Col 3: Kode Item (solid black, starts at 36, clear gap before divider at 76)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(0, 0, 0);
      doc.text(r.kodeItem || '-', 36, currentY + 5.3);

      // Col 4: Nama Barang (Starts at 79 after vertical divider line at 76)
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(0, 0, 0);
      const name = r.namaBarang.length > 28 ? r.namaBarang.substring(0, 26) + '...' : r.namaBarang;
      doc.text(name, 79, currentY + 5.3);

      // Col 5: Qty
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(`${r.qtyPallet} ${r.unit}`, 126, currentY + 5.3);

      // Col 6: No. Batch (solid black)
      doc.setTextColor(0, 0, 0);
      const binBatches = getPalletBatches(r);
      if (binBatches.length > 1) {
        doc.setFontSize(7);
        binBatches.slice(0, 2).forEach((b, bIdx) => {
          doc.text(b.noBatch || '-', 142, currentY + 3.4 + bIdx * 3.3);
        });
      } else {
        doc.setFontSize(8.5);
        doc.text(r.noBatch || '-', 142, currentY + 5.3);
      }

      // Col 7: No. Box (Awal - Akhir) - Centered at 179
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      if (binBatches.length > 1) {
        doc.setFontSize(7.5);
        binBatches.slice(0, 2).forEach((b, bIdx) => {
          const s = (b.boxAwal || '').trim();
          const e = (b.boxAkhir || '').trim();
          const txt = s && e ? `${s} - ${e}` : s || e || '-';
          doc.text(txt, 179, currentY + 3.4 + bIdx * 3.3, { align: 'center' });
        });
      } else {
        doc.setFontSize(8.5);
        doc.text(formatPalletBoxRanges(r), 179, currentY + 5.3, { align: 'center' });
      }

      currentY += rowHeight;
    });
  }

  // 5. RIWAYAT PALLET YANG TELAH DIAMBIL (OUTBOUND)
  if (pickedRecords.length > 0) {
    currentY += 4;

    // Check page overflow
    if (currentY > 250) {
      doc.addPage('a4', 'portrait');
      currentY = margin + 4;
    }

    // Section Header Banner
    const historyHeaderHeight = 7.5;
    doc.setFillColor(241, 245, 249); // slate-100
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.5);
    doc.rect(margin, currentY, contentWidth, historyHeaderHeight, 'FD');

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `RIWAYAT PALLET YANG DIAMBIL DARI BIN ${binCode.toUpperCase()} (${pickedRecords.length} PALLET)`,
      margin + 4,
      currentY + 5.2
    );

    currentY += historyHeaderHeight;

    // Table Header for Taken Items
    const thHistHeight = 7;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.4);
    doc.rect(margin, currentY, contentWidth, thHistHeight, 'FD');

    // Dividers: Margin: 8 -> 202 (Width 194)
    const histDividers = [16, 34, 72, 116, 130, 156, 178];
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    histDividers.forEach((x) => {
      doc.line(x, currentY, x, currentY + thHistHeight);
    });

    doc.setTextColor(51, 65, 85);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.text('No', 12, currentY + 4.8, { align: 'center' });
    doc.text('No Pallet', 18, currentY + 4.8);
    doc.text('Kode Item', 36, currentY + 4.8);
    doc.text('Nama Barang', 74, currentY + 4.8);
    doc.text('Qty', 119, currentY + 4.8);
    doc.text('Batch / Box', 132, currentY + 4.8);
    doc.text('Tujuan', 158, currentY + 4.8);
    doc.text('Tgl Pengambilan', 180, currentY + 4.8);

    currentY += thHistHeight;

    // Rows of Taken Pallets
    const histRowHeight = 6.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);

    pickedRecords.forEach((r, i) => {
      if (currentY > 278) {
        doc.addPage('a4', 'portrait');
        currentY = margin + 4;
      }

      const rowBg = i % 2 === 0 ? 255 : 250;
      doc.setFillColor(rowBg, rowBg, rowBg);
      doc.rect(margin, currentY, contentWidth, histRowHeight, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, currentY, contentWidth, histRowHeight, 'S');

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      histDividers.forEach((x) => {
        doc.line(x, currentY, x, currentY + histRowHeight);
      });

      // No
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(String(i + 1), 12, currentY + 4.5, { align: 'center' });

      // No Pallet
      doc.setTextColor(0, 0, 0);
      doc.text(r.nomorPallet || '-', 18, currentY + 4.5);

      // Kode Item
      doc.setTextColor(0, 0, 0);
      doc.text(r.kodeItem || '-', 36, currentY + 4.5);

      // Nama Barang
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      const name = r.namaBarang.length > 24 ? r.namaBarang.substring(0, 22) + '...' : r.namaBarang;
      doc.text(name, 74, currentY + 4.5);

      // Qty
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(`${r.qtyPallet} ${r.unit}`, 119, currentY + 4.5);

      // Batch & Box
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      const batchBoxCompact = doc.splitTextToSize(
        `${formatPalletBatchNumbers(r)} (${formatPalletBoxRanges(r)})`,
        24
      )[0] || '-';
      doc.text(batchBoxCompact, 132, currentY + 4.5);

      // Tujuan
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(r.tujuanPengambilan || '-', 158, currentY + 4.5);

      // Tanggal Pengambilan
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      let dateDisplay = '-';
      if (r.tanggalPengambilan) {
        try {
          const d = new Date(r.tanggalPengambilan);
          dateDisplay = `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1)
            .toString()
            .padStart(2, '0')} ${d.getHours().toString().padStart(2, '0')}:${d
            .getMinutes()
            .toString()
            .padStart(2, '0')}`;
        } catch {
          dateDisplay = r.tanggalPengambilan;
        }
      }
      doc.text(dateDisplay, 180, currentY + 4.5);

      currentY += histRowHeight;
    });
  }

  return doc;
}

export async function buildSja3RackLabelPdfDoc(
  binCode: string,
  binOnlyRecords: PalletRecord[],
  resolvedWhLabel: string
): Promise<jsPDF> {
  // 1/2 ukuran kertas A4 Landscape = A5 Landscape (210mm lebar x 148.5mm tinggi)
  // Selalu 1 halaman & 1 QR Code saja (skala header/baris otomatis bila baris > 7)
  const pageWidth = 210;
  const pageHeight = 148.5;
  const margin = 6;
  const contentWidth = pageWidth - margin * 2; // 198mm
  const cardTop = margin;
  const cardBottom = pageHeight - margin; // 142.5mm
  const cardHeight = cardBottom - cardTop; // 136.5mm

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [pageWidth, pageHeight]
  });

  const displayLoc = normalizeBinCode(binCode) || binCode.trim();
  const activeRecords = sortBinRecordsByLoadingOrder(
    binOnlyRecords.filter((r) => r.status !== 'OUT')
  );
  const uniqueActivePallets = new Set(activeRecords.map((r) => r.nomorPallet || r.id)).size;
  const totalActiveQty = activeRecords.reduce((sum, r) => sum + (Number(r.qtyPallet) || 0), 0);
  const unitSet = Array.from(
    new Set(activeRecords.map((r) => (r.unit || 'Box').trim()).filter(Boolean))
  );
  const qtyUnitLabel = unitSet.length === 1 ? unitSet[0] : unitSet.length > 1 ? 'Unit' : 'Box';

  const rowCount = activeRecords.length;
  const isDense = rowCount >= 14;
  const isCompact = rowCount > 7 && !isDense;

  // Generate single QR code data URL
  const binScanUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?bin=${encodeURIComponent(displayLoc)}`
      : `?bin=${encodeURIComponent(displayLoc)}`;

  let qrDataUrl: string | null = null;
  try {
    qrDataUrl = await QRCode.toDataURL(binScanUrl, {
      margin: 1,
      width: 360,
      color: { dark: '#0f172a', light: '#ffffff' }
    });
  } catch (err) {
    console.error('Failed to generate SJA 3 QR in PDF', err);
  }

  // Adaptive vertical geometry so everything ALWAYS fits on 1 page with 1 QR code
  const colDividers = [17, 99, 133, 171];
  const headerH = isDense ? 26 : isCompact ? 30 : 44;
  const thY = cardTop + headerH;
  const thH = isDense ? 6.5 : isCompact ? 7 : 9;
  const footerH = isDense ? 7 : isCompact ? 7.5 : 9.5;
  const footerY = cardBottom - footerH;
  const tableBodyStartY = thY + thH;
  const maxBodyHeight = footerY - tableBodyStartY;

  // Outer card border
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.8);
  doc.roundedRect(margin, cardTop, contentWidth, cardHeight, 2, 2, 'FD');

  // Single QR Code on the right side
  const qrBoxSize = isDense ? 21 : isCompact ? 24 : 36;
  const qrBoxX = pageWidth - margin - 4.5 - qrBoxSize;
  const qrBoxY = cardTop + (headerH - qrBoxSize) / 2;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.roundedRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 1.5, 1.5, 'FD');
  if (qrDataUrl) {
    const pad = isDense ? 1.1 : isCompact ? 1.3 : 1.8;
    doc.addImage(qrDataUrl, 'PNG', qrBoxX + pad, qrBoxY + pad, qrBoxSize - pad * 2, qrBoxSize - pad * 2);
  }

  // Small tag above location code
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isDense ? 7 : isCompact ? 7.5 : 8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`LOKASI RAK  ·  ${resolvedWhLabel}`, margin + 6, cardTop + (isDense ? 6.8 : isCompact ? 8 : 10));

  // Huge bold location code (exact casing, e.g. A.1a)
  const maxLocWidth = qrBoxX - (margin + 6) - 6;
  let locFontSize = isDense ? 52 : isCompact ? 62 : 84;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(locFontSize);
  while (locFontSize > 28 && doc.getTextWidth(displayLoc) > maxLocWidth) {
    locFontSize -= 2;
    doc.setFontSize(locFontSize);
  }
  doc.setTextColor(0, 0, 0);
  doc.text(displayLoc, margin + 6, cardTop + (isDense ? 22 : isCompact ? 25.5 : 37));

  // Table header strip
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.rect(margin, thY, contentWidth, thH, 'FD');

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  colDividers.forEach((x) => {
    doc.line(x, thY, x, thY + thH);
  });

  const thTextY = thY + thH / 2 + 1.2;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isDense ? 7.8 : isCompact ? 8.2 : 9);
  doc.text('No', 11.5, thTextY, { align: 'center' });
  doc.text('Nama Produk', 20, thTextY);
  doc.text('Nomor Pallet', 116, thTextY, { align: 'center' });
  doc.text('No. Batch', 152, thTextY, { align: 'center' });
  doc.text('Qty / Pallet', 201, thTextY, { align: 'right' });

  // Footer summary bar
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(margin, footerY, contentWidth, footerH, 'FD');

  const footerTextY = footerY + footerH / 2 + 1.1;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isDense ? 7.5 : isCompact ? 8 : 8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Total Pallet: ${uniqueActivePallets} Pallet    |    Total Qty: ${totalActiveQty.toLocaleString('id-ID')} ${qtyUnitLabel}`,
    margin + 5,
    footerTextY
  );

  const now = new Date();
  const printTs = `${now.toLocaleDateString('id-ID')} ${now.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isDense ? 7 : isCompact ? 7.5 : 8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Dicetak: ${printTs}`, pageWidth - margin - 5, footerTextY, { align: 'right' });

  // Empty slot: render 7 crisp blank writable rows
  const defaultRowH = 10.5;
  if (rowCount === 0) {
    let y = tableBodyStartY;
    for (let i = 0; i < 7; i++) {
      const h = i === 6 ? footerY - y : defaultRowH;
      doc.setFillColor(i % 2 === 0 ? 255 : 250, i % 2 === 0 ? 255 : 250, i % 2 === 0 ? 255 : 250);
      doc.rect(margin, y, contentWidth, h, 'F');
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.line(margin, y + h, pageWidth - margin, y + h);
      colDividers.forEach((x) => doc.line(x, y, x, y + h));

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(148, 163, 184);
      doc.text(String(i + 1), 11.5, y + h / 2 + 1.2, { align: 'center' });
      y += h;
    }
    return doc;
  }

  // Collapse multi-batch entries onto 1 line when very dense so every row stays readable on 1 sheet
  const collapseBatchesInline = rowCount >= 16;

  interface PreparedRow {
    no: string;
    nameLines: string[];
    palletNo: string;
    batchLines: string[];
    qtyLines: string[];
    desiredH: number;
    maxLines: number;
  }

  const baseNameFont = isDense ? 7.0 : isCompact ? 7.8 : 8.8;
  const baseBatchFont = isDense ? 6.5 : isCompact ? 7.2 : 8.5;
  const baseQtyFont = isDense ? 6.8 : isCompact ? 7.5 : 9.0;

  const preparedRows: PreparedRow[] = activeRecords.map((r, i) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(baseNameFont);
    const nameLines = doc.splitTextToSize((r.namaBarang || '-').trim(), 76).slice(0, isDense ? 1 : 2);

    const batches = getPalletBatches(r);
    const unit = r.unit || 'Box';
    let batchLines: string[];
    let qtyLines: string[];

    if (batches.length > 1 && collapseBatchesInline) {
      batchLines = [
        batches.map((b) => (b.noBatch || '-').trim()).join(', ')
      ];
      qtyLines = [`${Number(r.qtyPallet || 0).toLocaleString('id-ID')} ${unit}`];
    } else {
      batchLines = batches.length > 0 ? batches.map((b) => (b.noBatch || '-').trim()) : ['-'];
      qtyLines =
        batches.length > 1
          ? batches.map((b) => `${Number(b.qtyBox || 0).toLocaleString('id-ID')} ${unit}`)
          : [`${Number(r.qtyPallet || 0).toLocaleString('id-ID')} ${unit}`];
    }

    const maxLines = Math.max(1, nameLines.length, batchLines.length, qtyLines.length);
    const desiredH =
      rowCount <= 7
        ? Math.max(defaultRowH, maxLines * 4.4 + 4)
        : Math.max(isDense ? 4.4 : 6.0, maxLines * (isDense ? 2.5 : 2.9) + (isDense ? 1.8 : 2.4));

    return {
      no: String(i + 1),
      nameLines,
      palletNo: r.nomorPallet || '-',
      batchLines,
      qtyLines,
      desiredH,
      maxLines
    };
  });

  // Scale row heights smoothly so ALL rows fit exactly inside maxBodyHeight on 1 single page
  const totalDesiredH = preparedRows.reduce((s, r) => s + r.desiredH, 0);
  const scaleY = totalDesiredH > maxBodyHeight ? maxBodyHeight / totalDesiredH : 1;
  const rowHeights = preparedRows.map((r) => r.desiredH * scaleY);
  const actualRowsTotalH = rowHeights.reduce((s, h) => s + h, 0);

  // If fewer than 7 rows total, pad remaining space up to footer with blank writable rows
  const extraBlankCount = rowCount < 7 ? 7 - rowCount : 0;
  const fontScale = scaleY < 1 ? Math.max(0.76, Math.sqrt(scaleY)) : 1;

  let y = tableBodyStartY;
  preparedRows.forEach((row, rIdx) => {
    const isLastDataRowWithoutBlank = extraBlankCount === 0 && rIdx === preparedRows.length - 1;
    const h = isLastDataRowWithoutBlank ? footerY - y : rowHeights[rIdx];
    const rowBg = rIdx % 2 === 0 ? 255 : 248;
    doc.setFillColor(rowBg, rowBg, rIdx % 2 === 0 ? 255 : 252);
    doc.rect(margin, y, contentWidth, h, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.28);
    doc.line(margin, y + h, pageWidth - margin, y + h);
    colDividers.forEach((x) => doc.line(x, y, x, y + h));

    const effectiveNameFont = Math.max(5.8, baseNameFont * fontScale);
    const effectiveNoFont = Math.max(5.8, (isDense ? 7.2 : isCompact ? 7.8 : 9) * fontScale);
    const effectivePalletFont = Math.max(6.0, (isDense ? 7.5 : isCompact ? 8.2 : 9.5) * fontScale);
    const effectiveBatchFont = Math.max(
      5.2,
      (row.batchLines.length > 2 ? baseBatchFont * 0.88 : baseBatchFont) * fontScale
    );
    const effectiveQtyFont = Math.max(
      5.4,
      (row.qtyLines.length > 2 ? baseQtyFont * 0.88 : baseQtyFont) * fontScale
    );

    const centerY = y + h / 2 + effectiveNameFont * 0.13;

    // No
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(effectiveNoFont);
    doc.setTextColor(15, 23, 42);
    doc.text(row.no, 11.5, centerY, { align: 'center' });

    // Nama Produk
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(effectiveNameFont);
    doc.setTextColor(0, 0, 0);
    const nStep = Math.min(4.1, (h - 1.2) / Math.max(1, row.nameLines.length));
    const nStartY =
      row.nameLines.length === 1
        ? centerY
        : y + (h - (row.nameLines.length - 1) * nStep) / 2 + effectiveNameFont * 0.13;
    row.nameLines.forEach((line, li) => {
      doc.text(line, 20, nStartY + li * nStep);
    });

    // Nomor Pallet
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(effectivePalletFont);
    doc.setTextColor(15, 23, 42);
    doc.text(row.palletNo, 116, centerY, { align: 'center' });

    // No. Batch (cleanly fitted within row height)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(effectiveBatchFont);
    doc.setTextColor(0, 0, 0);
    const bStep = Math.min(3.8, (h - 0.8) / Math.max(1, row.batchLines.length));
    const bStartY =
      row.batchLines.length === 1
        ? centerY
        : y + (h - (row.batchLines.length - 1) * bStep) / 2 + effectiveBatchFont * 0.13;
    row.batchLines.forEach((bText, bi) => {
      const fitted = doc.splitTextToSize(bText, 35)[0] || bText;
      doc.text(fitted, 152, bStartY + bi * bStep, { align: 'center' });
    });

    // Qty / Pallet (cleanly fitted within row height)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(effectiveQtyFont);
    doc.setTextColor(15, 23, 42);
    const qStep = Math.min(3.8, (h - 0.8) / Math.max(1, row.qtyLines.length));
    const qStartY =
      row.qtyLines.length === 1
        ? centerY
        : y + (h - (row.qtyLines.length - 1) * qStep) / 2 + effectiveQtyFont * 0.13;
    row.qtyLines.forEach((qText, qi) => {
      doc.text(qText, 201, qStartY + qi * qStep, { align: 'right' });
    });

    y += h;
  });

  // Pad empty writable rows only when rowCount < 7
  if (extraBlankCount > 0 && actualRowsTotalH < maxBodyHeight - 2) {
    const remainingH = footerY - y;
    const blankH = remainingH / extraBlankCount;
    for (let i = 0; i < extraBlankCount; i++) {
      const h = i === extraBlankCount - 1 ? footerY - y : blankH;
      doc.setFillColor(255, 255, 255);
      doc.rect(margin, y, contentWidth, h, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.line(margin, y + h, pageWidth - margin, y + h);
      colDividers.forEach((x) => doc.line(x, y, x, y + h));

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      doc.text(String(rowCount + i + 1), 11.5, y + h / 2 + 1.2, { align: 'center' });
      y += h;
    }
  }

  return doc;
}

/**
 * Downloads the official Bin Manifest PDF file.
 */
export async function downloadBinManifestPdf(
  binCode: string,
  records: PalletRecord[],
  filename?: string,
  warehouseLabel?: string
): Promise<void> {
  const doc = await generateBinManifestPdfDoc(binCode, records, warehouseLabel);
  const safeCode = (normalizeBinCode(binCode) || binCode).replace(/\./g, '_');
  const isSja3 = isSja3RackLabelTarget(binCode, warehouseLabel);
  const outputName =
    filename ||
    (isSja3 ? `Label_Lokasi_SJA3_${safeCode}.pdf` : `Kartu_Muatan_Bin_${safeCode}.pdf`);
  doc.save(outputName);
}

/**
 * Opens the official Bin Manifest PDF directly in a new browser tab.
 */
export async function openBinManifestPdfInNewTab(
  binCode: string,
  records: PalletRecord[],
  enableAutoPrint = false,
  warehouseLabel?: string
): Promise<string> {
  const doc = await generateBinManifestPdfDoc(binCode, records, warehouseLabel);
  if (enableAutoPrint) {
    doc.autoPrint();
  }
  const blobUrl = URL.createObjectURL(doc.output('blob'));
  const link = document.createElement('a');
  link.href = blobUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return blobUrl;
}




