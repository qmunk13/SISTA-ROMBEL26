import React, { forwardRef, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_KARTU_UJIAN_CONFIG,
  KartuUjianConfig,
  KartuUjianStudentData,
} from '../../lib/kartuUjianEngine';

export type KartuUjianViewSide = 'both' | 'front' | 'back';

interface KartuUjianCardProps {
  data: KartuUjianStudentData;
  config?: KartuUjianConfig;
  photoDataUrl?: string;
  logoDataUrl?: string;
  viewSide?: KartuUjianViewSide;
  className?: string;
}

const FULL_WIDTH = 1050; // 210 mm @ 5px/mm
const FULL_HEIGHT = 800; // 160 mm @ 5px/mm
const FRONT_WIDTH = 504; // ~100.8 mm
const BACK_WIDTH = 546; // ~109.2 mm

function getCardRowSizing(rowCount: number) {
  if (rowCount <= 10) {
    return { rowHeight: 34, fontSize: 11.5, headerHeight: 38 };
  }
  if (rowCount <= 14) {
    return { rowHeight: 28, fontSize: 11, headerHeight: 34 };
  }
  if (rowCount <= 16) {
    return { rowHeight: 25, fontSize: 10.5, headerHeight: 32 };
  }
  if (rowCount <= 20) {
    return { rowHeight: 21, fontSize: 9.5, headerHeight: 30 };
  }
  return { rowHeight: 18, fontSize: 8.8, headerHeight: 28 };
}

