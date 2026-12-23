export interface MasterItem {
  id: string;
  kodeItem: string;
  namaBarang: string;
  satuan: string;
  defaultQty?: number;
  beratPerBoxKg?: number; // Default 30 Kg per box
  kategori?: string;
}

export interface MasterRoute {
  id: string;
  kodeLokasi: string; // e.g. 'SJA Semarang', 'SJA Sukodono', 'SJA Sepanjang', 'SJA Karawang'
  namaLokasi: string; // e.g. 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SEMARANG'
  alamat: string;
  tipe?: 'DARI' | 'TUJUAN' | 'KEDUA';
  tarifDefault?: number; // Tarif pengiriman standar untuk rute ini (Rp)
  ppnPersen?: number; // PPN standar untuk rute ini (default: 11%)
}

export interface MasterVendor {
  id: string;
  namaVendor: string;
  kontak?: string;
  tarifDefault?: number;
  ppnPersen?: number;
  keterangan?: string;
}

// Model Tujuan & Tarif (Multi-Vendor & Asal-Tujuan Bolak-Balik Fleksibel)
export interface MasterRouteTariff {
  id: string;
  ruteAwal: string; // Lokasi Asal
  ruteTujuan: string; // Lokasi Tujuan
  alamatTujuan?: string;
  vendor: string; // Nama Vendor Armada
  tarif: number; // Tarif Pengiriman (Rp)
  ppnPersen: number; // PPN % (default: 11)
  keterangan?: string;
}

// Master Blacklist (Nopol, Driver, Vendor, atau Pallet bermasalah)
export interface BlacklistRecord {
  id: string;
  tipe: 'NOPOL' | 'DRIVER' | 'VENDOR' | 'PALLET';
  identifier: string; // Contoh: Nopol B 9999 XYZ atau Nama Driver
  alasan: string;
  tanggal: string;
  status: 'ACTIVE' | 'RESOLVED';
}

// User Management (Pengguna & Hak Akses Gudang)
export interface WarehouseUser {
  id: string;
  nama: string;
  username: string;
  role: 'Super Admin' | 'Warehouse Admin' | 'Operator Lapangan' | 'Supervisor';
  status: 'Aktif' | 'Nonaktif';
}

// Master Gudang & Sub-Location (User Management -> Tab Gudang)
export type WarehouseLocationGroup = 'SJA 3' | 'Gd. 137' | 'Gd. KRIAN';

export const WAREHOUSE_LOCATION_GROUPS: WarehouseLocationGroup[] = [
  'SJA 3',
  'Gd. 137',
  'Gd. KRIAN'
];

export interface RackLevelConfig {
  level: number; // 1, 2, 3, 4, ...
  maxPallets: number; // Maksimal pallet pada tingkatan ini (contoh: 7)
  heightLabel?: string; // Pengaturan keterangan ketinggian (contoh: '1.8 m' / '180 cm')
}

export interface RackDefinition {
  code: string; // Contoh: 'A', 'B', 'C', ..., 'I', 'R'
  rowCount: number; // Jumlah baris huruf (contoh: 10 -> a..j)
  levels: RackLevelConfig[]; // Daftar tingkatan rak (bisa berbeda tiap rak)
  keterangan?: string;
}

export const DEFAULT_SJA3_RACK_CODES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'R'] as const;

export function createDefaultRackDefinition(
  code: string,
  levelCount: number = 4,
  rowCount: number = 10,
  defaultMaxPallets: number = 7
): RackDefinition {
  return {
    code: code.trim().toUpperCase(),
    rowCount: Math.max(1, Math.min(52, Math.floor(rowCount) || 10)),
    levels: Array.from({ length: Math.max(1, Math.min(20, Math.floor(levelCount) || 4)) }, (_, idx) => ({
      level: idx + 1,
      maxPallets: Math.max(1, Math.min(100, Math.floor(defaultMaxPallets) || 7)),
      heightLabel: ''
    }))
  };
}

export const DEFAULT_SJA3_RACK_DEFINITIONS: RackDefinition[] = DEFAULT_SJA3_RACK_CODES.map((code) =>
  createDefaultRackDefinition(code, 4, 10, 7)
);

export interface MasterWarehouse {
  id: string;
  locationGroup: WarehouseLocationGroup;
  kodeGudang: string; // e.g. 'GD-05', 'GD-06'
  namaGudang: string; // Sub Location, e.g. 'Gudang 05', 'Gudang 06'
  subtitle?: string;
  status: 'ACTIVE' | 'MAINTENANCE';
  storageMode?: 'bin' | 'rack'; // 'rack' khusus struktur Rak multi-tingkat (mis: SJA 3), default 'bin'
  rackDefinitions?: RackDefinition[]; // Konfigurasi Rak A, B, ..., I, R untuk mode 'rack'
  rackLeftPrefix?: string; // e.g. '5A', '6A'
  rackRightPrefix?: string; // e.g. '5B', '6B'
  leftSlotCount?: number; // default 50
  rightSlotCount?: number; // default 50
  rightPrimaryCount?: number; // default 6
  leftMaxPalletsPerBin?: number; // Maksimal isi pallet per 1 Bin sisi kiri (default 8)
  rightMaxPalletsPerBin?: number; // Maksimal isi pallet per 1 Bin sisi kanan (default 6)
  binCapacityOverrides?: Record<string, number>; // Aturan khusus kapasitas pallet per nomor Bin/Rak, mis: { '5A.1': 10, 'A.1a': 8 }
  binSecondFloorEnabled?: Record<string, boolean>; // Aturan centang per-Bin untuk lokasi Lantai 2 (a & b), mis: { '5A.1': true } -> 5A.01a & 5A.01b
  keterangan?: string;
}

export interface SuratJalanItemLine {
  kodeItem: string;
  namaBarang: string;
  detailBarang: string;
  qtyBox: number;
  beratPerBoxKg: number;
  totalKg: number;
  isManualTotalKg?: boolean;
  nomorPalletList?: string[];
  noBatchList?: string[];
}

export interface SuratJalanRecord {
  id: string;
  noSuratJalan: string; // e.g. 'FGW/26/XI/032'
  noDokumen: string; // 'F/SCM/01.08'
  revNo: string; // '05'
  halaman: string; // '1/1'
  berlakuTanggal: string; // '10/10/2026'
  tanggal: string; // 'YYYY-MM-DD'
  tanggalPengambilanFormatted: string; // e.g. '11/11/2026'
  tglJamCetakCustom?: string; // Input khusus tanggal & jam cetak (opsional)
  waktuCetakFormatted?: string; // Timestamp cetak yang dicetak di surat jalan
  noPolisi: string;
  noSpp?: string; // No. Surat Perintah Pengiriman
  noPo: string; // default '-'
  noKontainer?: string; // No. Kontainer armada/pengiriman
  noFaktur?: string; // No. Faktur pajak/penjualan
  noInvoice?: string; // No. Invoice tagihan
  ruteDariId: string;
  ruteDariNama: string;
  ruteDariAlamat?: string;
  ruteTujuanId: string;
  ruteTujuanKode: string; // matches pallet destination e.g. 'SJA Semarang'
  ruteTujuanNama: string;
  ruteTujuanAlamat?: string;
  vendorId?: string;
  namaVendorArmada: string;
  tarif?: number;
  ppnPersen?: number;
  tarifTotal?: number;
  namaDriver: string;
  noHpDriver: string;
  palletIds: string[];
  itemsSummary: SuratJalanItemLine[];
  grandTotalBox: number;
  grandTotalKg: number;
  note?: string;
  createdAt: string;
  updatedAt?: string;
  lastUpdateAction?: string;
}

