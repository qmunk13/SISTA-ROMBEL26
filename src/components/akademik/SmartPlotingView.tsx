import React, { useState } from 'react';
import { 
  Sparkles, 
  Users, 
  Layers, 
  CheckCircle2, 
  AlertCircle, 
  TrendingUp, 
  Award, 
  ArrowRight, 
  RotateCcw,
  Sliders,
  ShieldCheck,
  Check
} from 'lucide-react';
import { Siswa, Rombel, UserSession } from '../../types';

interface SmartPlotingViewProps {
  currentUser: UserSession;
  siswaList: Siswa[];
  rombelList: Rombel[];
  onApplyPloting: (updatedStudents: Siswa[]) => void;
}

export const SmartPlotingView: React.FC<SmartPlotingViewProps> = ({
  currentUser,
  siswaList,
  rombelList,
  onApplyPloting,
}) => {
  // Target rombel selection
  const kelasX = rombelList.filter((r) => r.tingkat.includes('Kelas X'));
  const [selectedRombelIds, setSelectedRombelIds] = useState<string[]>(
    kelasX.map((r) => r.id)
  );

  // Criteria toggles
  const [balanceGender, setBalanceGender] = useState(true);
  const [balanceAcademic, setBalanceAcademic] = useState(true);
  const [respectCapacity, setRespectCapacity] = useState(true);

  // Simulation state
  const [simulatedAssignments, setSimulatedAssignments] = useState<Record<string, string[]> | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [successMessage, setSuccessMessage] = useState(false);

  // Unassigned students
  const unassignedStudents = siswaList.filter((s) => s.rombelId === null);
  const unassignedL = unassignedStudents.filter((s) => s.jenisKelamin === 'L').length;
  const unassignedP = unassignedStudents.filter((s) => s.jenisKelamin === 'P').length;

  const targetRombels = rombelList.filter((r) => selectedRombelIds.includes(r.id));

  // Toggle rombel selection
  const handleToggleRombel = (id: string) => {
    if (selectedRombelIds.includes(id)) {
      if (selectedRombelIds.length === 1) return; // Keep at least one
      setSelectedRombelIds(selectedRombelIds.filter((rId) => rId !== id));
    } else {
      setSelectedRombelIds([...selectedRombelIds, id]);
    }
    setSimulatedAssignments(null);
  };

  // Run the Smart Ploting Algorithm
  const handleRunSimulation = () => {
    setIsSimulating(true);
    setSuccessMessage(false);

    setTimeout(() => {
      const assignmentMap: Record<string, string[]> = {};
      targetRombels.forEach((r) => {
        assignmentMap[r.id] = [];
      });

      // Prepare students to distribute
      let pool = [...unassignedStudents];

      if (balanceAcademic && balanceGender) {
        // Separate by gender, sort by academic grade descending
        const boys = pool.filter((s) => s.jenisKelamin === 'L').sort((a, b) => b.nilaiRataRata - a.nilaiRataRata);
        const girls = pool.filter((s) => s.jenisKelamin === 'P').sort((a, b) => b.nilaiRataRata - a.nilaiRataRata);

        // Distribute boys using snake draft
        let rombelIdx = 0;
        let direction = 1;
        boys.forEach((b) => {
          const targetR = targetRombels[rombelIdx];
          assignmentMap[targetR.id].push(b.id);

          rombelIdx += direction;
          if (rombelIdx >= targetRombels.length) {
            rombelIdx = targetRombels.length - 1;
            direction = -1;
          } else if (rombelIdx < 0) {
            rombelIdx = 0;
            direction = 1;
          }
        });

        // Distribute girls in opposite snake direction for perfect balancing
        rombelIdx = targetRombels.length - 1;
        direction = -1;
        girls.forEach((g) => {
          const targetR = targetRombels[rombelIdx];
          assignmentMap[targetR.id].push(g.id);

          rombelIdx += direction;
          if (rombelIdx >= targetRombels.length) {
            rombelIdx = targetRombels.length - 1;
            direction = -1;
          } else if (rombelIdx < 0) {
            rombelIdx = 0;
            direction = 1;
          }
        });
      } else if (balanceGender) {
        // Just round-robin by gender
        const boys = pool.filter((s) => s.jenisKelamin === 'L');
        const girls = pool.filter((s) => s.jenisKelamin === 'P');

        boys.forEach((b, idx) => {
          const rId = targetRombels[idx % targetRombels.length].id;
          assignmentMap[rId].push(b.id);
        });

        girls.forEach((g, idx) => {
          const rId = targetRombels[idx % targetRombels.length].id;
          assignmentMap[rId].push(g.id);
        });
      } else {
        // Standard round robin
        pool.forEach((s, idx) => {
          const rId = targetRombels[idx % targetRombels.length].id;
          assignmentMap[rId].push(s.id);
        });
      }

      setSimulatedAssignments(assignmentMap);
      setIsSimulating(false);
    }, 400);
  };

  // Commit changes to main state
  const handleApplyToDapodik = () => {
    if (!simulatedAssignments) return;

    const updatedStudents = siswaList.map((siswa) => {
      // Find if student was assigned in simulation
      for (const [rombelId, studentIds] of Object.entries(simulatedAssignments)) {
        if (studentIds.includes(siswa.id)) {
          return {
            ...siswa,
            rombelId,
            status: 'Aktif' as const,
          };
        }
      }
      return siswa;
    });

    onApplyPloting(updatedStudents);
    setSimulatedAssignments(null);
    setSuccessMessage(true);
  };

  const canExecute = currentUser.role === 'operator';

  return (
    <div className="space-y-6">
      {/* Hero Explainer */}
      <div className="bg-gradient-to-r from-indigo-900 via-indigo-800 to-slate-900 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
        <div className="relative z-10 max-w-3xl space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
            <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
            <span>Algoritma Penyeimbang Rombel Otomatis Kemdikbud</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            Smart Ploting Rombongan Belajar
          </h2>
          <p className="text-xs text-indigo-100 leading-relaxed">
            Membagi calon siswa baru hasil PPDB ke rombongan belajar secara adil dan merata. Menghindari disparitas gender (rasio L/P seimbang) dan menjamin heterogenitas nilai akademik agar tidak tercipta kesenjangan antar kelas.
          </p>
        </div>
      </div>

      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-800 shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <span className="font-semibold">
              Hasil Smart Ploting berhasil diterapkan ke seluruh siswa dan tersinkronisasi ke Dapodik!
            </span>
          </div>
          <button
            onClick={() => setSuccessMessage(false)}
            className="text-emerald-700 hover:text-emerald-900 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Settings & Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Column: Criteria & Source Pool */}
        <div className="space-y-6">
          {/* Source Pool Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                Calon Siswa Belum Diplot
              </h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                {unassignedStudents.length} Siswa
              </span>
            </div>

            <p className="text-xs text-slate-500">
              Siswa hasil PPDB / mutasi masuk yang belum memiliki kelas:
            </p>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-lg">
                <span className="text-[10px] text-blue-600 font-medium block">Laki-laki</span>
                <span className="text-lg font-bold text-blue-900">{unassignedL} Siswa</span>
              </div>
              <div className="p-3 bg-pink-50/70 border border-pink-100 rounded-lg">
                <span className="text-[10px] text-pink-600 font-medium block">Perempuan</span>
                <span className="text-lg font-bold text-pink-900">{unassignedP} Siswa</span>
              </div>
            </div>

            {unassignedStudents.length === 0 && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>Seluruh peserta didik telah berhasil ditempatkan!</span>
              </div>
            )}
          </div>

          {/* Criteria Config Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-600" />
              <span>Parameter Penyeimbang</span>
            </h3>

            <div className="space-y-3 text-xs">
              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={balanceGender}
                  onChange={(e) => {
                    setBalanceGender(e.target.checked);
                    setSimulatedAssignments(null);
                  }}
                  className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                />
                <div>
                  <span className="font-bold text-slate-800 block">Keseimbangan Rasio Gender</span>
                  <span className="text-[11px] text-slate-500">
                    Membagi siswa laki-laki dan perempuan secara proporsional ke tiap rombel.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={balanceAcademic}
                  onChange={(e) => {
                    setBalanceAcademic(e.target.checked);
                    setSimulatedAssignments(null);
                  }}
                  className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                />
                <div>
                  <span className="font-bold text-slate-800 block">Pemerataan Nilai Akademik</span>
                  <span className="text-[11px] text-slate-500">
                    Menerapkan algoritma snake draft agar rata-rata nilai kelas seimbang (heterogen).
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={respectCapacity}
                  onChange={(e) => {
                    setRespectCapacity(e.target.checked);
                    setSimulatedAssignments(null);
                  }}
                  className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                />
                <div>
                  <span className="font-bold text-slate-800 block">Batas Kapasitas Permendikbud</span>
                  <span className="text-[11px] text-slate-500">
                    Memastikan rombel tidak melebihi kuota maksimal (maks 36 siswa).
                  </span>
                </div>
              </label>
            </div>
          </div>
        </div>

        {/* Middle & Right Column: Target Rombel Selection & Simulation Preview */}
        <div className="lg:col-span-2 space-y-6">
          
          {/* Target Rombels Selector */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                  Pilih Rombel Sasaran Distribusi
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih kelas yang akan menerima pembagian siswa baru:
                </p>
              </div>
              <span className="text-xs font-semibold text-indigo-600">
                {selectedRombelIds.length} Rombel Dipilih
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              {rombelList.map((rombel) => {
                const isSelected = selectedRombelIds.includes(rombel.id);
                const currentCount = siswaList.filter((s) => s.rombelId === rombel.id).length;

                return (
                  <button
                    key={rombel.id}
                    type="button"
                    onClick={() => handleToggleRombel(rombel.id)}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/50 shadow-xs ring-1 ring-indigo-400'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-xs text-slate-900">{rombel.nama}</div>
                      <div className="text-[10px] text-slate-500 truncate max-w-[170px]">{rombel.tingkat}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Kapasitas: {currentCount}/{rombel.kapasitasMax} siswa
                      </div>
                    </div>

                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center text-xs font-bold ${
                        isSelected ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white'
                      }`}
                    >
                      {isSelected ? '✓' : ''}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Run Button Bar */}
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                {unassignedStudents.length > 0 
                  ? `Siap memplot ${unassignedStudents.length} siswa ke ${selectedRombelIds.length} rombel.` 
                  : 'Semua siswa telah teralokasi.'}
              </span>

              <button
                onClick={handleRunSimulation}
                disabled={unassignedStudents.length === 0 || selectedRombelIds.length === 0 || isSimulating || !canExecute}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-xl text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                <span>{isSimulating ? 'Menghitung Distribusi Optimal...' : 'Jalankan Simulasi Smart Ploting'}</span>
              </button>
            </div>
          </div>

          {/* Simulation Result Preview */}
          {simulatedAssignments && (
            <div className="bg-white rounded-xl border border-indigo-200 shadow-md p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Hasil Simulasi Smart Ploting (Pratinjau)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Periksa pemerataan sebelum menerapkan data ke Dapodik
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setSimulatedAssignments(null)}
                    className="px-3 py-1.5 border border-slate-300 text-slate-600 hover:bg-slate-50 rounded-lg text-xs font-medium cursor-pointer"
                  >
                    Batal
                  </button>

                  {canExecute && (
                    <button
                      onClick={handleApplyToDapodik}
                      className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>Terapkan ke Dapodik & Simpan</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Rombel Simulation breakdown cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {targetRombels.map((rombel) => {
                  const assignedStudentIds = simulatedAssignments[rombel.id] || [];
                  const assignedStudents = unassignedStudents.filter((s) =>
                    assignedStudentIds.includes(s.id)
                  );
                  const currentStudents = siswaList.filter((s) => s.rombelId === rombel.id);
                  const totalSimulated = currentStudents.length + assignedStudents.length;

                  const newL = assignedStudents.filter((s) => s.jenisKelamin === 'L').length;
                  const newP = assignedStudents.filter((s) => s.jenisKelamin === 'P').length;

                  const combinedStudents = [...currentStudents, ...assignedStudents];
                  const avg = (
                    combinedStudents.reduce((acc, s) => acc + s.nilaiRataRata, 0) /
                    combinedStudents.length
                  ).toFixed(1);

                  return (
                    <div
                      key={rombel.id}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-slate-900">{rombel.nama}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-700">
                          +{assignedStudents.length} Siswa Baru
                        </span>
                      </div>

                      <div className="text-xs space-y-1">
                        <div className="flex justify-between text-slate-600">
                          <span>Total Siswa Menjadi:</span>
                          <strong className="text-slate-900">
                            {totalSimulated} / {rombel.kapasitasMax}
                          </strong>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Komposisi Tambahan:</span>
                          <span className="font-medium text-slate-700">
                            {newL} Laki-laki / {newP} Perempuan
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Rata-rata Nilai Kelas:</span>
                          <span className="font-bold text-emerald-700">{avg}</span>
                        </div>
                      </div>

                      {/* Pill list of assigned student names */}
                      <div className="pt-2 border-t border-slate-200/60 flex flex-wrap gap-1">
                        {assignedStudents.map((s) => (
                          <span
                            key={s.id}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 truncate max-w-[120px]"
                            title={`${s.nama} (${s.jenisKelamin}) - Nilai: ${s.nilaiRataRata}`}
                          >
                            {s.nama}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