export const KartuUjianCard = forwardRef<HTMLDivElement, KartuUjianCardProps>(
  (
    {
      data,
      config = DEFAULT_KARTU_UJIAN_CONFIG,
      photoDataUrl,
      logoDataUrl,
      viewSide = 'both',
      className = '',
    },
    ref
  ) => {
    const [photoBroken, setPhotoBroken] = useState(false);
    const [logoBroken, setLogoBroken] = useState(false);

    useEffect(() => {
      setPhotoBroken(false);
    }, [data.photoUrl, photoDataUrl]);

    const { theme, rows } = data;
    const safeGradId = String(data.id || 'card').replace(/[^a-zA-Z0-9_-]/g, '_');
    const effectivePhoto = photoDataUrl || data.photoUrl;
    const effectiveLogo = logoDataUrl || '/logo-rombel.png';
    const showFront = viewSide === 'both' || viewSide === 'front';
    const showBack = viewSide === 'both' || viewSide === 'back';

    const targetWidth =
      viewSide === 'both' ? FULL_WIDTH : viewSide === 'front' ? FRONT_WIDTH : BACK_WIDTH;

    const { rowHeight, fontSize, headerHeight } = getCardRowSizing(rows.length);
    const nameFontSize =
      data.nama.length > 26 ? 21 : data.nama.length > 20 ? 24 : 28;
    const initial = (data.nama || 'S').trim().charAt(0).toUpperCase();

    const headerTitleLine1 = `KARTU ${String(config.judulKartu || 'ASESMEN SUMATIF AKHIR SEMESTER').toUpperCase()} (${String(config.singkatan || 'ASAS').toUpperCase()})`;
    const headerTitleLine2 = `SEMESTER ${String(config.semester || 'GANJIL').toUpperCase()} TAHUN AJARAN ${config.tahunAjaran || '2026/2027'}`;
    const headerTitleLine3 = String(
      config.namaLembaga || 'ROMBONGAN BELAJAR KARANG TARUNA KECAMATAN TAMBORA'
    ).toUpperCase();

    return (
      <div
        ref={ref}
        className={`kartu-ujian-sheet ${className}`}
        style={{
          width: `${targetWidth}px`,
          height: `${FULL_HEIGHT}px`,
          backgroundColor: '#FFFFFF',
          color: '#0F172A',
          display: 'flex',
          flexDirection: 'row',
          overflow: 'hidden',
          position: 'relative',
          fontFamily: "'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif",
          boxSizing: 'border-box',
          userSelect: 'none',
        }}
      >
        {/* ============================================================
            AREA KIRI (DEPAN): FOTO, LOGO, PESERTA, NAMA, NISN, NOPDKT
           ============================================================ */}
        {showFront && (
          <div
            style={{
              width: `${FRONT_WIDTH}px`,
              height: `${FULL_HEIGHT}px`,
              position: 'relative',
              backgroundColor: '#FFFFFF',
              overflow: 'hidden',
              flexShrink: 0,
              boxSizing: 'border-box',
            }}
          >
            {/* Latar Grafis Geometris Kondisional (Merah / Biru / Abu-Abu) */}
            <svg
              viewBox="0 0 504 800"
              width="504"
              height="800"
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                zIndex: 0,
              }}
            >
              <defs>
                <linearGradient id={`gradTop-${safeGradId}-${theme.key}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor={theme.dark} />
                  <stop offset="100%" stopColor={theme.primary} />
                </linearGradient>
                <linearGradient id={`gradBottom-${safeGradId}-${theme.key}`} x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0%" stopColor={theme.dark} />
                  <stop offset="100%" stopColor={theme.primary} />
                </linearGradient>
              </defs>

              {/* Diagonal strip atas (warna muda di bawah strip utama) */}
              <polygon points="0,0 245,0 0,312" fill={theme.light} opacity="0.92" />
              {/* Diagonal banner utama atas */}
              <path
                d="M 0,0 L 210,0 L 222,22 Q 228,36 216,48 L 0,256 Z"
                fill={`url(#gradTop-${safeGradId}-${theme.key})`}
              />

              {/* Aksen diagonal kanan tengah */}
              <polygon points="504,132 396,246 504,352" fill={theme.light} opacity="0.88" />
              <path
                d="M 504,96 L 386,214 Q 372,228 386,242 L 504,356 Z"
                fill={theme.primary}
              />

              {/* Lengkungan sudut bawah kiri */}
              <path
                d="M 0,680 L 146,680 Q 178,680 198,708 L 260,800 L 0,800 Z"
                fill={`url(#gradBottom-${safeGradId}-${theme.key})`}
              />
            </svg>

            {/* Header Kiri: Logo + PESERTA + ASESMEN SUMATIF */}
            <div
              style={{
                position: 'relative',
                zIndex: 2,
                paddingTop: '20px',
                paddingLeft: '14px',
                paddingRight: '14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                {/* Logo Rombongan Belajar Karang Taruna */}
                <div
                  style={{
                    width: '86px',
                    height: '86px',
                    borderRadius: '9999px',
                    overflow: 'hidden',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: '#FFFFFF',
                    boxShadow: '0 2px 8px rgba(15,23,42,0.22)',
                  }}
                >
                  {!logoBroken ? (
                    <img
                      src={effectiveLogo}
                      alt="Logo Rombel"
                      style={{ width: '86px', height: '86px', objectFit: 'contain' }}
                      onError={() => setLogoBroken(true)}
                    />
                  ) : (
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 900,
                        color: theme.dark,
                        textAlign: 'center',
                      }}
                    >
                      ROMBEL
                    </span>
                  )}
                </div>

                {/* Tulisan PESERTA dengan outline hitam tegas */}
                <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
                  <svg viewBox="0 0 360 76" width="350" height="74">
                    <text
                      x="180"
                      y="60"
                      textAnchor="middle"
                      fill="#FFFFFF"
                      stroke="#000000"
                      strokeWidth="5"
                      paintOrder="stroke fill"
                      strokeLinejoin="round"
                      style={{
                        fontFamily: "'Impact', 'Arial Black', sans-serif",
                        fontSize: '62px',
                        fontWeight: 900,
                        letterSpacing: '2px',
                      }}
                    >
                      PESERTA
                    </text>
                  </svg>
                </div>
              </div>

              {/* Subjudul Statis Putih dengan Outline Hitam */}
              <svg viewBox="0 0 480 68" width="472" height="66" style={{ marginTop: '2px' }}>
                <text
                  x="240"
                  y="26"
                  textAnchor="middle"
                  fill="#FFFFFF"
                  stroke="#000000"
                  strokeWidth="3.8"
                  paintOrder="stroke fill"
                  strokeLinejoin="round"
                  style={{
                    fontFamily: "'Arial Narrow', 'Arial Black', sans-serif",
                    fontSize: '23px',
                    fontWeight: 900,
                    letterSpacing: '0.4px',
                  }}
                >
                  {String(config.judulKartu || 'ASESMEN SUMATIF AKHIR SEMESTER').toUpperCase()}
                </text>
                <text
                  x="240"
                  y="56"
                  textAnchor="middle"
                  fill="#FFFFFF"
                  stroke="#000000"
                  strokeWidth="3.8"
                  paintOrder="stroke fill"
                  strokeLinejoin="round"
                  style={{
                    fontFamily: "'Arial Narrow', 'Arial Black', sans-serif",
                    fontSize: '23px',
                    fontWeight: 900,
                    letterSpacing: '0.4px',
                  }}
                >
                  {`${String(config.semester || 'GANJIL').toUpperCase()} TAHUN AJARAN ${config.tahunAjaran || '2026/2027'}`}
                </text>
              </svg>
            </div>

            {/* Bingkai Foto Bulat di Tengah */}
            <div
              style={{
                position: 'relative',
                zIndex: 2,
                marginTop: '34px',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              {/* Ring Luar Perak Metalik */}
              <div
                style={{
                  width: '248px',
                  height: '248px',
                  borderRadius: '9999px',
                  padding: '13px',
                  background:
                    'linear-gradient(145deg, #f8fafc 0%, #94a3b8 38%, #e2e8f0 68%, #64748b 100%)',
                  boxShadow:
                    '0 10px 26px rgba(15, 23, 42, 0.25), inset 0 2px 4px rgba(255,255,255,0.85)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxSizing: 'border-box',
                }}
              >
                {/* Ring Dalam Aksen Warna (Merah / Biru / Abu-Abu) */}
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: '9999px',
                    padding: '6px',
                    backgroundColor: theme.frameRingBg,
                    boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.3)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    boxSizing: 'border-box',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      borderRadius: '9999px',
                      overflow: 'hidden',
                      backgroundColor: theme.primary,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {effectivePhoto && !photoBroken ? (
                      <img
                        src={effectivePhoto}
                        alt={data.nama}
                        referrerPolicy="no-referrer"
                        onError={() => setPhotoBroken(true)}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          objectPosition: 'center top',
                          display: 'block',
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#FFFFFF',
                          background: `linear-gradient(160deg, ${theme.primary}, ${theme.dark})`,
                        }}
                      >
                        <span style={{ fontSize: '74px', fontWeight: 900, lineHeight: 1 }}>
                          {initial}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Area Nama, Garis Lengkung Aksen, NISN & NOPDKT */}
            <div
              style={{
                position: 'relative',
                zIndex: 2,
                marginTop: '36px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  paddingLeft: '24px',
                  paddingRight: '24px',
                  textAlign: 'center',
                  fontSize: `${nameFontSize}px`,
                  fontWeight: 900,
                  color: '#0F172A',
                  letterSpacing: '0.4px',
                  lineHeight: 1.15,
                  textTransform: 'uppercase',
                  maxWidth: '470px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {data.nama}
              </div>

              {/* Garis Bawah Nama Melengkung dengan Warna Aksen */}
              <svg
                viewBox="0 0 504 42"
                width="504"
                height="42"
                style={{ display: 'block', marginTop: '2px' }}
              >
                <path
                  d="M 0,40 L 28,20 Q 44,9 66,9 L 504,9"
                  fill="none"
                  stroke={theme.lineColor}
                  strokeWidth="3.2"
                />
              </svg>

              {/* NISN */}
              <div
                style={{
                  marginTop: '-12px',
                  fontSize: '21px',
                  fontWeight: 700,
                  color: '#0F172A',
                  fontVariantNumeric: 'tabular-nums',
                  letterSpacing: '0.6px',
                }}
              >
                {data.nisn}
              </div>
            </div>

            {/* NOPDKT Dinamis di Kanan Bawah Area Kiri */}
            <div
              style={{
                position: 'absolute',
                right: '24px',
                bottom: '34px',
                zIndex: 2,
                textAlign: 'right',
              }}
            >
              <div
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  letterSpacing: '1.6px',
                  color: '#64748B',
                  textTransform: 'uppercase',
                  marginBottom: '1px',
                }}
              >
                NOPDKT
              </div>
              <div
                style={{
                  fontSize: '30px',
                  fontWeight: 900,
                  color: '#1E293B',
                  lineHeight: 1,
                  letterSpacing: '0.6px',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {data.nopdkt}
              </div>
            </div>
          </div>
        )}

        {/* Garis Lipat Tengah (Hanya saat tampilan gabungan Depan & Belakang) */}
        {viewSide === 'both' && (
          <div
            style={{
              width: '0px',
              height: '100%',
              borderLeft: '1px dashed #CBD5E1',
              flexShrink: 0,
              zIndex: 5,
            }}
          />
        )}

        {/* ============================================================
            AREA KANAN (BELAKANG): HEADER, BIODATA + SANDI, TABEL UJIAN DINAMIS
           ============================================================ */}
        {showBack && (
          <div
            style={{
              width: `${BACK_WIDTH}px`,
              height: `${FULL_HEIGHT}px`,
              backgroundColor: '#FFFFFF',
              padding: '18px 20px 14px 20px',
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box',
              position: 'relative',
              flexShrink: 0,
            }}
          >
            {/* Header Kanan */}
            <div
              style={{
                textAlign: 'center',
                paddingBottom: '8px',
                borderBottom: '2.5px solid #0F172A',
              }}
            >
              <div
                style={{
                  fontSize: '14.5px',
                  fontWeight: 900,
                  color: '#0F172A',
                  letterSpacing: '0.2px',
                  lineHeight: 1.25,
                }}
              >
                {headerTitleLine1}
              </div>
              <div
                style={{
                  fontSize: '13.5px',
                  fontWeight: 900,
                  color: '#0F172A',
                  letterSpacing: '0.2px',
                  lineHeight: 1.25,
                }}
              >
                {headerTitleLine2}
              </div>
              <div
                style={{
                  fontSize: '11.5px',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '0.2px',
                  lineHeight: 1.3,
                  marginTop: '1px',
                }}
              >
                {headerTitleLine3}
              </div>
            </div>

            {/* Header Data Diri Dinamis */}
            <div
              style={{
                marginTop: '10px',
                marginBottom: '10px',
                fontSize: '11.5px',
                lineHeight: 1.45,
                color: '#0F172A',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline' }}>
                <span style={{ width: '126px', fontWeight: 800, flexShrink: 0 }}>
                  NAMA LENGKAP
                </span>
                <span style={{ width: '14px', fontWeight: 800, flexShrink: 0 }}>:</span>
                <span
                  style={{
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {data.nama}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'baseline', marginTop: '2px' }}>
                <span style={{ width: '126px', fontWeight: 800, flexShrink: 0 }}>NISN</span>
                <span style={{ width: '14px', fontWeight: 800, flexShrink: 0 }}>:</span>
                <span
                  style={{
                    width: '150px',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    flexShrink: 0,
                  }}
                >
                  {data.nisn}
                </span>
                <span style={{ width: '50px', fontWeight: 800, flexShrink: 0 }}>Sandi</span>
                <span style={{ width: '12px', fontWeight: 800, flexShrink: 0 }}>:</span>
                <span
                  style={{
                    fontWeight: 700,
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: '11px',
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {data.kataSandi}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'baseline', marginTop: '2px' }}>
                <span style={{ width: '126px', fontWeight: 800, flexShrink: 0 }}>
                  JENJANG / KELAS
                </span>
                <span style={{ width: '14px', fontWeight: 800, flexShrink: 0 }}>:</span>
                <span style={{ fontWeight: 700 }}>{data.jenjangKelasLabel}</span>
              </div>
            </div>

            {/* Tabel Ujian Dinamis */}
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  tableLayout: 'fixed',
                  border: '1px solid #0F172A',
                }}
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: theme.tableHeaderBg,
                      color: theme.tableHeaderText,
                      height: `${headerHeight}px`,
                    }}
                  >
                    <th
                      style={{
                        width: '30px',
                        border: '1px solid #0F172A',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        textAlign: 'center',
                        padding: '2px',
                      }}
                    >
                      NO
                    </th>
                    <th
                      style={{
                        width: '74px',
                        border: '1px solid #0F172A',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        textAlign: 'center',
                        padding: '2px',
                      }}
                    >
                      TANGGAL
                    </th>
                    <th
                      style={{
                        border: '1px solid #0F172A',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        textAlign: 'center',
                        padding: '2px 4px',
                      }}
                    >
                      MATA PEMBELAJARAN
                    </th>
                    <th
                      style={{
                        width: '66px',
                        border: '1px solid #0F172A',
                        fontSize: '10px',
                        fontWeight: 800,
                        textAlign: 'center',
                        lineHeight: 1.15,
                        padding: '2px',
                      }}
                    >
                      Nomor
                      <br />
                      Token
                    </th>
                    <th
                      style={{
                        width: '44px',
                        border: '1px solid #0F172A',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        textAlign: 'center',
                        padding: '2px',
                      }}
                    >
                      Nilai
                    </th>
                    <th
                      style={{
                        width: '74px',
                        border: '1px solid #0F172A',
                        fontSize: '10.5px',
                        fontWeight: 800,
                        textAlign: 'center',
                        padding: '2px',
                      }}
                    >
                      Paraf
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        style={{
                          border: '1px solid #0F172A',
                          padding: '18px 8px',
                          textAlign: 'center',
                          fontSize: '11px',
                          color: '#64748B',
                        }}
                      >
                        Belum ada daftar mata pelajaran untuk {data.jenjangKelasLabel}.
                      </td>
                    </tr>
                  ) : (
                    rows.map((row, idx) => {
                      const isOddRow = idx % 2 === 0; // Baris ke-1 (index 0), ke-3 (index 2), dst.
                      const hasNextRow = idx + 1 < rows.length;
                      return (
                        <tr key={`${row.no}-${idx}`} style={{ height: `${rowHeight}px` }}>
                          <td
                            style={{
                              border: '1px solid #0F172A',
                              textAlign: 'center',
                              fontWeight: 800,
                              fontSize: `${fontSize}px`,
                              fontVariantNumeric: 'tabular-nums',
                              padding: '1px 2px',
                            }}
                          >
                            {row.no}
                          </td>
                          <td
                            style={{
                              border: '1px solid #0F172A',
                              textAlign: 'center',
                              fontWeight: 600,
                              fontSize: `${Math.max(8.5, fontSize - 1)}px`,
                              fontVariantNumeric: 'tabular-nums',
                              padding: '1px 3px',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {row.tanggal}
                          </td>
                          <td
                            style={{
                              border: '1px solid #0F172A',
                              textAlign: 'left',
                              fontWeight: 600,
                              fontSize: `${fontSize}px`,
                              padding: '1px 6px',
                              lineHeight: 1.15,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {row.mapel}
                          </td>
                          <td
                            style={{
                              border: '1px solid #0F172A',
                              textAlign: 'center',
                              fontWeight: 700,
                              fontFamily: "'JetBrains Mono', monospace",
                              fontSize: `${Math.max(8.5, fontSize - 1)}px`,
                              padding: '1px 3px',
                            }}
                          >
                            {row.token}
                          </td>
                          {/* Kolom Nilai SELALU KOSONG */}
                          <td
                            style={{
                              border: '1px solid #0F172A',
                              textAlign: 'center',
                              padding: '1px 2px',
                            }}
                          />
                          {/* Kolom Paraf dengan garis pemisah vertikal tengah & angka urut staggered */}
                          <td
                            style={{
                              borderLeft: '1px solid #0F172A',
                              borderRight: '1px solid #0F172A',
                              borderTop: isOddRow ? '1px solid #0F172A' : 'none',
                              borderBottom: !isOddRow || !hasNextRow ? '1px solid #0F172A' : 'none',
                              padding: 0,
                              position: 'relative',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                width: '100%',
                                height: `${rowHeight}px`,
                                position: 'relative',
                              }}
                            >
                              <div
                                style={{
                                  width: '50%',
                                  height: '100%',
                                  borderRight: '1px solid #0F172A',
                                  padding: '2px 3px',
                                  fontSize: '8.5px',
                                  fontWeight: 700,
                                  lineHeight: 1,
                                  display: 'flex',
                                  alignItems: 'flex-start',
                                  justifyContent: 'flex-start',
                                  boxSizing: 'border-box',
                                }}
                              >
                                {isOddRow ? row.parafNo : ''}
                              </div>
                              <div
                                style={{
                                  width: '50%',
                                  height: '100%',
                                  padding: '2px 3px',
                                  fontSize: '8.5px',
                                  fontWeight: 700,
                                  lineHeight: 1,
                                  display: 'flex',
                                  alignItems: 'flex-end',
                                  justifyContent: 'flex-end',
                                  boxSizing: 'border-box',
                                }}
                              >
                                {!isOddRow ? row.parafNo : ''}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer Resmi */}
            <div
              style={{
                marginTop: '8px',
                textAlign: 'center',
                fontSize: '10.5px',
                fontWeight: 600,
                color: '#1E293B',
                lineHeight: 1.35,
              }}
            >
              <div>{config.footerLine1}</div>
              <div>{config.footerLine2}</div>
            </div>
          </div>
        )}
      </div>
    );
  }
);

KartuUjianCard.displayName = 'KartuUjianCard';

// =========================================================================
// RESPONSIVE SCALED WRAPPER (Agar preview 210x160mm rapi di HP hingga 4K)
// =========================================================================
interface ScaledKartuUjianPreviewProps {
  data: KartuUjianStudentData;
  config?: KartuUjianConfig;
  photoDataUrl?: string;
  logoDataUrl?: string;
  viewSide?: KartuUjianViewSide;
  cardRef?: React.Ref<HTMLDivElement>;
}

export function ScaledKartuUjianPreview({
  data,
  config,
  photoDataUrl,
  logoDataUrl,
  viewSide = 'both',
  cardRef,
}: ScaledKartuUjianPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const baseWidth =
    viewSide === 'both' ? FULL_WIDTH : viewSide === 'front' ? FRONT_WIDTH : BACK_WIDTH;
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateScale = () => {
      const available = el.clientWidth;
      if (available > 0) {
        setScale(Math.min(1, available / baseWidth));
      }
    };
    updateScale();

    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(updateScale);
      obs.observe(el);
      return () => obs.disconnect();
    }
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, [baseWidth]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        display: 'flex',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: `${Math.round(baseWidth * scale)}px`,
          height: `${Math.round(FULL_HEIGHT * scale)}px`,
          position: 'relative',
          overflow: 'hidden',
          borderRadius: '8px',
          border: '1px solid #CBD5E1',
          boxShadow: '0 8px 24px -6px rgba(15, 23, 42, 0.14)',
          backgroundColor: '#FFFFFF',
        }}
      >
        <div
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            width: `${baseWidth}px`,
            height: `${FULL_HEIGHT}px`,
          }}
        >
          <KartuUjianCard
            ref={cardRef}
            data={data}
            config={config}
            photoDataUrl={photoDataUrl}
            logoDataUrl={logoDataUrl}
            viewSide={viewSide}
          />
        </div>
      </div>
    </div>
  );
}
