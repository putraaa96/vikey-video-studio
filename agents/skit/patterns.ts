/**
 * Bank pola komedi Skit Studio (sumber: docs/skit-studio-bank-pola.md).
 * Dipakai agent penulis skit sebagai bahan; contoh di sini format tiga
 * baris (setup → jawaban Panda → pembalik Bos), BUKAN naskah jadi — naskah
 * harus mengikuti docs/skit-studio-aturan-naskah.md.
 */
export interface SkitPattern {
  id: number;
  group: string;
  name: string;
  example: string;
}

export const SKIT_PATTERNS: SkitPattern[] = [
  { id: 1, group: "Viral dan target tak masuk akal", name: "Viral sebagai perintah", example: '"Bikin konten yang viral ya." → "Targetnya kapan, Pak?" → "Ya hari ini. Kalau besok kan sudah bukan viral."' },
  { id: 2, group: "Viral dan target tak masuk akal", name: "Viral organik, tapi beli followers", example: '"Jangan pakai iklan, harus organik." → "Siap, Pak." → "Tapi followers-nya beli aja sepuluh ribu, biar kelihatan rame."' },
  { id: 3, group: "Viral dan target tak masuk akal", name: "Budget kecil, mimpi besar", example: '"Ini budget iklannya, lima puluh ribu rupiah." → "Untuk berapa lama, Pak?" → "Sebulan. Targetnya seribu pembeli."' },
  { id: 4, group: "Viral dan target tak masuk akal", name: "Hashtag sakti", example: '"Kok sepi? Sudah pakai pagar FYP belum?" → "Sudah, Pak." → "Tambah lagi. Pagar viral, pagar fyp, pagar fyp-nya dua."' },
  { id: 5, group: "Tidak paham, tapi yakin", name: "Istilah salah dengan percaya diri", example: '"Engagement kita turun karena algoritmanya lagi ngambek." → "Mungkin karena kita nggak posting seminggu, Pak." → "Ya itu, algoritmanya ngambek."' },
  { id: 6, group: "Tidak paham, tapi yakin", name: '"Kamu kan anak muda"', example: '"Kamu kan Gen Z, pasti ngerti video pendek." → "Saya bikin konten edukasi, Pak." → "Ya sama aja, joget dikit."' },
  { id: 7, group: "Tidak paham, tapi yakin", name: "Ponakan serba bisa", example: '"Ponakan saya bisa bikin video gitu sejam selesai." → "Pakai template, Pak?" → "Nggak tahu. Pokoknya bagus."' },
  { id: 8, group: "Tidak paham, tapi yakin", name: "AI ajaib", example: '"Pakai AI aja, kan sekarang semua bisa." → "AI-nya berbayar, Pak." → "Cari yang gratis. Kamu kan pintar."' },
  { id: 9, group: "Revisi dan brief yang berubah", name: 'Revisi "dikit"', example: '"Revisi dikit aja ya." → (file "final revisi tujuh fix banget") → "Tapi balik ke yang pertama deh."' },
  { id: 10, group: "Revisi dan brief yang berubah", name: "Brief yang bergeser", example: '"Kemarin saya bilang elegan, ya?" → "Iya, Pak." → "Sekarang ramai. Tapi tetap elegan."' },
  { id: 11, group: "Revisi dan brief yang berubah", name: "Semua masuk satu poster", example: '"Masukin harga, promo, alamat, nomor WA, testimoni, sama foto saya." → "Ukurannya kecil, Pak." → "Logonya juga dibesarin."' },
  { id: 12, group: "Revisi dan brief yang berubah", name: "Jualan tapi jangan jualan", example: '"Kontennya jangan kelihatan jualan." → "Siap, Pak." → "Tapi harus langsung laku."' },
  { id: 13, group: "Jam kerja dan tugas di luar job desc", name: "Chat malam", example: '(jam sebelas kurang tiga belas malam) "Maaf ganggu, cuma sebentar." → (pesan suara empat menit) → "Besok pagi ya. Pagi banget."' },
  { id: 14, group: "Jam kerja dan tugas di luar job desc", name: "Satu orang, satu divisi", example: '"Kamu admin sosmed kan? Sekalian foto produk." → "Siap, Pak." → "Sama live jualan jam sembilan malam. Besok masuk jam delapan ya."' },
  { id: 15, group: "Jam kerja dan tugas di luar job desc", name: '"Kita kan keluarga"', example: '"Lembur sedikit ya, kita kan keluarga." → "Lemburnya dibayar, Pak?" → "Masa sama keluarga hitung-hitungan."' },
  { id: 16, group: "Jam kerja dan tugas di luar job desc", name: "Bayaran pengalaman", example: '"Di sini kamu belajar banyak, itu lebih mahal dari gaji." → "Kalau bisa, sebagian dalam bentuk gaji, Pak." → "Nah, itu mental yang harus dibenahi."' },
  { id: 17, group: "Kredit dan kesalahan", name: "Sukses = ide bos", example: '(konten tembus seratus ribu views) "Tuh kan, ide saya bagus." → "Itu ide saya, Pak." → "Iya, tapi kan saya yang izinkan."' },
  { id: 18, group: "Kredit dan kesalahan", name: "Gagal = salah bawahan", example: '"Kenapa sepi? Kamu nggak serius." → "Itu persis seperti yang Bapak minta." → "Kenapa nggak diingatkan kalau ide saya jelek?"' },
  { id: 19, group: "Kredit dan kesalahan", name: "Tidak dihargai", example: '"Lumayan sepuluh ribu views." → "Itu naik tiga kali lipat, Pak." → "Yang sejuta kapan?"' },
  { id: 20, group: "Banding-bandingkan", name: "Toko sebelah", example: '"Toko sebelah sejuta views. Bikin yang sama." → "Itu pakai artis, Pak." → "Kita pakai kamu aja. Kamu lucu kok."' },
  { id: 21, group: "Banding-bandingkan", name: "Bos jadi model", example: '"Pakai wajah saya biar personal." → (setelah tayang) "Kok views-nya turun?" → Panda diam.' },
  { id: 22, group: "Viral dan target tak masuk akal", name: "Tren basi", example: '"Bikin yang lagi tren itu, joget yang kemarin." → "Itu tren bulan lalu, Pak." → "Nggak apa-apa. Grup keluarga juga baru lihat."' },
  { id: 23, group: "Viral dan target tak masuk akal", name: "Satu video, semua platform", example: '"Upload ke video pendek, foto, sama video panjang." → "Ukurannya beda-beda, Pak." → "Ya dipotong aja. Muka saya jangan."' },
  { id: 24, group: "Viral dan target tak masuk akal", name: "Posting sepuluh kali sehari", example: '"Mulai sekarang posting sehari sepuluh kali." → "Bahannya dari mana, Pak?" → "Foto produk kemarin. Dari sudut lain."' },
  { id: 25, group: "Viral dan target tak masuk akal", name: "Giveaway pelit", example: '"Bikin giveaway biar followers naik." → "Hadiahnya apa, Pak?" → "Stiker logo. Pemenangnya tiga orang."' },
  { id: 26, group: "Viral dan target tak masuk akal", name: "Endorse bayar produk", example: '"Endorse artis itu, bayar pakai produk aja." → "Followers-nya dua juta, Pak." → "Kasih dua kotak kalau gitu."' },
  { id: 27, group: "Tidak paham, tapi yakin", name: "Link di bio", example: '"Kok nggak ada yang klik link-nya?" → "Link-nya di bio, Pak." → "Pindahin ke tengah video. Yang gede."' },
  { id: 28, group: "Tidak paham, tapi yakin", name: "Nomor satu di Google", example: '"Website harus nomor satu di Google minggu ini." → "SEO butuh berbulan-bulan, Pak." → "Ketik nama toko kita. Muncul kan?"' },
  { id: 29, group: "Tidak paham, tapi yakin", name: "Iklan harus muncul di HP bos", example: '"Kok iklannya nggak muncul di HP saya?" → "Targetnya anak muda, Pak." → "Saya juga muda. Atur ulang."' },
  { id: 30, group: "Tidak paham, tapi yakin", name: "Istilah baru dari seminar", example: '"Mulai sekarang kita pakai funnel." → "Funnel yang mana, Pak?" → "Yang kayak corong. Pokoknya corong."' },
  { id: 31, group: "Tidak paham, tapi yakin", name: "Angka dibaca terbalik", example: '"Bounce rate sembilan puluh persen, bagus kan?" → "Artinya orang langsung kabur, Pak." → "Tapi kan tinggi."' },
  { id: 32, group: "Revisi dan brief yang berubah", name: "Kurang wow", example: '"Desainnya kurang wow." → "Wow-nya di bagian mana, Pak?" → "Nggak tahu. Pokoknya nanti saya bilang wow."' },
  { id: 33, group: "Revisi dan brief yang berubah", name: "Revisi dari istri", example: '"Kata istri saya warnanya norak." → "Kemarin Bapak yang pilih, Pak." → "Iya, tapi istri saya yang lihat."' },
  { id: 34, group: "Revisi dan brief yang berubah", name: "Semua warna, semua huruf", example: '"Hurufnya yang tulisan tangan, warnanya pelangi." → "Nanti susah dibaca, Pak." → "Nggak apa-apa. Yang penting rame."' },
  { id: 35, group: "Revisi dan brief yang berubah", name: "Deadline kemarin", example: '"Poster buat promo minggu depan ya." → "Promonya mulai kapan, Pak?" → "Kemarin."' },
  { id: 36, group: "Revisi dan brief yang berubah", name: "Approval yang hilang", example: '"Kirim ke saya dulu sebelum posting." → (tiga hari tak dibalas) → "Kok belum posting? Telat terus kamu."' },
  { id: 37, group: "Revisi dan brief yang berubah", name: "Rapat untuk satu caption", example: '"Kita rapat dulu bahas caption." → (dua jam kemudian) → "Oke. Captionnya promo hari ini."' },
  { id: 38, group: "Jam kerja dan tugas di luar job desc", name: "Cuti tapi standby", example: '"Silakan cuti, kamu berhak." → "Terima kasih, Pak." → "HP jangan dimatikan. Laptop dibawa."' },
  { id: 39, group: "Jam kerja dan tugas di luar job desc", name: "Live sampai stok habis", example: '"Live-nya sampai stok habis ya." → "Stoknya lima ratus, Pak." → "Makanya bawa bantal."' },
  { id: 40, group: "Jam kerja dan tugas di luar job desc", name: "Progress tiap lima menit", example: '"Sudah sampai mana?" → "Baru lima menit, Pak." → "Lho, belum selesai?"' },
  { id: 41, group: "Jam kerja dan tugas di luar job desc", name: "Gaji mundur, target tetap", example: '"Gajian mundur seminggu ya." → "Targetnya juga mundur, Pak?" → "Target tetap. Itu beda."' },
  { id: 42, group: "Jam kerja dan tugas di luar job desc", name: "Balas chat dalam semenit", example: '"Chat pelanggan dibalas maksimal semenit." → "Termasuk jam dua pagi, Pak?" → "Pelanggan kan nggak kenal jam."' },
  { id: 43, group: "Kredit dan kesalahan", name: "Salah ketik yang viral", example: '"Siapa yang salah tulis harga?" → "Saya, Pak. Tapi videonya viral." → "Kalau gitu, salah lagi besok."' },
  { id: 44, group: "Kredit dan kesalahan", name: "Komentar jelek dihapus", example: '"Ada yang komen jelek. Hapus." → "Itu pelanggan komplain, Pak." → "Blokir sekalian. Biar rating bagus."' },
  { id: 45, group: "Kredit dan kesalahan", name: "Password tanggal lahir", example: '"Akun kita kok dibajak?" → "Passwordnya tanggal lahir Bapak, Pak." → "Itu rahasia. Cuma grup keluarga yang tahu."' },
  { id: 46, group: "Banding-bandingkan", name: "Contek toko sebelah", example: '"Tiru desain toko sebelah, ganti logo." → "Nanti dibilang plagiat, Pak." → "Warnanya dibalik. Beres."' },
  { id: 47, group: "Banding-bandingkan", name: "Iklan ala brand besar", example: '"Bikin iklan kayak iklan minuman di TV." → "Itu biayanya miliaran, Pak." → "Kita kecil. Cukup mirip aja."' },
  { id: 48, group: "Alat dan fasilitas", name: "Jernih kayak bioskop", example: '"Videonya harus jernih kayak bioskop." → "Kamera HP saya retak, Pak." → "Rekam dari bagian yang nggak retak."' },
  { id: 49, group: "Alat dan fasilitas", name: "Studio di gudang", example: '"Studionya pakai gudang belakang aja." → "Ada karung beras, Pak." → "Bagus. Kesannya natural."' },
  { id: 50, group: "Alat dan fasilitas", name: "Aplikasi gratisan", example: '"Pakai aplikasi edit yang gratis." → "Nanti ada watermark-nya, Pak." → "Nggak apa-apa. Biar kelihatan profesional."' },
];

export function getPattern(id: number): SkitPattern {
  const p = SKIT_PATTERNS.find((x) => x.id === id);
  if (!p) throw new Error(`pola skit ${id} tidak ada (1–${SKIT_PATTERNS.length})`);
  return p;
}
