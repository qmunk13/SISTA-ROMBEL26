import { WhatsAppMessage } from '../types';
import { db } from './db';

export interface WhatsAppTemplate {
  id: string;
  judul: string;
  kategori: 'Presensi' | 'Tagihan' | 'Pengumuman' | 'Akademik' | 'SPMB' | 'Darurat';
  template: string;
  tags: string[];
}

export const WA_TEMPLATES: WhatsAppTemplate[] = [];

export const INITIAL_WA_MESSAGES: WhatsAppMessage[] = [];

export function ensureWaSeedData() {
  const existing = db.get<WhatsAppMessage>('whatsapp_messages');
  if (!Array.isArray(existing)) {
    db.set('whatsapp_messages', INITIAL_WA_MESSAGES, { skipPush: true });
  }
}

export function formatWaPhone(phone: string): string {
  let cleaned = String(phone).replace(/\D/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.slice(1);
  } else if (cleaned.startsWith('8')) {
    cleaned = '62' + cleaned;
  }
  return cleaned;
}

export function generateWaLink(phone: string, text: string): string {
  const formattedNumber = formatWaPhone(phone);
  const encodedText = encodeURIComponent(text);
  return `https://wa.me/${formattedNumber}?text=${encodedText}`;
}
