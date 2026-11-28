import Swal from 'sweetalert2';

// In-memory Admin Bearer token store (never written to localStorage or sessionStorage)
let adminBearerToken: string | null = null;
let adminBearerExpiresAt = 0;

export function getAdminBearerToken(): string | null {
  if (!adminBearerToken) return null;
  if (adminBearerExpiresAt && Date.now() >= adminBearerExpiresAt) {
    adminBearerToken = null;
    adminBearerExpiresAt = 0;
    return null;
  }
  return adminBearerToken;
}

export function setAdminBearerToken(token: string, expiresAtMs?: number): void {
  adminBearerToken = token || null;
  adminBearerExpiresAt = expiresAtMs || Date.now() + 12 * 60 * 60 * 1000;
}

export function clearAdminBearerToken(): void {
  adminBearerToken = null;
  adminBearerExpiresAt = 0;
}

export async function requestAdminToken(
  username: string,
  password: string
): Promise<{ success: boolean; token?: string; error?: string }> {
  try {
    const res = await fetch('/api/auth/admin-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && data?.token) {
      setAdminBearerToken(String(data.token), Number(data.expiresAt || 0) || undefined);
      return { success: true, token: String(data.token) };
    }
    return {
      success: false,
      error: data?.error || 'Verifikasi kredensial Admin gagal.',
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Gagal menghubungi server autentikasi Admin.',
    };
  }
}

export async function ensureAdminSessionToken(usernameHint?: string): Promise<string | null> {
  const existing = getAdminBearerToken();
  if (existing) return existing;

  const { value: creds } = await Swal.fire({
    title: 'Verifikasi Kredensial Admin',
    html: `
      <div class="text-left space-y-3 text-xs">
        <p class="text-slate-600">Operasi sensitif ini membutuhkan sesi Admin terverifikasi di server.</p>
        <div>
          <label class="block font-bold text-slate-700 mb-1">Username Admin</label>
          <input id="swal-admin-user" class="swal2-input !m-0 !w-full !text-sm" placeholder="superadmin" value="${String(usernameHint || 'superadmin').replace(/"/g, '&quot;')}" />
        </div>
        <div>
          <label class="block font-bold text-slate-700 mb-1">Kata Sandi Admin</label>
          <input id="swal-admin-pass" type="password" class="swal2-input !m-0 !w-full !text-sm" placeholder="Masukkan kata sandi" />
        </div>
      </div>
    `,
    focusConfirm: false,
    showCancelButton: true,
    confirmButtonText: 'Verifikasi & Lanjutkan',
    cancelButtonText: 'Batal',
    confirmButtonColor: '#4f46e5',
    preConfirm: () => {
      const u = (document.getElementById('swal-admin-user') as HTMLInputElement | null)?.value?.trim() || '';
      const p = (document.getElementById('swal-admin-pass') as HTMLInputElement | null)?.value?.trim() || '';
      if (!u || !p) {
        Swal.showValidationMessage('Username dan kata sandi Admin wajib diisi.');
        return null;
      }
      return { username: u, password: p };
    }
  });

  if (!creds) return null;

  const authRes = await requestAdminToken(creds.username, creds.password);
  if (!authRes.success || !authRes.token) {
    await Swal.fire({
      icon: 'error',
      title: 'Autentikasi Gagal',
      text: authRes.error || 'Username atau kata sandi Admin tidak valid.'
    });
    return null;
  }

  return authRes.token;
}

