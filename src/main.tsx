import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import './index.css';
import Swal from 'sweetalert2';
import { clearAllPersistentStorage } from './utils/clearAllPersistentStorage';

// Bind SweetAlert2 to window.Swal for all components that rely on global Swal
if (typeof window !== 'undefined') {
  (window as any).Swal = Swal;
}

// Eksekusi pembersihan penyimpanan lokal & cache bawaan template lama saat pertama kali dimuat
// Menjamin seluruh data lokal dihapus bersih dan aplikasi 100% bersumber murni dari Google Spreadsheet
if (typeof window !== 'undefined' && !localStorage.getItem('erp_pure_spreadsheet_source_v5_clean')) {
  clearAllPersistentStorage();
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}
