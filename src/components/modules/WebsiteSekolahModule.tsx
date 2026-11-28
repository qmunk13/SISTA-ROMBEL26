import React, { useState, useEffect } from 'react';
import { Globe, Megaphone, Newspaper, Image, FileDown, Camera, Volume2, MessageCircle, MessageSquare, Plus, Trash2 } from 'lucide-react';
const MadingBeritaPage = React.lazy(() => import('../../pages/MadingBeritaPage'));
import CmsPublikTab from '../pengaturan/CmsPublikTab';
import MediaUnduhanTab from '../pengaturan/MediaUnduhanTab';
import BelSekolahModule from './BelSekolahModule';
const WhatsAppPage = React.lazy(() => import('../../pages/WhatsAppPage'));
import { db } from '../../data/db';

interface WebsiteSekolahModuleProps {
  initialSubTab?: string;
}

const WEB_TABS = [
  { id: 'pengumuman', label: 'Pengumuman', icon: Megaphone },
  { id: 'berita', label: 'Berita', icon: Newspaper },
  { id: 'banner', label: 'Banner', icon: Image },
  { id: 'berkas', label: 'Berkas & Dokumen', icon: FileDown },
  { id: 'galeri', label: 'Galeri Foto Sekolah', icon: Camera },
  { id: 'suara-komunitas', label: 'Suara Komunitas', icon: MessageSquare },
  { id: 'bel-sekolah', label: 'Bel Sekolah', icon: Volume2 },
  { id: 'whatsapp', label: 'WhatsApp Gateway', icon: MessageCircle },
];

export default function WebsiteSekolahModule({ initialSubTab = 'pengumuman' }: WebsiteSekolahModuleProps) {
  const [activeSub, setActiveSub] = useState<string>(initialSubTab || 'pengumuman');
  const [suaraList, setSuaraList] = useState<any[]>(() => {
    const saved = db.get<any>('suara_komunitas') || db.get<any>('SUARA_KOMUNITAS');
    return Array.isArray(saved) ? saved : [];
  });
  const [newNama, setNewNama] = useState('');
  const [newPeran, setNewPeran] = useState('Wali Murid');
  const [newTeks, setNewTeks] = useState('');

  useEffect(() => {
    if (initialSubTab) {
      setActiveSub(initialSubTab);
    }
  }, [initialSubTab]);

  const handleAddSuara = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNama.trim() || !newTeks.trim()) return;
    const item = {
      id: `SK-${Date.now().toString().slice(-5)}`,
      nama: newNama.trim(),
      peran: newPeran,
      teks: newTeks.trim(),
      createdAt: new Date().toISOString()
    };
    const updated = [item, ...suaraList];
    setSuaraList(updated);
    db.set('suara_komunitas', updated);
    db.set('SUARA_KOMUNITAS', updated, { skipPush: true });
    setNewNama('');
    setNewTeks('');
  };

  return (
    <div className="space-y-5 w-full pb-12 animate-in fade-in">
      <div className="bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4 no-print">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center border border-sky-100 shadow-2xs shrink-0">
            <Globe size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">33. Website Sekolah & Bel Otomatis</h1>
            <p className="text-xs text-slate-500 font-medium">
              Kelola Pengumuman, Berita, Banner Beranda, Berkas Unduhan, Galeri Foto, Suara Komunitas, dan Jadwal Bel Sekolah.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {WEB_TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeSub === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveSub(t.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                }`}
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {(activeSub === 'pengumuman' || activeSub === 'berita') && (
        <React.Suspense fallback={<div className="p-8 text-center text-xs font-bold text-slate-400">Memuat modul berita...</div>}>
          <MadingBeritaPage />
        </React.Suspense>
      )}
      {activeSub === 'banner' && <CmsPublikTab />}
      {(activeSub === 'berkas' || activeSub === 'galeri') && <MediaUnduhanTab />}
      {activeSub === 'suara-komunitas' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
          <div>
            <h2 className="text-base font-black text-slate-900">Moderasi Suara Komunitas, Testimoni & Aspirasi Publik</h2>
            <p className="text-xs text-slate-500">Data tersimpan pada Sheet <code className="font-mono font-bold text-sky-700">SUARA_KOMUNITAS</code> dan tampil di Portal Publik.</p>
          </div>

          <form onSubmit={handleAddSuara} className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs">
            <input
              type="text"
              required
              placeholder="Nama Pengirim *"
              value={newNama}
              onChange={(e) => setNewNama(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold"
            />
            <select
              value={newPeran}
              onChange={(e) => setNewPeran(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold"
            >
              <option value="Wali Murid">Wali Murid</option>
              <option value="Alumni">Alumni</option>
              <option value="Tutor / Guru">Tutor / Guru</option>
              <option value="Siswa">Siswa</option>
              <option value="Tokoh Masyarakat">Tokoh Masyarakat</option>
            </select>
            <input
              type="text"
              required
              placeholder="Aspirasi / Testimoni *"
              value={newTeks}
              onChange={(e) => setNewTeks(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl"
            />
            <button type="submit" className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer">
              <Plus size={14} />
              <span>Tambah Testimoni</span>
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 font-extrabold uppercase text-[10px]">
                <tr>
                  <th className="p-3">ID</th>
                  <th className="p-3">Nama</th>
                  <th className="p-3">Peran</th>
                  <th className="p-3">Pesan / Testimoni</th>
                  <th className="p-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suaraList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-400 font-semibold">
                      Belum ada testimoni/suara komunitas tercatat di Sheet SUARA_KOMUNITAS.
                    </td>
                  </tr>
                ) : (
                  suaraList.map((s: any, idx: number) => (
                    <tr key={s.id || idx} className="hover:bg-slate-50">
                      <td className="p-3 font-mono font-bold text-sky-700">{s.id || `SK-${idx + 1}`}</td>
                      <td className="p-3 font-bold text-slate-900">{s.nama}</td>
                      <td className="p-3">{s.peran}</td>
                      <td className="p-3 text-slate-600">{s.teks}</td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => {
                            const updated = suaraList.filter((_: any, i: number) => i !== idx);
                            setSuaraList(updated);
                            db.set('suara_komunitas', updated);
                            db.set('SUARA_KOMUNITAS', updated, { skipPush: true });
                          }}
                          className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {activeSub === 'bel-sekolah' && <BelSekolahModule />}
      {activeSub === 'whatsapp' && (
        <React.Suspense fallback={<div className="p-8 text-center text-xs font-bold text-slate-400">Memuat modul WhatsApp...</div>}>
          <WhatsAppPage />
        </React.Suspense>
      )}
    </div>
  );
}