export const PO_SITES = ['SJA Sepanjang', 'SJA Karawang', 'SJA Semarang'] as const;
export type PoSiteName = (typeof PO_SITES)[number];

export type PoRequestStatus = 'OPEN' | 'Outstanding' | 'Completed';

export interface PoRequestRecord {
  id: string;
  noPo: string; // e.g. 'K26001'
  site: PoSiteName;
  bulan: number; // 1 - 12
  tahun: number; // e.g. 2026
  masterItemId?: string;
  kodeItem: string;
  namaBarang: string;
  qtyPermintaan: number;
  satuan: 'Kg' | 'Box';
  manualCompleted?: boolean;
  catatan?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PalletBatchEntry {
  noBatch: string;
  boxAwal: string;
  boxAkhir: string;
  qtyBox?: number;
}

export const PALLET_QC_STATUSES = ['OK', 'BO', 'HOLD'] as const;

export type PalletQcStatus = typeof PALLET_QC_STATUSES[number];

export interface PalletRowInput {
  id: string;
  nomorPallet: string; // Nomor pallet di setiap item (selalu kosong di awal)
  statusQc?: PalletQcStatus; // Status kondisi pallet: default 'OK', pilihan 'OK' | 'BO' | 'HOLD'
  kodeItem: string;
  namaBarang: string;
  qtyPallet: string | number;
  unit: string;
  noBatch: string; // Kolom utama: No. Batch 1
  boxAwal: string; // No. Box Awal Batch 1
  boxAkhir: string; // No. Box Akhir Batch 1
  batchAwal?: string; // kompatibilitas
  batchAkhir?: string; // kompatibilitas
  extraBatches?: PalletBatchEntry[]; // Batch tambahan (Batch ke-2, ke-3, dst) dalam 1 pallet
  keterangan?: string;
}

export interface WarehouseTransferEntry {
  dariGudang: string;
  keGudang: string;
  tanggalOper: string;
  binBaru?: string;
  petugas?: string;
  catatan?: string;
}

export const CANONICAL_WAREHOUSE_LOCATIONS = [
  'Gd Krian',
  'SJA 3 (SJA Sukodono)',
  'Gd 137'
] as const;

export type CanonicalWarehouseLocation = typeof CANONICAL_WAREHOUSE_LOCATIONS[number];

export interface PalletRecord {
  id: string;
  nomorPallet: string;
  barcodeNumber: string;
  batchId: string;
  itemIndex: number;
  kodeItem: string;
  namaBarang: string;
  qtyPallet: number;
  unit: string;
  noBatch: string; // No. Batch (atau gabungan jika multi-batch)
  boxAwal: string; // No. Box Awal
  boxAkhir: string; // No. Box Akhir
  batchAwal?: string; // kompatibilitas
  batchAkhir?: string; // kompatibilitas
  batches?: PalletBatchEntry[]; // Daftar seluruh batch & no box dalam 1 pallet (jika >= 1 batch)
  lokasiBin: string; // 1x input applied to all rows in pallet
  lokasiGudang?: string; // 'Gd Krian' | 'SJA 3 (SJA Sukodono)' | 'Gd 137'
  gudangAsal?: string; // Asal awal stock (mis: 'SJA 3 (SJA Sukodono)')
  pendingBinPlot?: boolean; // true jika pallet baru dioper ke gudang tujuan & menunggu diplot ke nomor Bin
  operHistory?: WarehouseTransferEntry[]; // Riwayat oper gudang (maks. 2x: SJA 3 -> Gd 137/Krian -> SJA 3)
  statusQc?: PalletQcStatus; // Status pallet (OK | BO | HOLD), data lama otomatis dianggap 'OK'
  keterangan?: string;
  submittedAt: string;
  updatedAt?: string; // Timestamp terakhir kali data pallet ini diupdate
  lastUpdateAction?: string; // Keterangan aksi update terakhir (Edit Data, Outbound, Re-order, dll)
  monitorChecked?: boolean; // Status cek di Monitoring Update (false/undefined = Belum Dicek, true = Sudah Dicek)
  monitorCheckedAt?: string; // Timestamp saat pallet ditandai Sudah Dicek di Monitoring Update
  // Outbound / Pengambilan Produk tracking
  status?: 'IN' | 'OUT'; // Defaults to 'IN'
  tujuanPengambilan?: string; // 'SJA Sepanjang' | 'SJA Karawang' | 'SJA Sukodono' | 'SJA Semarang' | 'Gd Krian' | 'Gd 137' | 'SJA 3' | custom
  tanggalPengambilan?: string; // ISO string / formatted date timestamp
  petugasPengambilan?: string;
  suratJalanId?: string; // ID Surat Jalan jika sudah dimuat
  noSuratJalan?: string;
  binOrder?: number; // Custom physical stack/order rank within a Bin (higher comes first at Row No. 1)
}

export const OUTBOUND_DESTINATIONS = [
  'SJA Sepanjang',
  'SJA Karawang',
  'SJA Sukodono',
  'SJA Semarang',
  'Gd Krian',
  'Gd 137',
  'SJA 3',
  'Gd Mergonoto Land'
] as const;

export type OutboundDestination = typeof OUTBOUND_DESTINATIONS[number];

export interface BatchSubmission {
  batchId: string;
  nomorPallet?: string;
  nomorPalletList?: string[];
  lokasiBin: string;
  submittedAt: string;
  items: PalletRecord[];
  totalQty: number;
  itemCount: number;
}

// Satuan default di posisi pertama: 'Box'
export const COMMON_UNITS = [
  'Box',
  'Karton',
  'Pcs',
  'Pallet',
  'Zak',
  'Drum',
  'Roll',
  'Pack',
  'Bal'
];

// Master database barang awal dengan default satuan 'Box' dan berat per box 30 Kg
export const DEFAULT_MASTER_ITEMS: MasterItem[] = [
  { id: 'itm-sic-1', kodeItem: '00J.KPI18.K030706', namaBarang: 'SIC 25 BR (1 X 30 KG)', satuan: 'Box', defaultQty: 15, beratPerBoxKg: 30, kategori: 'Bahan Baku' },
  { id: 'itm-sic-2', kodeItem: '00J.KPI18.K030707', namaBarang: 'SIC 8590 SD (1 X 30 KG)', satuan: 'Box', defaultQty: 15, beratPerBoxKg: 30, kategori: 'Bahan Baku' },
  { id: 'itm-sic-3', kodeItem: '00J.KPI18.K030708', namaBarang: 'SIC 8590 HD (1 X 30 KG)', satuan: 'Box', defaultQty: 15, beratPerBoxKg: 30, kategori: 'Bahan Baku' },
  { id: 'itm-sic-4', kodeItem: '00J.KPI18.K030709', namaBarang: 'SIC 30 BR (1 X 25 KG)', satuan: 'Box', defaultQty: 20, beratPerBoxKg: 25, kategori: 'Bahan Baku' },
  { id: 'itm-sic-5', kodeItem: '00J.KPI10.K0307001XX', namaBarang: 'SIC 01 PC (1 X 30 KG)', satuan: 'Box', defaultQty: 15, beratPerBoxKg: 30, kategori: 'Bahan Baku' },
  { id: 'itm-sic-6', kodeItem: '00J.KPI09.K0307001XX', namaBarang: 'SIC 18 C1 (1 X 30 KG)', satuan: 'Box', defaultQty: 15, beratPerBoxKg: 30, kategori: 'Bahan Baku' },
  { id: 'itm-1', kodeItem: 'KDK-UHT100', namaBarang: 'Susu UHT Full Cream 1000ml', satuan: 'Box', defaultQty: 120, beratPerBoxKg: 12, kategori: 'Minuman' },
  { id: 'itm-2', kodeItem: 'KDK-UHT250', namaBarang: 'Susu UHT Cokelat 250ml', satuan: 'Box', defaultQty: 160, beratPerBoxKg: 10, kategori: 'Minuman' },
  { id: 'itm-3', kodeItem: 'KDK-MGS002', namaBarang: 'Minyak Goreng Sawit Pouch 2L', satuan: 'Box', defaultQty: 80, beratPerBoxKg: 16, kategori: 'Sembako' },
  { id: 'itm-4', kodeItem: 'KDK-MGB001', namaBarang: 'Minyak Goreng Botol 1L', satuan: 'Box', defaultQty: 96, beratPerBoxKg: 12, kategori: 'Sembako' },
  { id: 'itm-5', kodeItem: 'KDK-TPG001', namaBarang: 'Tepung Terigu Serbaguna 1kg', satuan: 'Box', defaultQty: 100, beratPerBoxKg: 25, kategori: 'Bahan Baku' },
  { id: 'itm-6', kodeItem: 'KDK-GLA001', namaBarang: 'Gula Pasir Kristal Putih 1kg', satuan: 'Box', defaultQty: 150, beratPerBoxKg: 30, kategori: 'Sembako' }
];

// Master Database Rute Dari & Tujuan (lengkap dengan alamat, tarif default, dan PPN)
export const DEFAULT_MASTER_ROUTES: MasterRoute[] = [
  {
    id: 'route-sukodono-origin',
    kodeLokasi: 'SJA Sukodono',
    namaLokasi: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SUKODONO',
    alamat: 'Jl. Raya Panjunan No.KM 3, Babatan, Panjunan, Kec. Sukodono, Kabupaten Sidoarjo, Jawa Timur 61258',
    tipe: 'KEDUA',
    tarifDefault: 0,
    ppnPersen: 0
  },
  {
    id: 'route-semarang',
    kodeLokasi: 'SJA Semarang',
    namaLokasi: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SEMARANG',
    alamat: 'Kawasan Industri Wijayakusuma Blok B-12, Tugu, Semarang, Jawa Tengah 50153',
    tipe: 'TUJUAN',
    tarifDefault: 3500000,
    ppnPersen: 0
  },
  {
    id: 'route-sepanjang',
    kodeLokasi: 'SJA Sepanjang',
    namaLokasi: 'PT. SANTOS JAYA ABADI - SEPANJANG',
    alamat: 'Jl. Raya Sepanjang KM 18, Taman, Sidoarjo, Jawa Timur 61257',
    tipe: 'TUJUAN',
    tarifDefault: 1200000,
    ppnPersen: 0
  },
  {
    id: 'route-karawang',
    kodeLokasi: 'SJA Karawang',
    namaLokasi: 'PT. SANTOS JAYA ABADI - KARAWANG',
    alamat: 'Kawasan Industri Surya Cipta, Jl. Surya Lestari Kav. 1-2C, Telukjambe Timur, Karawang 41361',
    tipe: 'TUJUAN',
    tarifDefault: 4500000,
    ppnPersen: 0
  },
  {
    id: 'route-krian',
    kodeLokasi: 'Gd Krian',
    namaLokasi: 'PT. SANTOS JAYA ABADI - GUDANG KRIAN',
    alamat: 'Krian, Sidoarjo, Jawa Timur',
    tipe: 'KEDUA',
    tarifDefault: 0,
    ppnPersen: 0
  },
  {
    id: 'route-gd137',
    kodeLokasi: 'Gd 137',
    namaLokasi: 'PT. SANTOS JAYA ABADI - GUDANG 137',
    alamat: 'Gudang 137, Sidoarjo, Jawa Timur',
    tipe: 'KEDUA',
    tarifDefault: 0,
    ppnPersen: 0
  },
  {
    id: 'route-sja3',
    kodeLokasi: 'SJA 3',
    namaLokasi: 'PT. SANTOS JAYA ABADI - GUDANG SJA 3 (SUKODONO)',
    alamat: 'Jl. Raya Panjunan No.KM 3, Panjunan, Kec. Sukodono, Kabupaten Sidoarjo, Jawa Timur 61258',
    tipe: 'KEDUA',
    tarifDefault: 0,
    ppnPersen: 0
  },
  {
    id: 'route-mergonoto-land',
    kodeLokasi: 'Gd Mergonoto Land',
    namaLokasi: 'PT. SANTOS JAYA ABADI - GUDANG MERGONOTO LAND',
    alamat: 'Gudang Mergonoto Land, Sidoarjo, Jawa Timur',
    tipe: 'KEDUA',
    tarifDefault: 0,
    ppnPersen: 0
  }
];

// Master Database Vendor Armada (lengkap dengan tarif default dan PPN)
export const DEFAULT_MASTER_VENDORS: MasterVendor[] = [
  {
    id: 'vendor-1',
    namaVendor: 'PT. Trans Sidoarjo Logistik',
    kontak: '0812-3456-7890 (Pak Bambang)',
    tarifDefault: 3500000,
    ppnPersen: 11,
    keterangan: 'Armada Wingbox & Fuso CDD'
  },
  {
    id: 'vendor-2',
    namaVendor: 'CV. Armada Jaya Mandiri',
    kontak: '0813-9876-5432 (Ibu Dewi)',
    tarifDefault: 2800000,
    ppnPersen: 11,
    keterangan: 'Armada CDD & Tronton'
  },
  {
    id: 'vendor-3',
    namaVendor: 'PT. Ekspedisi Nusantara Sentosa',
    kontak: '0821-4455-6677 (Bpk. Hadi)',
    tarifDefault: 4200000,
    ppnPersen: 11,
    keterangan: 'Spesialis Antar-Pulau & Rute Pantura'
  }
];

// Layout Gudang 5:
// Sisi Kiri (A): hingga 50 slot (5A.1 s/d 5A.50)
export const GUDANG5_SLOTS_A: string[] = Array.from(
  { length: 50 },
  (_, i) => `5A.${i + 1}`
);

// Sisi Kanan (B): hingga 50 slot (5B.1 s/d 5B.50) dengan 6 slot utama
export const GUDANG5_SLOTS_B: string[] = Array.from(
  { length: 50 },
  (_, i) => `5B.${i + 1}`
);

// 6 slot standar utama di lokasi B (5B.1 s/d 5B.6)
export const GUDANG5_SLOTS_B_PRIMARY: string[] = [
  '5B.1', '5B.2', '5B.3', '5B.4', '5B.5', '5B.6'
];

export const GUDANG5_QUICK_BINS = [...GUDANG5_SLOTS_A, ...GUDANG5_SLOTS_B];

// Master Database Rute & Tarif (Persis seperti attachment image_5ce49fe3.png)
export const DEFAULT_MASTER_ROUTE_TARIFFS: MasterRouteTariff[] = [
  {
    id: 'tariff-1',
    ruteAwal: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SUKODONO',
    ruteTujuan: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - KARAWANG',
    alamatTujuan: 'Jl. Surya Madya Kav. I-18 Ds. Kuta Mekar Kec. Ciampel Karawang 41361',
    vendor: 'CTL',
    tarif: 4675000,
    ppnPersen: 11
  },
  {
    id: 'tariff-2',
    ruteAwal: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SUKODONO',
    ruteTujuan: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - KARAWANG',
    alamatTujuan: 'Jl. Surya Madya Kav. I-18 Ds. Kuta Mekar Kec. Ciampel Karawang 41361',
    vendor: 'DUTA LINTAS',
    tarif: 5000000,
    ppnPersen: 11
  },
  {
    id: 'tariff-3',
    ruteAwal: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SUKODONO',
    ruteTujuan: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SEMARANG',
    alamatTujuan: 'Jl. Gatot Subroto Kawasan Industri Candi Blok G-H Ngaliyan Semarang',
    vendor: 'FLI',
    tarif: 4500000,
    ppnPersen: 11
  },
  {
    id: 'tariff-4',
    ruteAwal: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SUKODONO',
    ruteTujuan: 'AGEL LANGGENG BEKASI',
    alamatTujuan: 'Kawasan Industri MM2100 Cikarang Barat Bekasi',
    vendor: 'LOGISTIK CANGGIH',
    tarif: 3600000,
    ppnPersen: 1.1
  },
  {
    id: 'tariff-5',
    ruteAwal: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - KARAWANG',
    ruteTujuan: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SUKODONO',
    alamatTujuan: 'Jl. Raya Panjunan No.KM 3, Babatan, Panjunan, Kec. Sukodono, Kabupaten Sidoarjo, Jawa Timur 61258',
    vendor: 'CTL',
    tarif: 4800000,
    ppnPersen: 0,
    keterangan: 'Rute Balik Karawang -> Sukodono'
  },
  {
    id: 'tariff-6',
    ruteAwal: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SUKODONO',
    ruteTujuan: 'PT. SANTOS JAYA ABADI GUDANG KONVERSI 1 - SEPANJANG',
    alamatTujuan: 'Jl Raya Gilang no 159 Sepanjang Sidoarjo',
    vendor: 'PT. Trans Sidoarjo Logistik',
    tarif: 1200000,
    ppnPersen: 11
  }
];

// Master Database Blacklist
export const DEFAULT_BLACKLIST_RECORDS: BlacklistRecord[] = [
  {
    id: 'bl-1',
    tipe: 'NOPOL',
    identifier: 'B 9482 KDA',
    alasan: 'Kondisi bak bocor saat hujan / tidak standar SOP',
    tanggal: '05/11/2026',
    status: 'ACTIVE'
  },
  {
    id: 'bl-2',
    tipe: 'DRIVER',
    identifier: 'Herman (PT. Ekspedisi X)',
    alasan: 'Terlambat melebihi toleransi waktu 6 jam tanpa konfirmasi',
    tanggal: '01/11/2026',
    status: 'ACTIVE'
  }
];

// Master Database Warehouse Users (User Management)
export const DEFAULT_WAREHOUSE_USERS: WarehouseUser[] = [
  {
    id: 'usr-1',
    nama: 'Sandy Pradana',
    username: 'sandy.admin',
    role: 'Super Admin',
    status: 'Aktif'
  },
  {
    id: 'usr-2',
    nama: 'Agus Santoso',
    username: 'agus.wh',
    role: 'Warehouse Admin',
    status: 'Aktif'
  },
  {
    id: 'usr-3',
    nama: 'Budi Raharjo',
    username: 'budi.spv',
    role: 'Supervisor',
    status: 'Aktif'
  },
  {
    id: 'usr-4',
    nama: 'Rian Pratama',
    username: 'rian.opt',
    role: 'Operator Lapangan',
    status: 'Aktif'
  }
];

// Master Database Gudang & Sub-Location
export const DEFAULT_MASTER_WAREHOUSES: MasterWarehouse[] = [
  {
    id: 'wh-krian-05',
    locationGroup: 'Gd. KRIAN',
    kodeGudang: 'GD-05',
    namaGudang: 'Gudang 05',
    subtitle: 'Denah Rak 5A & 5B · Area Utama Krian',
    status: 'ACTIVE',
    rackLeftPrefix: '5A',
    rackRightPrefix: '5B',
    leftSlotCount: 50,
    rightSlotCount: 50,
    rightPrimaryCount: 6,
    leftMaxPalletsPerBin: 8,
    rightMaxPalletsPerBin: 6,
    keterangan: 'Denah Gudang 5 (50 Slot 5A & 5B · Kiri 8 Pallet/Bin, Kanan 6 Pallet/Bin)'
  },
  {
    id: 'wh-krian-06',
    locationGroup: 'Gd. KRIAN',
    kodeGudang: 'GD-06',
    namaGudang: 'Gudang 06',
    subtitle: 'Peta Rak 6A & 6B · Area Gudang 6 Krian',
    status: 'ACTIVE',
    rackLeftPrefix: '6A',
    rackRightPrefix: '6B',
    leftSlotCount: 50,
    rightSlotCount: 50,
    rightPrimaryCount: 6,
    leftMaxPalletsPerBin: 8,
    rightMaxPalletsPerBin: 6,
    keterangan: 'Peta Gudang 6 (50 Slot 6A & 6B · Kiri 8 Pallet/Bin, Kanan 6 Pallet/Bin)'
  },
  {
    id: 'wh-sja3-01',
    locationGroup: 'SJA 3',
    kodeGudang: 'GD-SJA3',
    namaGudang: 'Gudang SJA 3',
    subtitle: 'Struktur Rak A–I & R · Area SJA 3 Sukodono',
    status: 'ACTIVE',
    storageMode: 'rack',
    rackDefinitions: DEFAULT_SJA3_RACK_DEFINITIONS,
    rackLeftPrefix: 'S3A',
    rackRightPrefix: 'S3B',
    leftSlotCount: 50,
    rightSlotCount: 50,
    rightPrimaryCount: 6,
    leftMaxPalletsPerBin: 7,
    rightMaxPalletsPerBin: 7,
    keterangan: 'Area SJA 3 Sukodono (Struktur Rak Multi-Tingkat A–I & R)'
  }
];

export interface WarehouseRackConfig {
  leftPrefix: string;
  rightPrefix: string;
  leftCount: number;
  rightCount: number;
  primaryCount: number;
  leftMaxPalletsPerBin: number;
  rightMaxPalletsPerBin: number;
  slotsA: string[];
  slotsB: string[];
  slotsBPrimary: string[];
  allSlots: string[];
}

export function isRackModeWarehouse(warehouse?: MasterWarehouse | null): boolean {
  if (!warehouse) return false;
  if (warehouse.storageMode === 'rack') return true;
  if (warehouse.storageMode === 'bin') return false;
  return warehouse.locationGroup === 'SJA 3';
}

/**
 * Returns true if a location code or warehouse label belongs to the SJA 3 Rack layout
 * (e.g. A.1a, B.3c, R.4j, or label containing "SJA 3").
 */
export function isSja3RackLabelTarget(
  binCode?: string | null,
  warehouseLabel?: string | null
): boolean {
  if (binCode && parseBinCode(binCode).isRackSlot) return true;
  if (warehouseLabel && /SJA\s*3/i.test(warehouseLabel)) return true;
  return false;
}

export function getRowLetter(rowIndex: number): string {
  let n = Math.max(0, Math.floor(rowIndex));
  let result = '';
  do {
    result = String.fromCharCode(97 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return result;
}

export function getRackRowLetters(rowCount: number): string[] {
  const safeCount = Math.max(1, Math.min(52, Math.floor(rowCount) || 10));
  return Array.from({ length: safeCount }, (_, i) => getRowLetter(i));
}

export function getRackDefinitionsForWarehouse(
  warehouse?: MasterWarehouse | null
): RackDefinition[] {
  if (warehouse?.rackDefinitions && warehouse.rackDefinitions.length > 0) {
    return warehouse.rackDefinitions.map((rack) => ({
      code: (rack.code || 'A').trim().toUpperCase(),
      rowCount: Math.max(1, Math.min(52, Math.floor(Number(rack.rowCount) || 10))),
      keterangan: rack.keterangan,
      levels: [...(rack.levels || [])]
        .filter((lv) => Number(lv.level) > 0)
        .map((lv) => ({
          level: Math.max(1, Math.floor(Number(lv.level) || 1)),
          maxPallets: Math.max(1, Math.min(100, Math.floor(Number(lv.maxPallets) || 7))),
          heightLabel: (lv.heightLabel || '').trim()
        }))
        .sort((a, b) => a.level - b.level)
    }));
  }
  if (isRackModeWarehouse(warehouse)) {
    return DEFAULT_SJA3_RACK_DEFINITIONS.map((r) => ({
      ...r,
      levels: r.levels.map((l) => ({ ...l }))
    }));
  }
  return [];
}

/**
 * Generates rack slot codes in exact order:
 * A.1a, A.2a, A.3a, A.4a, A.1b, A.2b, ..., A.1j, A.2j, A.3j, A.4j
 */
export function getRackSlotCodes(rack: RackDefinition): string[] {
  const rackCode = (rack.code || 'A').trim().toUpperCase();
  const rows = getRackRowLetters(rack.rowCount);
  const sortedLevels = [...(rack.levels || [])]
    .filter((l) => Number(l.level) > 0)
    .sort((a, b) => a.level - b.level);
  const codes: string[] = [];
  rows.forEach((rowLetter) => {
    sortedLevels.forEach((lv) => {
      codes.push(`${rackCode}.${lv.level}${rowLetter}`);
    });
  });
  return codes;
}

export function getAllWarehouseRackSlotCodes(warehouse?: MasterWarehouse | null): string[] {
  const racks = getRackDefinitionsForWarehouse(warehouse);
  const all: string[] = [];
  racks.forEach((rack) => {
    all.push(...getRackSlotCodes(rack));
  });
  return all;
}

export function findRackSlotMeta(
  binCode: string,
  warehouse?: MasterWarehouse | null
): { rack: RackDefinition; level: RackLevelConfig; rowLetter: string; rowIndex: number } | null {
  if (!isRackModeWarehouse(warehouse)) return null;
  const parsed = parseBinCode(binCode);
  if (!parsed.isRackSlot || !parsed.rackCode || parsed.rackLevel === undefined || !parsed.rackRow) {
    return null;
  }
  const racks = getRackDefinitionsForWarehouse(warehouse);
  const rack = racks.find((r) => r.code.toUpperCase() === parsed.rackCode!.toUpperCase());
  if (!rack) return null;
  const level = rack.levels.find((l) => l.level === parsed.rackLevel);
  if (!level) return null;
  const rows = getRackRowLetters(rack.rowCount);
  const rowIndex = rows.indexOf(parsed.rackRow.toLowerCase());
  return { rack, level, rowLetter: parsed.rackRow.toLowerCase(), rowIndex };
}

export function getWarehouseRackSlots(warehouse?: MasterWarehouse | null): WarehouseRackConfig {
  if (isRackModeWarehouse(warehouse)) {
    const racks = getRackDefinitionsForWarehouse(warehouse);
    const allSlots = getAllWarehouseRackSlotCodes(warehouse);
    const firstRack = racks[0];
    const lastRack = racks[racks.length - 1];
    const defaultMax = firstRack?.levels?.[0]?.maxPallets || 7;
    return {
      leftPrefix: firstRack?.code || 'A',
      rightPrefix: lastRack?.code || 'R',
      leftCount: allSlots.length,
      rightCount: 0,
      primaryCount: 0,
      leftMaxPalletsPerBin: defaultMax,
      rightMaxPalletsPerBin: defaultMax,
      slotsA: allSlots,
      slotsB: [],
      slotsBPrimary: [],
      allSlots
    };
  }

  const leftPrefix = (warehouse?.rackLeftPrefix || '5A').trim().toUpperCase();
  const rightPrefix = (warehouse?.rackRightPrefix || '5B').trim().toUpperCase();
  const leftCount = Math.max(1, Math.min(200, Number(warehouse?.leftSlotCount) || 50));
  const rightCount = Math.max(1, Math.min(200, Number(warehouse?.rightSlotCount) || 50));
  const primaryCount = Math.max(1, Math.min(rightCount, Number(warehouse?.rightPrimaryCount) || 6));
  const leftMaxPalletsPerBin = Math.max(1, Math.min(100, Number(warehouse?.leftMaxPalletsPerBin) || 8));
  const rightMaxPalletsPerBin = Math.max(1, Math.min(100, Number(warehouse?.rightMaxPalletsPerBin) || 6));

  const slotsA = Array.from(
    { length: leftCount },
    (_, i) => `${leftPrefix}.${String(i + 1).padStart(2, '0')}`
  );
  const slotsB = Array.from(
    { length: rightCount },
    (_, i) => `${rightPrefix}.${String(i + 1).padStart(2, '0')}`
  );
  const slotsBPrimary = slotsB.slice(0, primaryCount);

  return {
    leftPrefix,
    rightPrefix,
    leftCount,
    rightCount,
    primaryCount,
    leftMaxPalletsPerBin,
    rightMaxPalletsPerBin,
    slotsA,
    slotsB,
    slotsBPrimary,
    allSlots: [...slotsA, ...slotsB]
  };
}

export function isPalletPendingBinPlot(
  record?: Partial<Pick<PalletRecord, 'lokasiBin' | 'pendingBinPlot'>> | null
): boolean {
  if (!record) return false;
  return Boolean(record.pendingBinPlot) || (record.lokasiBin || '').trim().toUpperCase() === 'BELUM PLOT';
}

export interface ParsedBinCode {
  raw: string;
  baseBin: string; // e.g. '5A.01', '1A.05', or rack slot 'A.1a'
  prefix: string; // e.g. '5A' or 'A'
  slotNum: number | null; // e.g. 1 (bin slot or rack level)
  floor: 'a' | 'b' | null; // 'a' = Lt 1, 'b' = Lt 2, null = standard single-floor bin or rack slot
  canonicalCode: string; // e.g. '5A.01a', '5A.01b', '5A.01', or 'A.1a'
  isRackSlot?: boolean;
  rackCode?: string;
  rackLevel?: number;
  rackRow?: string;
}

export function parseBinCode(binCode?: string | null): ParsedBinCode {
  const raw = (binCode || '').trim();
  if (!raw) {
    return { raw: '', baseBin: '', prefix: '', slotNum: null, floor: null, canonicalCode: '' };
  }
  const upper = raw.toUpperCase();
  if (upper === 'BELUM PLOT') {
    return {
      raw,
      baseBin: 'BELUM PLOT',
      prefix: '',
      slotNum: null,
      floor: null,
      canonicalCode: 'BELUM PLOT'
    };
  }
  // Rack slot pattern (SJA 3): letters-only rack code + '.' + non-zero-padded level + lowercase row letter(s)
  // e.g. A.1a, A.2b, A.4j, R.3c — never collides with 5A.01a, 1A.05, or S3A.01
  const rackMatch = raw.match(/^([A-Za-z]+)\.([1-9]\d*)([a-zA-Z]{1,2})$/);
  if (rackMatch) {
    const rackCode = rackMatch[1].toUpperCase();
    const rackLevel = parseInt(rackMatch[2], 10);
    const rackRow = rackMatch[3].toLowerCase();
    const canonicalCode = `${rackCode}.${rackLevel}${rackRow}`;
    return {
      raw,
      baseBin: canonicalCode,
      prefix: rackCode,
      slotNum: rackLevel,
      floor: null,
      canonicalCode,
      isRackSlot: true,
      rackCode,
      rackLevel,
      rackRow
    };
  }
  const dotMatch = raw.match(/^([A-Za-z0-9_-]+)\.0*(\d+)([aAbB])?$/);
  if (dotMatch) {
    const prefix = dotMatch[1].toUpperCase();
    const slotNum = parseInt(dotMatch[2], 10);
    const paddedNum = String(slotNum).padStart(2, '0');
    const floorRaw = dotMatch[3] ? (dotMatch[3].toLowerCase() as 'a' | 'b') : null;
    const baseBin = `${prefix}.${paddedNum}`;
    const canonicalCode = floorRaw ? `${baseBin}${floorRaw}` : baseBin;
    return { raw, baseBin, prefix, slotNum, floor: floorRaw, canonicalCode };
  }
  return {
    raw,
    baseBin: upper,
    prefix: upper.split(/[.\s-]+/)[0] || '',
    slotNum: null,
    floor: null,
    canonicalCode: upper
  };
}

/**
 * Formats live text input for Bin or Rack slot codes while preserving casing rules:
 * - Rack mode: `A.1a` (uppercase rack prefix, lowercase row letter)
 * - Bin mode: `5A.01a` (uppercase prefix, lowercase floor suffix a/b)
 */
export function sanitizeBinInputValue(raw: string, isRackMode: boolean): string {
  if (isRackMode) {
    const m = raw.match(/^([a-zA-Z]+)(\.[1-9]\d*)([a-zA-Z]{1,2})$/);
    if (m) {
      return `${m[1].toUpperCase()}${m[2]}${m[3].toLowerCase()}`;
    }
    const mPartial = raw.match(/^([a-zA-Z]+)(\..*)?$/);
    if (mPartial) {
      return `${mPartial[1].toUpperCase()}${mPartial[2] || ''}`;
    }
    return raw;
  }
  return raw
    .toUpperCase()
    .replace(/(\.\d+)([AB])$/, (_, num, fl) => `${num}${fl.toLowerCase()}`);
}

export function normalizeBinCode(binCode?: string | null): string {
  return parseBinCode(binCode).canonicalCode;
}

export function getBaseBinCode(binCode?: string | null): string {
  return parseBinCode(binCode).baseBin;
}

export function normalizePalletRecordBin(record: PalletRecord): PalletRecord {
  if (!record) return record;
  const nextBin = normalizeBinCode(record.lokasiBin);
  const hasOperBinChange =
    Array.isArray(record.operHistory) &&
    record.operHistory.some((op) => op.binBaru && normalizeBinCode(op.binBaru) !== op.binBaru);
  if (nextBin === record.lokasiBin && !hasOperBinChange) {
    return record;
  }
  return {
    ...record,
    lokasiBin: nextBin,
    ...(hasOperBinChange && record.operHistory
      ? {
          operHistory: record.operHistory.map((op) =>
            op.binBaru ? { ...op, binBaru: normalizeBinCode(op.binBaru) } : op
          )
        }
      : {})
  };
}

export function formatSubBinCode(binCode: string, floor: 'a' | 'b'): string {
  const parsed = parseBinCode(binCode);
  if (!parsed.baseBin || parsed.baseBin === 'BELUM PLOT') return parsed.baseBin;
  if (parsed.isRackSlot) return parsed.canonicalCode;
  if (parsed.prefix && parsed.slotNum !== null) {
    return `${parsed.prefix}.${String(parsed.slotNum).padStart(2, '0')}${floor}`;
  }
  return `${parsed.baseBin}${floor}`;
}

export function isBinSecondFloorEnabled(
  binCode: string,
  warehouse?: MasterWarehouse | null
): boolean {
  const map = warehouse?.binSecondFloorEnabled;
  if (!map || !binCode) return false;
  const baseBin = getBaseBinCode(binCode);
  if (!baseBin) return false;
  if (map[baseBin] === true) return true;
  const matchedKey = Object.keys(map).find(
    (k) => getBaseBinCode(k) === baseBin
  );
  return matchedKey ? Boolean(map[matchedKey]) : false;
}

export function matchesBinCode(
  recordBin: string | undefined | null,
  targetBin: string,
  includeSubLevelsIfBase: boolean = false
): boolean {
  const target = parseBinCode(targetBin);
  const rec = parseBinCode(recordBin);
  if (!target.baseBin || !rec.baseBin) return false;
  if (target.floor) {
    return rec.canonicalCode.toUpperCase() === target.canonicalCode.toUpperCase();
  }
  if (includeSubLevelsIfBase) {
    return rec.baseBin === target.baseBin;
  }
  return rec.canonicalCode.toUpperCase() === target.canonicalCode.toUpperCase();
}

export function expandBinOptionsForWarehouse(
  slots: string[],
  warehouse?: MasterWarehouse | null
): string[] {
  const result: string[] = [];
  slots.forEach((slot) => {
    if (isBinSecondFloorEnabled(slot, warehouse)) {
      result.push(formatSubBinCode(slot, 'a'), formatSubBinCode(slot, 'b'));
    } else {
      result.push(slot);
    }
  });
  return result;
}

export function getBinMaxCapacity(
  binCode: string,
  warehouse?: MasterWarehouse | null
): number {
  const parsed = parseBinCode(binCode);
  const canonicalUpper = parsed.canonicalCode.toUpperCase();
  const baseUpper = parsed.baseBin.toUpperCase();
  const overrides = warehouse?.binCapacityOverrides;
  if (overrides && canonicalUpper) {
    // 1. Exact override match (e.g. '5A.01A', '5A.01B', or '5A.1')
    const exact = overrides[canonicalUpper];
    if (typeof exact === 'number' && Number.isFinite(exact) && exact > 0) {
      return Math.floor(exact);
    }
    const exactKey = Object.keys(overrides).find(
      (k) => normalizeBinCode(k).toUpperCase() === canonicalUpper
    );
    if (exactKey) {
      const val = Number(overrides[exactKey]);
      if (Number.isFinite(val) && val > 0) return Math.floor(val);
    }
    // 2. Fallback to base bin override (e.g. '5A.1' applies to '5A.01a' & '5A.01b')
    if (baseUpper && baseUpper !== canonicalUpper) {
      const baseKey = Object.keys(overrides).find(
        (k) => normalizeBinCode(k).toUpperCase() === baseUpper
      );
      if (baseKey) {
        const val = Number(overrides[baseKey]);
        if (Number.isFinite(val) && val > 0) return Math.floor(val);
      }
    }
  }

  if (parsed.isRackSlot && isRackModeWarehouse(warehouse)) {
    const meta = findRackSlotMeta(parsed.canonicalCode, warehouse);
    if (meta) return meta.level.maxPallets;
  }

  const cfg = getWarehouseRackSlots(warehouse);
  const prefix = parsed.prefix || baseUpper.split('.')[0];
  if (prefix && prefix === cfg.rightPrefix) {
    return cfg.rightMaxPalletsPerBin;
  }
  if (prefix && prefix === cfg.leftPrefix) {
    return cfg.leftMaxPalletsPerBin;
  }
  if (prefix && prefix.endsWith('B')) {
    return cfg.rightMaxPalletsPerBin;
  }
  return cfg.leftMaxPalletsPerBin;
}

export function countUniqueActivePalletsInBin(
  records: PalletRecord[],
  binCode: string,
  includeSubLevelsIfBase: boolean = false
): number {
  const target = parseBinCode(binCode);
  if (!target.baseBin || target.baseBin === 'BELUM PLOT') return 0;
  const set = new Set<string>();
  records.forEach((r) => {
    if (r.status === 'OUT' || isPalletPendingBinPlot(r)) return;
    if (matchesBinCode(r.lokasiBin, binCode, includeSubLevelsIfBase)) {
      const key = (r.nomorPallet || '').trim().toUpperCase() || r.id;
      set.add(key);
    }
  });
  return set.size;
}

function findRackWarehouseByCode(
  rackCode: string,
  warehouses: MasterWarehouse[]
): MasterWarehouse | null {
  const target = rackCode.trim().toUpperCase();
  if (!target) return null;
  return (
    warehouses.find((w) => {
      if (!isRackModeWarehouse(w)) return false;
      return getRackDefinitionsForWarehouse(w).some(
        (r) => r.code.trim().toUpperCase() === target
      );
    }) || null
  );
}

export function resolveWarehouseForBin(
  binCode: string,
  warehouses: MasterWarehouse[],
  fallback?: MasterWarehouse | null
): MasterWarehouse | null {
  const raw = (binCode || '').trim();
  const upperBin = raw.toUpperCase();
  if (!upperBin || upperBin === 'BELUM PLOT') {
    return fallback || warehouses[0] || DEFAULT_MASTER_WAREHOUSES[0];
  }
  const parsed = parseBinCode(raw);
  if (parsed.isRackSlot && parsed.rackCode) {
    const rackWh = findRackWarehouseByCode(parsed.rackCode, warehouses);
    if (rackWh) return rackWh;
  }
  const prefix = upperBin.split(/[.\s-]+/)[0];
  if (prefix) {
    const matched = warehouses.find((w) => {
      const l = (w.rackLeftPrefix || '').trim().toUpperCase();
      const r = (w.rackRightPrefix || '').trim().toUpperCase();
      return l === prefix || r === prefix;
    });
    if (matched) return matched;
  }
  if (/^(S3|SJA\s*3)/i.test(upperBin)) {
    const sja3 = warehouses.find((w) => w.locationGroup === 'SJA 3');
    if (sja3) return sja3;
  }
  if (/^137/i.test(upperBin)) {
    const gd137 = warehouses.find((w) => w.locationGroup === 'Gd. 137');
    if (gd137) return gd137;
  }
  return fallback || warehouses[0] || DEFAULT_MASTER_WAREHOUSES[0];
}

export function resolveBinWarehouseDisplayLabel(
  binCode: string,
  warehouses: MasterWarehouse[] = DEFAULT_MASTER_WAREHOUSES,
  binRecords: Pick<PalletRecord, 'lokasiBin' | 'lokasiGudang'>[] = [],
  fallbackWarehouse?: MasterWarehouse | null
): string {
  const raw = (binCode || '').trim();
  const upperBin = raw.toUpperCase();
  const parsed = parseBinCode(raw);
  if (parsed.isRackSlot && parsed.rackCode) {
    const rackWh = findRackWarehouseByCode(parsed.rackCode, warehouses);
    if (rackWh) {
      return `${rackWh.namaGudang.toUpperCase()} · ${rackWh.locationGroup.toUpperCase()}`;
    }
  }
  const prefix = upperBin.split(/[.\s-]+/)[0];

  if (prefix) {
    const matchedByPrefix = warehouses.find((w) => {
      const l = (w.rackLeftPrefix || '').trim().toUpperCase();
      const r = (w.rackRightPrefix || '').trim().toUpperCase();
      return l === prefix || r === prefix;
    });
    if (matchedByPrefix) {
      return `${matchedByPrefix.namaGudang.toUpperCase()} · ${matchedByPrefix.locationGroup.toUpperCase()}`;
    }
  }

  const recordWithWh = binRecords.find(
    (r) =>
      Boolean(r.lokasiGudang && r.lokasiGudang.trim()) &&
      (!upperBin || matchesBinCode(r.lokasiBin, upperBin, true))
  ) || binRecords.find((r) => Boolean(r.lokasiGudang && r.lokasiGudang.trim()));

  if (recordWithWh?.lokasiGudang) {
    const canonical = mapGroupToCanonicalWarehouse(recordWithWh.lokasiGudang);
    const matchedWh = warehouses.find(
      (w) =>
        mapGroupToCanonicalWarehouse(w.locationGroup).toLowerCase() ===
        canonical.toLowerCase()
    );
    if (matchedWh) {
      return `${matchedWh.namaGudang.toUpperCase()} · ${matchedWh.locationGroup.toUpperCase()}`;
    }
    return canonical.toUpperCase();
  }

  if (fallbackWarehouse) {
    return `${fallbackWarehouse.namaGudang.toUpperCase()} · ${fallbackWarehouse.locationGroup.toUpperCase()}`;
  }

  if (/^(S3|SJA\s*3)/i.test(upperBin)) return 'GUDANG SJA 3 · SJA 3';
  if (/^137/i.test(upperBin)) return 'GD. 137';
  if (upperBin.startsWith('6')) return 'GUDANG 06 · GD. KRIAN';
  return 'GUDANG 05 · GD. KRIAN';
}

export function mapGroupToCanonicalWarehouse(group?: string): string {
  const val = (group || '').trim();
  if (!val) return 'Gd Krian';
  if (/137/i.test(val)) return 'Gd 137';
  if (/sukodono|sja\s*3/i.test(val)) return 'SJA 3 (SJA Sukodono)';
  if (/krian/i.test(val)) return 'Gd Krian';
  return val;
}

export function resolvePalletWarehouseLocation(
  record: Pick<PalletRecord, 'lokasiBin' | 'lokasiGudang'>,
  warehouses: MasterWarehouse[] = DEFAULT_MASTER_WAREHOUSES
): string {
  if (record.lokasiGudang && record.lokasiGudang.trim()) {
    return mapGroupToCanonicalWarehouse(record.lokasiGudang);
  }
  const rawBin = (record.lokasiBin || '').trim();
  const upperBin = rawBin.toUpperCase();
  if (/^(SJA3|SUKODONO)/.test(upperBin)) return 'SJA 3 (SJA Sukodono)';
  if (/^(137|GD\.?\s*137)/.test(upperBin)) return 'Gd 137';

  const parsed = parseBinCode(rawBin);
  if (parsed.isRackSlot && parsed.rackCode && warehouses.length > 0) {
    const rackWh = findRackWarehouseByCode(parsed.rackCode, warehouses);
    if (rackWh) {
      return mapGroupToCanonicalWarehouse(rackWh.locationGroup);
    }
  }

  const prefix = upperBin.split('.')[0];
  if (prefix && warehouses.length > 0) {
    const matched = warehouses.find((w) => {
      const l = (w.rackLeftPrefix || '').trim().toUpperCase();
      const r = (w.rackRightPrefix || '').trim().toUpperCase();
      return l === prefix || r === prefix;
    });
    if (matched) {
      return mapGroupToCanonicalWarehouse(matched.locationGroup);
    }
  }
  return 'Gd Krian';
}

export function isRecordInWarehouseArea(
  record: Pick<PalletRecord, 'lokasiBin' | 'lokasiGudang' | 'pendingBinPlot'>,
  locationGroup: WarehouseLocationGroup,
  allWarehouses: MasterWarehouse[] = DEFAULT_MASTER_WAREHOUSES
): boolean {
  const canonicalArea = mapGroupToCanonicalWarehouse(locationGroup);
  const rawBin = (record.lokasiBin || '').trim();
  const upperBin = rawBin.toUpperCase();
  const isPending = isPalletPendingBinPlot(record);

  if (upperBin && upperBin !== 'BELUM PLOT' && !isPending) {
    const parsed = parseBinCode(rawBin);
    if (parsed.isRackSlot && parsed.rackCode) {
      const rackWh = findRackWarehouseByCode(parsed.rackCode, allWarehouses);
      if (rackWh) {
        return rackWh.locationGroup === locationGroup;
      }
    }
  }

  const prefix =
    upperBin && upperBin !== 'BELUM PLOT' && !isPending
      ? upperBin.split(/[.\s-]+/)[0]
      : '';

  if (prefix) {
    const matchedWh = allWarehouses.find((w) => {
      const l = (w.rackLeftPrefix || '').trim().toUpperCase();
      const r = (w.rackRightPrefix || '').trim().toUpperCase();
      return (l && l === prefix) || (r && r === prefix);
    });
    if (matchedWh) {
      return matchedWh.locationGroup === locationGroup;
    }
    if (/^137/i.test(upperBin)) {
      return locationGroup === 'Gd. 137';
    }
    if (/^(S3|SJA\s*3)/i.test(upperBin)) {
      return locationGroup === 'SJA 3';
    }
  }

  return resolvePalletWarehouseLocation(record, allWarehouses) === canonicalArea;
}

export function isRecordInWarehouse(
  record: Pick<PalletRecord, 'lokasiBin' | 'lokasiGudang' | 'pendingBinPlot'>,
  wh: MasterWarehouse,
  allWarehouses: MasterWarehouse[] = DEFAULT_MASTER_WAREHOUSES
): boolean {
  if (!isRecordInWarehouseArea(record, wh.locationGroup, allWarehouses)) {
    return false;
  }
  if (isPalletPendingBinPlot(record)) {
    return true;
  }
  const rawBin = (record.lokasiBin || '').trim();
  const parsed = parseBinCode(rawBin);
  if (parsed.isRackSlot && parsed.rackCode && isRackModeWarehouse(wh)) {
    if (
      getRackDefinitionsForWarehouse(wh).some(
        (r) => r.code.trim().toUpperCase() === parsed.rackCode!.toUpperCase()
      )
    ) {
      return true;
    }
  }
  const upperBin = rawBin.toUpperCase();
  const prefix = upperBin.split(/[.\s-]+/)[0];
  const left = (wh.rackLeftPrefix || '').trim().toUpperCase();
  const right = (wh.rackRightPrefix || '').trim().toUpperCase();

  if (prefix && ((left && prefix === left) || (right && prefix === right))) {
    return true;
  }

  const groupWarehouses = allWarehouses.filter(
    (w) => w.locationGroup === wh.locationGroup
  );
  const matchedAnyInGroup = groupWarehouses.some((gw) => {
    if (parsed.isRackSlot && parsed.rackCode && isRackModeWarehouse(gw)) {
      if (
        getRackDefinitionsForWarehouse(gw).some(
          (r) => r.code.trim().toUpperCase() === parsed.rackCode!.toUpperCase()
        )
      ) {
        return true;
      }
    }
    const l = (gw.rackLeftPrefix || '').trim().toUpperCase();
    const r = (gw.rackRightPrefix || '').trim().toUpperCase();
    return Boolean(prefix && ((l && prefix === l) || (r && prefix === r)));
  });

  if (!matchedAnyInGroup) {
    const primaryInGroup =
      groupWarehouses.find((w) => w.status === 'ACTIVE') || groupWarehouses[0];
    return primaryInGroup ? primaryInGroup.id === wh.id : true;
  }

  return false;
}

export function isSukodonoDestination(destination?: string): boolean {
  return /sukodono|sja\s*3/i.test((destination || '').trim());
}

export function computePalletStockStatus(
  record: Pick<PalletRecord, 'status' | 'tujuanPengambilan'> &
    Partial<Pick<PalletRecord, 'operHistory' | 'lokasiBin' | 'pendingBinPlot'>>,
  sj?: { ruteTujuanKode?: string; ruteTujuanNama?: string } | null
): 'Ada' | 'Habis' {
  const dest = (
    sj?.ruteTujuanKode ||
    sj?.ruteTujuanNama ||
    record.tujuanPengambilan ||
    ''
  ).trim();

  const wasReceivedInBin =
    record.status === 'IN' &&
    !isPalletPendingBinPlot(record) &&
    (record.operHistory || []).some((op) => Boolean(op.binBaru));

  if (wasReceivedInBin) {
    return 'Ada';
  }

  if (record.status !== 'OUT' && !sj) {
    return 'Ada';
  }
  if (dest && isSukodonoDestination(dest)) {
    return 'Ada';
  }
  return 'Habis';
}

export function resolvePalletQcStatus(
  record?: Pick<PalletRecord, 'statusQc'> | null
): PalletQcStatus {
  const val = String(record?.statusQc || '')
    .trim()
    .toUpperCase();
  if (val === 'BO' || val === 'HOLD' || val === 'OK') {
    return val;
  }
  return 'OK';
}

export function deriveAsalPacking(noBatch?: string): string {
  const raw = (noBatch || '').trim().toUpperCase();
  if (!raw || raw === '-') return '-';

  const segments = raw
    .split(/\s*[,;|]\s*|\s+\/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length > 1) {
    const labels = Array.from(
      new Set(
        segments
          .map((seg) =>
            seg.startsWith('A') ? 'Packing 1' : seg.startsWith('B') ? 'Packing 2' : ''
          )
          .filter(Boolean)
      )
    );
    if (labels.length > 0) return labels.join(' / ');
  }

  if (raw.startsWith('A')) return 'Packing 1';
  if (raw.startsWith('B')) return 'Packing 2';
  return '-';
}



