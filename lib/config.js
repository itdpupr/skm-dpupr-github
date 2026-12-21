// Konfigurasi dan data awal (dipindahkan dari konstanta di Code.js)
export const JUDUL = 'SKM DINAS PEKERJAAN UMUM DAN PENATAAN RUANG BARITO KUALA';
export const TZ = 'Asia/Makassar';
export const SESSION_TTL = 6 * 60 * 60; // detik (6 jam)
export const MAX_FAIL = 5; // percobaan login gagal
export const FAIL_WINDOW_MIN = 10; // menit

export const KATEGORI = [
  ['K1', 'LAYANAN SURAT KETERANGAN TATA RUANG (SKTR)'],
  ['K2', 'LAYANAN PENERBITAN REKOMENDASI BANGUNAN GEDUNG DAN SERTIFIKAT LAIK FUNGSI (SLF)'],
  ['K3', 'LAYANAN REKOMENDASI PEIL BANJIR']
];

export const UNSUR = [
  'Bagaimana pendapat Anda tentang kesesuaian persyaratan pelayanan dengan jenis pelayanannya?',
  'Bagaimana pemahaman Anda tentang kemudahan prosedur pelayanan di unit ini?',
  'Bagaimana pendapat Anda tentang kecepatan waktu dalam memberikan pelayanan?',
  'Bagaimana pendapat Anda tentang kewajaran biaya/tarif dalam pelayanan?',
  'Bagaimana pendapat Anda tentang kesesuaian produk pelayanan antara yang tercantum dalam standar pelayanan dengan hasil yang diberikan?',
  'Bagaimana pendapat Anda tentang kompetensi/kemampuan petugas dalam pelayanan?',
  'Bagaimana pendapat Anda tentang perilaku petugas dalam pelayanan terkait kesopanan dan keramahan?',
  'Bagaimana pendapat Anda tentang kualitas sarana dan prasarana?',
  'Bagaimana pendapat Anda tentang penanganan pengaduan pengguna layanan?'
];

// Urutan label: nilai 5 -> 1
export const LABEL_DEFAULT = [
  'Sangat Memuaskan',
  'Memuaskan',
  'Cukup',
  'Kurang Memuaskan',
  'Sangat Tidak Memuaskan'
];

// Pertanyaan Layanan SKTR (K1). Label berurutan dari nilai 5 ke 1.
export const SKTR = [
  [
    'Bagaimana pendapat Bpk/Ibu tentang kesesuaian persyaratan pelayanan yang harus dipenuhi dengan persyaratan pelayanan yang diinformasikan/dipublikasikan?',
    ['Sangat Sesuai', 'Sesuai', 'Cukup Sesuai', 'Kurang Sesuai', 'Tidak Sesuai']
  ],
  [
    'Bagaimana pendapat Bpk/Ibu tentang kemudahan prosedur pelayanan untuk mendapatkan layanan?',
    ['Sangat Mudah', 'Mudah', 'Cukup Mudah', 'Kurang Mudah', 'Tidak Mudah']
  ],
  [
    'Bagaimana pendapat Bpk/Ibu tentang kesesuaian jangka waktu penyelesaian pelayanan dengan yang diinformasikan?',
    ['Sangat Cepat', 'Cepat', 'Cukup Cepat', 'Kurang Cepat', 'Tidak Cepat']
  ],
  [
    'Bagaimana pendapat Bpk/Ibu tentang kesesuaian biaya/tarif yang dibayarkan dengan yang diinformasikan?',
    ['Sangat Sesuai', 'Sesuai', 'Cukup Sesuai', 'Kurang Sesuai', 'Tidak Sesuai']
  ],
  [
    'Bagaimana pendapat Bpk/Ibu tentang kesesuaian produk pelayanan antara yang tercantum dalam standar pelayanan dengan hasil yang diberikan?',
    ['Sangat Sesuai', 'Sesuai', 'Cukup Sesuai', 'Kurang Sesuai', 'Tidak Sesuai']
  ],
  [
    'Bagaimana pendapat Bpk/Ibu tentang kompetensi/kemampuan petugas dalam pelayanan?',
    ['Sangat Kompeten', 'Kompeten', 'Cukup Kompeten', 'Kurang Kompeten', 'Tidak Kompeten']
  ],
  [
    'Bagaimana pendapat Bpk/Ibu tentang perilaku petugas dalam pelayanan terkait kesopanan dan keramahan?',
    [
      'Sangat Sopan dan Ramah',
      'Sopan dan Ramah',
      'Cukup Sopan dan Ramah',
      'Kurang Sopan dan Ramah',
      'Tidak Sopan dan Ramah'
    ]
  ],
  [
    'Bagaimana pendapat Bpk/Ibu tentang kualitas sarana dan prasarana?',
    ['Sangat Baik', 'Baik', 'Cukup', 'Kurang Baik', 'Buruk']
  ],
  [
    'Bagaimana pendapat Bpk/Ibu tentang penanganan pengaduan pengguna layanan?',
    [
      'Dikelola dengan baik',
      'Berfungsi cukup maksimal',
      'Berfungsi kurang maksimal',
      'Ada tetapi tidak berfungsi',
      'Tidak ada'
    ]
  ]
];

// Urutan tampilan grafik pendidikan (sama dengan daftar di formulir)
export const PENDIDIKAN = [
  'Tidak/Belum Sekolah',
  'Tidak Tamat SD',
  'SD/Sederajat',
  'SMP/Sederajat',
  'SMA/SMK/Sederajat',
  'D1',
  'D2',
  'D3',
  'D4',
  'S1',
  'S2',
  'S3'
];

// Daftar pekerjaan (harus sama dengan pilihan di formulir; dipakai untuk validasi di server)
export const KERJA = [
  'APARATUR SIPIL NEGARA (ASN)',
  'PPPK/Honorer/Kontrak Pemerintah',
  'TNI',
  'POLRI',
  'Pegawai BUMN/BUMD',
  'Pegawai Swasta',
  'Wiraswasta/Pengusaha',
  'Pedagang',
  'Kontraktor/Konsultan',
  'Petani/Pekebun',
  'Nelayan',
  'Buruh/Pekerja Harian',
  'Guru/Dosen',
  'Tenaga Kesehatan',
  'Notaris/PPAT',
  'Pensiunan',
  'Pelajar/Mahasiswa',
  'Ibu Rumah Tangga',
  'Belum/Tidak Bekerja',
  'Lainnya'
];
