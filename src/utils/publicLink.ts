import { DEFAULT_APP_CONFIG, normalizeProductionGasUrl } from '../data/config';

export interface PenilaianShareLinks {
  webUrl: string;
  gasUrl: string;
  devUrl: string;
  preferredUrl: string;
  isAiStudioDevHost: boolean;
  isGasHost: boolean;
  sharedAppLive: boolean;
}

export function isAiStudioDevHostname(hostname?: string): boolean {
  const h = String(hostname || '').toLowerCase();
  return h.startsWith('ais-dev-');
}

export function isGasStandaloneHostname(hostname?: string): boolean {
  if (typeof window !== 'undefined' && Boolean((window as any).google?.script?.run)) {
    return true;
  }
  const h = String(hostname || '').toLowerCase();
  return h.includes('googleusercontent.com') || h.includes('script.google.com');
}

export function normalizePublicOrigin(rawOrigin?: string): string {
  const clean = String(rawOrigin || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (isAiStudioDevHostname(parsed.hostname)) {
      parsed.hostname = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
    }
    return parsed.origin;
  } catch {
    return clean.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-');
  }
}

export function getPenilaianShareLinks(options?: {
  scriptUrl?: string | null;
  publicAppUrl?: string | null;
  sharedAppLive?: boolean;
}): PenilaianShareLinks {
  const rawScript =
    options?.scriptUrl ||
    (typeof window !== 'undefined' ? (window as any).__GAS_WEBAPP_URL__ : '') ||
    DEFAULT_APP_CONFIG.scriptUrl;
  const normalizedGasBase = normalizeProductionGasUrl(rawScript).split('?')[0].replace(/\/+$/, '');
  const gasUrl = normalizedGasBase ? `${normalizedGasBase}?page=penilaian-non-dapodik` : '';

  let currentHostname = '';
  let currentOrigin = '';
  if (typeof window !== 'undefined') {
    currentHostname = String(window.location.hostname || '');
    currentOrigin = String(window.location.origin || '');
  }

  const isGasHost = isGasStandaloneHostname(currentHostname);
  const isAiStudioDevHost = isAiStudioDevHostname(currentHostname);
  const isLocalHost = currentHostname === 'localhost' || currentHostname === '127.0.0.1';
  const isAlreadyLivePublicHost =
    Boolean(currentOrigin) && !isGasHost && !isAiStudioDevHost && !isLocalHost;

  const configuredPublic = normalizePublicOrigin(options?.publicAppUrl || '');
  let webOrigin = '';
  if (configuredPublic && !configuredPublic.includes('localhost') && !configuredPublic.includes('127.0.0.1')) {
    webOrigin = configuredPublic;
  } else if (currentOrigin && !isGasHost) {
    webOrigin = normalizePublicOrigin(currentOrigin);
  }

  const webUrl = webOrigin ? `${webOrigin}/?page=penilaian-non-dapodik` : gasUrl;
  const devUrl = isAiStudioDevHost && currentOrigin ? `${currentOrigin}/?page=penilaian-non-dapodik` : '';

  const isCustomOrVercelWeb =
    Boolean(webUrl) && !webUrl.includes('ais-pre-') && !webUrl.includes('ais-dev-') && !webUrl.includes('localhost');
  const sharedAppLive = Boolean(options?.sharedAppLive) || isAlreadyLivePublicHost || isCustomOrVercelWeb;

  // Jangan pernah menyalin URL ais-pre-... yang masih 404 Page not found sebelum Share App dipublish;
  // gunakan Link Web App GAS yang langsung aktif (HTTP 200) tanpa login AI Studio.
  const preferredUrl = isGasHost
    ? gasUrl
    : sharedAppLive
    ? webUrl || gasUrl
    : gasUrl || webUrl;

  return {
    webUrl,
    gasUrl,
    devUrl,
    preferredUrl,
    isAiStudioDevHost,
    isGasHost,
    sharedAppLive,
  };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function showPenilaianShareModal(options?: {
  scriptUrl?: string | null;
  publicAppUrl?: string | null;
  sharedAppLive?: boolean;
}): Promise<PenilaianShareLinks> {
  const Swal = (await import('sweetalert2')).default;
  const links = getPenilaianShareLinks(options);
  await copyTextToClipboard(links.preferredUrl);

  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const webLiveBadge = links.sharedAppLive
    ? '<span class="inline-block ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">Aktif</span>'
    : '<span class="inline-block ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Belum Dipublish (404)</span>';

  await Swal.fire({
    icon: 'success',
    title: 'Link Aktif Penilaian Non-Dapodik Disalin!',
    width: 620,
    html: `
      <div class="text-left text-xs space-y-3 mt-2">
        ${
          links.gasUrl
            ? `<div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                <div class="font-bold mb-1">
                  Link Utama Web App GAS (Tanpa Login AI Studio${!links.sharedAppLive ? ' — Sudah Tersalin' : ''}):
                </div>
                <div class="flex items-center gap-2">
                  <input id="swal-share-gas-url" type="text" readonly value="${esc(links.gasUrl)}" class="w-full px-2.5 py-1.5 bg-white border border-emerald-200 rounded-lg font-mono text-[11px] text-slate-800" />
                  <button type="button" id="swal-copy-gas-btn" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold shrink-0 cursor-pointer">Salin GAS</button>
                </div>
                <p class="text-[11px] text-emerald-700 mt-1.5">
                  Link ini langsung membuka formulir tanpa error <em>Page not found</em> dan tanpa login Google AI Studio (pastikan <code>Code.gs</code> &amp; <code>Index.html</code> terbaru sudah dideploy di Apps Script).
                </p>
              </div>`
            : ''
        }

        <div class="p-3 rounded-xl ${links.sharedAppLive ? 'bg-indigo-50 border-indigo-200 text-indigo-900' : 'bg-slate-50 border-slate-200 text-slate-800'} border">
          <div class="font-bold mb-1">
            Link Web Publik (AI Studio / Custom Domain)${webLiveBadge}:
          </div>
          <div class="flex items-center gap-2">
            <input id="swal-share-web-url" type="text" readonly value="${esc(links.webUrl)}" class="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-[11px] text-slate-800" />
            <button type="button" id="swal-copy-web-btn" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold shrink-0 cursor-pointer">Salin</button>
          </div>
          <p class="text-[11px] ${links.sharedAppLive ? 'text-indigo-700' : 'text-amber-700'} mt-1.5">
            ${
              links.sharedAppLive
                ? 'Domain publik aktif dan siap dibuka oleh penilai luar tanpa login.'
                : 'Domain <code>ais-pre-...</code> akan memunculkan <strong>404 Page not found</strong> sebelum Anda menekan tombol <strong>Deploy / Share App</strong> di pojok kanan atas Google AI Studio. Sebelum dipublish, bagikan <strong>Link Web App GAS</strong> di atas.'
            }
          </p>
        </div>

        ${
          links.devUrl
            ? `<div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                <div class="font-bold mb-1 text-[11px]">Link Preview Dev (Khusus Uji Coba di Browser Anda Sendiri):</div>
                <div class="flex items-center gap-2">
                  <input id="swal-share-dev-url" type="text" readonly value="${esc(links.devUrl)}" class="w-full px-2.5 py-1 bg-white border border-amber-200 rounded-lg font-mono text-[10px] text-slate-700" />
                  <button type="button" id="swal-copy-dev-btn" class="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[11px] shrink-0 cursor-pointer">Salin Dev</button>
                </div>
              </div>`
            : ''
        }
      </div>
    `,
    didOpen: () => {
      const btnWeb = document.getElementById('swal-copy-web-btn');
      const btnGas = document.getElementById('swal-copy-gas-btn');
      const btnDev = document.getElementById('swal-copy-dev-btn');
      btnWeb?.addEventListener('click', async () => {
        await copyTextToClipboard(links.webUrl);
        btnWeb.textContent = 'Tersalin!';
        setTimeout(() => {
          btnWeb.textContent = 'Salin';
        }, 1800);
      });
      btnGas?.addEventListener('click', async () => {
        await copyTextToClipboard(links.gasUrl);
        btnGas.textContent = 'Tersalin!';
        setTimeout(() => {
          btnGas.textContent = 'Salin GAS';
        }, 1800);
      });
      btnDev?.addEventListener('click', async () => {
        if (!links.devUrl) return;
        await copyTextToClipboard(links.devUrl);
        btnDev.textContent = 'Tersalin!';
        setTimeout(() => {
          btnDev.textContent = 'Salin Dev';
        }, 1800);
      });
    },
    confirmButtonText: 'Tutup',
    confirmButtonColor: '#4f46e5',
  });

  return links;
}

