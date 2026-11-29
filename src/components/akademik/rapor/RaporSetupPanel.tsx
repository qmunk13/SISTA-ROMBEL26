import React, { useState, useEffect } from 'react';
import Swal from 'sweetalert2';
import {
  DPL_DIMENSIONS,
  DplPredikat,
  RaporIdentitasSekolah,
  RaporKktpConfig,
  RaporKokurikulerConfig,
  getDefaultIdentitasSekolah,
  getDefaultKktpConfig,
  getDefaultKokurikulerConfig,
  getDefaultTpsForMapel,
  getStudentOverrideKey,
  getStudentOverridesMap,
  resolveRealTpsForMapel,
  saveIdentitasSekolah,
  saveKktpConfig,
  saveKokurikulerConfig,
  saveStudentOverride,
  saveTpForMapel,
} from '../../../lib/raporMerdekaEngine';
import { formatClassLabel } from '../../../lib/utils';
import { BookOpen, Building2, CheckCircle2, Compass, FileEdit, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';

interface SetupPanelProps {
  settings: any;
  teachers: any[];
  selectedClass: string;
  selectedSemester: 'Ganjil' | 'Genap';
  classMapelList: string[];
  classStudents: any[];
  currentStudent: any;
}

export const RaporSetupPanel: React.FC<SetupPanelProps> = ({
  settings,
  teachers,
  selectedClass,
  selectedSemester,
  classMapelList,
  classStudents,
  currentStudent,
}) => {
  const [subTab, setSubTab] = useState<'identitas' | 'kokurikuler' | 'tp' | 'kktp' | 'catatan'>('identitas');

  // 1. Identitas Sekolah state
  const [identitasForm, setIdentitasForm] = useState<RaporIdentitasSekolah>(() =>
    getDefaultIdentitasSekolah(settings, teachers)
  );

  // 2. Kokurikuler state
  const [kokuForm, setKokuForm] = useState<RaporKokurikulerConfig>(() => getDefaultKokurikulerConfig());

  // 2b. KKTP state
  const [kktpForm, setKktpForm] = useState<RaporKktpConfig>(() => getDefaultKktpConfig());

  // 3. TP per Mapel state
  const [tpMapel, setTpMapel] = useState<string>(classMapelList[0] || '');
  const [tpItems, setTpItems] = useState<string[]>([]);

  useEffect(() => {
    if (classMapelList.length > 0 && (!tpMapel || !classMapelList.includes(tpMapel))) {
      setTpMapel(classMapelList[0]);
    } else if (classMapelList.length === 0) {
      setTpMapel('');
    }
  }, [classMapelList, tpMapel]);

  useEffect(() => {
    if (!tpMapel) {
      setTpItems([]);
      return;
    }
    const realTps = resolveRealTpsForMapel(selectedClass, selectedSemester, tpMapel);
    setTpItems(realTps.length > 0 ? realTps : getDefaultTpsForMapel(tpMapel));
  }, [selectedClass, selectedSemester, tpMapel]);

  // 4. Catatan Wali & Keputusan per Siswa state
  const [overridesMap, setOverridesMap] = useState(() => getStudentOverridesMap());

  const handleSaveIdentitas = (e: React.FormEvent) => {
    e.preventDefault();
    saveIdentitasSekolah(identitasForm);
    Swal.fire({
      icon: 'success',
      title: 'Identitas Rapor Disimpan',
      text: 'Pengaturan identitas sekolah dan tanggal pembagian rapor berhasil diterapkan ke seluruh cetakan rapor.',
      timer: 1800,
      showConfirmButton: false,
    });
  };

  const handleToggleDimension = (dimId: string) => {
    const exists = kokuForm.dimensiList.find((d) => d.dimensiId === dimId);
    if (exists) {
      setKokuForm({
        ...kokuForm,
        dimensiList: kokuForm.dimensiList.filter((d) => d.dimensiId !== dimId),
      });
    } else {
      const def = DPL_DIMENSIONS.find((d) => d.id === dimId);
      if (!def) return;
      setKokuForm({
        ...kokuForm,
        dimensiList: [
          ...kokuForm.dimensiList,
          { dimensiId: dimId, subdimensi: [def.subdimensi[0]], defaultPredikat: 'cakap' },
        ],
      });
    }
  };

  const handleToggleSubdimensi = (dimId: string, sub: string) => {
    setKokuForm({
      ...kokuForm,
      dimensiList: kokuForm.dimensiList.map((item) => {
        if (item.dimensiId !== dimId) return item;
        const has = item.subdimensi.includes(sub);
        const nextSubs = has ? item.subdimensi.filter((s) => s !== sub) : [...item.subdimensi, sub];
        return { ...item, subdimensi: nextSubs.length > 0 ? nextSubs : [sub] };
      }),
    });
  };

  const handleSaveKokurikuler = (e: React.FormEvent) => {
    e.preventDefault();
    if (kokuForm.dimensiList.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Pilih Dimensi',
        text: 'Minimal pilih 1 Dimensi Profil Lulusan (DPL) untuk narasi Kokurikuler.',
      });
      return;
    }
    saveKokurikulerConfig(kokuForm);
    Swal.fire({
      icon: 'success',
      title: 'Kokurikuler 2025 Tersimpan',
      text: 'Konfigurasi tema & 8 Dimensi Profil Lulusan langsung diterapkan ke rapor siswa.',
      timer: 1800,
      showConfirmButton: false,
    });
  };

  const handleSaveTp = () => {
    if (!tpMapel) return;
    saveTpForMapel(selectedClass, selectedSemester, tpMapel, tpItems);
    Swal.fire({
      icon: 'success',
      title: 'Data TP Tersimpan',
      text: `Tujuan Pembelajaran untuk ${tpMapel} (${formatClassLabel(selectedClass, true)} - ${selectedSemester}) telah disimpan.`,
      timer: 1800,
      showConfirmButton: false,
    });
  };

  const handleUpdateStudentOverride = (
    studentId: string,
    patch: {
      catatanWaliKelas?: string;
      keputusanKenaikan?: string;
      kokurikulerOverall?: 'sangat baik' | 'baik' | 'cukup';
      kokurikulerPredikatMap?: Record<string, DplPredikat>;
    }
  ) => {
    saveStudentOverride(studentId, selectedSemester, patch);
    setOverridesMap(getStudentOverridesMap());
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-5 text-slate-900 no-print">
      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-4">
        {[
          { id: 'identitas', label: 'Identitas Sekolah & Tanggal', icon: Building2 },
          { id: 'kokurikuler', label: 'Kokurikuler (8 DPL 2025)', icon: Compass },
          { id: 'tp', label: 'Data TP Mapel (Capaian)', icon: BookOpen },
          { id: 'kktp', label: 'KKM & Rentang KKTP', icon: SlidersHorizontal },
          { id: 'catatan', label: 'Catatan Wali & Keputusan', icon: FileEdit },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id as any)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
                active
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. IDENTITAS SEKOLAH */}
      {subTab === 'identitas' && (
        <form onSubmit={handleSaveIdentitas} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nama Satuan Pendidikan</label>
              <input
                type="text"
                value={identitasForm.namaSekolah}
                onChange={(e) => setIdentitasForm({ ...identitasForm, namaSekolah: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">NPSN</label>
              <input
                type="text"
                value={identitasForm.npsn}
                onChange={(e) => setIdentitasForm({ ...identitasForm, npsn: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">NIS / NSS / NDS</label>
              <input
                type="text"
                value={identitasForm.nisNssNds}
                onChange={(e) => setIdentitasForm({ ...identitasForm, nisNssNds: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Alamat Sekolah</label>
              <input
                type="text"
                value={identitasForm.alamatSekolah}
                onChange={(e) => setIdentitasForm({ ...identitasForm, alamatSekolah: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Kode Pos</label>
                <input
                  type="text"
                  value={identitasForm.kodePos}
                  onChange={(e) => setIdentitasForm({ ...identitasForm, kodePos: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Telepon</label>
                <input
                  type="text"
                  value={identitasForm.telp}
                  onChange={(e) => setIdentitasForm({ ...identitasForm, telp: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Kelurahan / Desa</label>
              <input
                type="text"
                value={identitasForm.kelurahan}
                onChange={(e) => setIdentitasForm({ ...identitasForm, kelurahan: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Kecamatan</label>
              <input
                type="text"
                value={identitasForm.kecamatan}
                onChange={(e) => setIdentitasForm({ ...identitasForm, kecamatan: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Kota / Kabupaten</label>
              <input
                type="text"
                value={identitasForm.kota}
                onChange={(e) => setIdentitasForm({ ...identitasForm, kota: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Provinsi</label>
              <input
                type="text"
                value={identitasForm.provinsi}
                onChange={(e) => setIdentitasForm({ ...identitasForm, provinsi: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Website</label>
              <input
                type="text"
                value={identitasForm.website}
                onChange={(e) => setIdentitasForm({ ...identitasForm, website: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">E-mail Sekolah</label>
              <input
                type="text"
                value={identitasForm.email}
                onChange={(e) => setIdentitasForm({ ...identitasForm, email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Format Jenjang Sampul</label>
              <select
                value={identitasForm.jenjangLabel}
                onChange={(e) => setIdentitasForm({ ...identitasForm, jenjangLabel: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
              >
                <option value="AUTO">Otomatis sesuai Kelas (SD / SMP / SMA)</option>
                <option value="PKBM">Kesetaraan PKBM (Paket A / B / C)</option>
                <option value="SD">Sekolah Dasar (SD)</option>
                <option value="SMP">Sekolah Menengah Pertama (SMP)</option>
                <option value="SMA">Sekolah Menengah Atas (SMA)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tanggal Identitas Masuk</label>
              <input
                type="text"
                value={identitasForm.tanggalIdentitas}
                onChange={(e) => setIdentitasForm({ ...identitasForm, tanggalIdentitas: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="14 Juli 2025"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tgl Rapor Sem 1</label>
                <input
                  type="text"
                  value={identitasForm.tanggalRaporSem1}
                  onChange={(e) => setIdentitasForm({ ...identitasForm, tanggalRaporSem1: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tgl Rapor Sem 2</label>
                <input
                  type="text"
                  value={identitasForm.tanggalRaporSem2}
                  onChange={(e) => setIdentitasForm({ ...identitasForm, tanggalRaporSem2: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Nama Kepala Sekolah</label>
              <input
                type="text"
                value={identitasForm.namaKepalaSekolah}
                onChange={(e) => setIdentitasForm({ ...identitasForm, namaKepalaSekolah: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">NIP Kepala Sekolah</label>
              <input
                type="text"
                value={identitasForm.nipKepalaSekolah}
                onChange={(e) => setIdentitasForm({ ...identitasForm, nipKepalaSekolah: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition"
            >
              <Save size={15} />
              <span>Simpan Identitas Sekolah</span>
            </button>
          </div>
        </form>
      )}

      {/* 2. KOKURIKULER 8 DIMENSI PROFIL LULUSAN */}
      {subTab === 'kokurikuler' && (
        <form onSubmit={handleSaveKokurikuler} className="space-y-4 text-xs">
          <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900">
            Format Kokurikuler merujuk pada <strong>Panduan E-Rapor Kemendikdasmen 2025</strong> menggunakan{' '}
            <strong>8 Dimensi Profil Lulusan (DPL)</strong> &amp; predikat subdimensi (<em>mahir / cakap / berkembang</em>).
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tema Kokurikuler</label>
              <input
                type="text"
                value={kokuForm.tema}
                onChange={(e) => setKokuForm({ ...kokuForm, tema: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nama Kegiatan Kokurikuler</label>
              <input
                type="text"
                value={kokuForm.namaKegiatan}
                onChange={(e) => setKokuForm({ ...kokuForm, namaKegiatan: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="Contoh: Gerakan 7KAIH / Proyek Kewirausahaan"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="block font-bold text-slate-800">Pilih Dimensi Profil Lulusan &amp; Subdimensi</label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {DPL_DIMENSIONS.map((dim) => {
                const selected = kokuForm.dimensiList.find((d) => d.dimensiId === dim.id);
                return (
                  <div
                    key={dim.id}
                    className={`p-3.5 rounded-2xl border transition ${
                      selected ? 'border-indigo-400 bg-indigo-50/40' : 'border-slate-200 bg-slate-50/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 font-bold text-slate-900 cursor-pointer capitalize">
                        <input
                          type="checkbox"
                          checked={!!selected}
                          onChange={() => handleToggleDimension(dim.id)}
                          className="rounded text-indigo-600"
                        />
                        <span>{dim.name}</span>
                      </label>

                      {selected && (
                        <select
                          value={selected.defaultPredikat}
                          onChange={(e) =>
                            setKokuForm({
                              ...kokuForm,
                              dimensiList: kokuForm.dimensiList.map((item) =>
                                item.dimensiId === dim.id
                                  ? { ...item, defaultPredikat: e.target.value as DplPredikat }
                                  : item
                              ),
                            })
                          }
                          className="px-2 py-1 rounded-lg border border-indigo-300 bg-white text-[11px] font-bold"
                        >
                          <option value="mahir">Mahir</option>
                          <option value="cakap">Cakap</option>
                          <option value="berkembang">Berkembang</option>
                        </select>
                      )}
                    </div>

                    {selected && (
                      <div className="mt-2.5 pl-5 flex flex-wrap gap-1.5">
                        {dim.subdimensi.map((sub) => {
                          const subActive = selected.subdimensi.includes(sub);
                          return (
                            <button
                              type="button"
                              key={sub}
                              onClick={() => handleToggleSubdimensi(dim.id, sub)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                                subActive
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {sub}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition"
            >
              <Save size={15} />
              <span>Simpan Konfigurasi Kokurikuler</span>
            </button>
          </div>
        </form>
      )}

      {/* 3. DATA TP PER MAPEL */}
      {subTab === 'tp' && (
        <div className="space-y-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-sm text-slate-900">
                Tujuan Pembelajaran (TP) — {formatClassLabel(selectedClass, true)} ({selectedSemester})
              </h4>
              <p className="text-slate-500">
                Deskripsi TP ini digunakan otomatis untuk menyusun 2 kalimat Capaian Kompetensi (Tertinggi &amp; Perlu Bimbingan) di Rapor.
              </p>
            </div>
            <select
              value={tpMapel}
              onChange={(e) => setTpMapel(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 font-bold bg-white"
            >
              {classMapelList.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5">
            {tpItems.map((tp, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <span className="px-2.5 py-2 rounded-xl bg-slate-100 font-mono font-bold text-slate-600 shrink-0">
                  TP {idx + 1}
                </span>
                <input
                  type="text"
                  value={tp}
                  onChange={(e) => {
                    const next = [...tpItems];
                    next[idx] = e.target.value;
                    setTpItems(next);
                  }}
                  placeholder="Contoh: memahami gagasan utama dalam teks bacaan..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setTpItems(tpItems.filter((_, i) => i !== idx))}
                  className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 border border-slate-200"
                  title="Hapus TP"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTpItems([...tpItems, ''])}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-800"
            >
              <Plus size={14} />
              <span>Tambah Baris TP</span>
            </button>

            <button
              type="button"
              onClick={handleSaveTp}
              className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition"
            >
              <Save size={15} />
              <span>Simpan TP {tpMapel}</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. CATATAN WALI KELAS & KEPUTUSAN PER SISWA */}
      {subTab === 'catatan' && (
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-bold text-sm text-slate-900">
                Catatan Wali Kelas, Predikat Kokurikuler &amp; Keputusan ({selectedSemester})
              </h4>
              <p className="text-slate-500">
                Setiap perubahan langsung tersimpan otomatis untuk cetakan rapor siswa.
              </p>
            </div>
            {currentStudent && (
              <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 font-bold flex items-center gap-1">
                <CheckCircle2 size={13} /> Aktif: {currentStudent.name}
              </span>
            )}
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-200">
                  <th className="p-2.5 w-10 text-center">No</th>
                  <th className="p-2.5 w-48">Nama Siswa</th>
                  <th className="p-2.5 w-36">Capaian Kokurikuler</th>
                  {selectedSemester === 'Genap' && <th className="p-2.5 w-52">Keputusan (Sem 2)</th>}
                  <th className="p-2.5">Catatan Wali Kelas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {classStudents.map((st, idx) => {
                  const key = getStudentOverrideKey(st.id || st.nisn || 's', selectedSemester);
                  const ov = overridesMap[key] || {};
                  return (
                    <tr key={st.id || idx} className="hover:bg-slate-50">
                      <td className="p-2.5 text-center font-mono">{idx + 1}</td>
                      <td className="p-2.5 font-bold text-slate-900">{st.name}</td>
                      <td className="p-2.5">
                        <select
                          value={ov.kokurikulerOverall || 'baik'}
                          onChange={(e) =>
                            handleUpdateStudentOverride(st.id || st.nisn, {
                              kokurikulerOverall: e.target.value as any,
                            })
                          }
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                        >
                          <option value="sangat baik">Sangat Baik</option>
                          <option value="baik">Baik</option>
                          <option value="cukup">Cukup</option>
                        </select>
                      </td>
                      {selectedSemester === 'Genap' && (
                        <td className="p-2.5">
                          <input
                            type="text"
                            value={ov.keputusanKenaikan || ''}
                            onChange={(e) =>
                              handleUpdateStudentOverride(st.id || st.nisn, {
                                keputusanKenaikan: e.target.value,
                              })
                            }
                            placeholder="Otomatis / isi manual..."
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                          />
                        </td>
                      )}
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={ov.catatanWaliKelas || ''}
                          onChange={(e) =>
                            handleUpdateStudentOverride(st.id || st.nisn, {
                              catatanWaliKelas: e.target.value,
                            })
                          }
                          placeholder={`Catatan untuk ${st.name}...`}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* 4. KKM & RENTANG KKTP */}
      {subTab === 'kktp' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveKktpConfig(kktpForm);
            Swal.fire({
              icon: 'success',
              title: 'KKM & KKTP Tersimpan',
              text: 'Rentang predikat dan batas ketuntasan langsung diterapkan pada perhitungan rapor dan grafik nilai.',
              timer: 1800,
              showConfirmButton: false,
            });
          }}
          className="space-y-4 text-xs"
        >
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-700">
            Atur <strong>Kriteria Ketercapaian Tujuan Pembelajaran (KKTP)</strong> dan rentang nilai predikat untuk narasi otomatis Capaian Kompetensi &amp; grafik rapor.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Batas Tuntas (KKTP)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={kktpForm.kktpBatasTuntas}
                onChange={(e) => setKktpForm({ ...kktpForm, kktpBatasTuntas: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-emerald-700 mb-1">Minimal Sangat Baik (A)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={kktpForm.sangatBaikMin}
                onChange={(e) => setKktpForm({ ...kktpForm, sangatBaikMin: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-blue-700 mb-1">Minimal Baik (B)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={kktpForm.baikMin}
                onChange={(e) => setKktpForm({ ...kktpForm, baikMin: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-amber-700 mb-1">Minimal Cukup (C)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={kktpForm.cukupMin}
                onChange={(e) => setKktpForm({ ...kktpForm, cukupMin: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-200">
                  <th className="p-2.5">Predikat Capaian</th>
                  <th className="p-2.5 text-center">Huruf</th>
                  <th className="p-2.5 text-center">Rentang Nilai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="p-2.5 font-bold text-emerald-700">Sangat Baik</td>
                  <td className="p-2.5 text-center font-mono font-bold">A</td>
                  <td className="p-2.5 text-center font-mono">{kktpForm.sangatBaikMin} – 100</td>
                </tr>
                <tr>
                  <td className="p-2.5 font-bold text-blue-700">Baik</td>
                  <td className="p-2.5 text-center font-mono font-bold">B</td>
                  <td className="p-2.5 text-center font-mono">
                    {kktpForm.baikMin} – {Math.max(kktpForm.baikMin, kktpForm.sangatBaikMin - 1)}
                  </td>
                </tr>
                <tr>
                  <td className="p-2.5 font-bold text-amber-700">Cukup</td>
                  <td className="p-2.5 text-center font-mono font-bold">C</td>
                  <td className="p-2.5 text-center font-mono">
                    {kktpForm.cukupMin} – {Math.max(kktpForm.cukupMin, kktpForm.baikMin - 1)}
                  </td>
                </tr>
                <tr>
                  <td className="p-2.5 font-bold text-rose-700">Perlu Bimbingan</td>
                  <td className="p-2.5 text-center font-mono font-bold">D</td>
                  <td className="p-2.5 text-center font-mono">0 – {Math.max(0, kktpForm.cukupMin - 1)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition"
            >
              <Save size={15} />
              <span>Simpan Rentang KKTP</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
