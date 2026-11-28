# Revisi Modul Keuangan SISTA ROMBEL

## Susunan menu baru
1. Tagihan — hanya menampilkan tagihan BELUM LUNAS atau SEBAGIAN.
2. Pembayaran — menampilkan transaksi yang tercatat pada Sheet PEMBAYARAN. Tombol **Input Pembayaran dari Tagihan** mengarahkan kasir ke Tagihan untuk memilih tagihan dan menyimpan pembayaran.
3. Tabungan Siswa — berdiri sendiri; transaksi SETOR/TARIK tidak dibuatkan baris otomatis pada KAS.
4. Neraca Keuangan.
5. Honorarium Guru — rekap pembayaran berstatus LUNAS dibuat otomatis sebagai satu transaksi KELUAR per bulan pada Buku Kas Umum. ID KAS bulanan stabil (`KAS_HONOR_YYYYMM`) sehingga penyesuaian jumlah honor tidak membuat baris baru berulang.
6. Program Indonesia Pintar.
7. Buku Kas Umum.
8. Berkas Keuangan, dengan submenu:
   - Tarif & Pos Biaya
   - Riwayat Kwitansi Sah
   - Ringkasan & Kasir

## Modul yang dikeluarkan dari navigasi
E-Money, RKAS, Pendapatan, dan Pengeluaran dikeluarkan dari navigasi dan komponen aktif. Data historis dan definisi sheet Google Spreadsheet tidak dihapus.

## Alur pembayaran
- Tagihan yang belum lunas/sebagian tetap berada pada menu Tagihan.
- Setelah pembayaran dicatat, data transaksi disimpan ke Sheet PEMBAYARAN.
- Tagihan berstatus LUNAS disembunyikan dari daftar Tagihan; riwayat pembayarannya tampil di menu Pembayaran dan kwitansi tetap dapat dicetak.
- Invoice tidak dibuat sebagai menu utama tersendiri. Invoice/kwitansi adalah dokumen yang dihasilkan dari transaksi pembayaran dan diakses melalui Pembayaran atau Riwayat Kwitansi Sah.

## Catatan pemasangan
1. Backup proyek dan Spreadsheet sebelum mengganti file.
2. Ganti proyek dengan isi arsip revisi ini.
3. Jalankan `npm ci`, lalu `npm run build` di lingkungan proyek.
4. Deploy ulang setelah build berhasil.
5. Uji tagihan belum lunas, pembayaran lunas, riwayat kwitansi, tabungan SETOR/TARIK (pastikan tidak masuk KAS), dan honorarium LUNAS per bulan.

Arsip ini tidak menghapus baris historis dari Google Sheets. Penghapusan modul di sini berarti penghapusan dari navigasi dan source komponen yang tidak lagi dipakai.
