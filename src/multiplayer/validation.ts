import {
  CompleteOrderPayload,
  RoomPlayerTransform,
  RoomSnapshot,
  SharedOrderState,
} from '../types/multiplayer';
import { WORLD_HALF_SIZE } from '../game/WorldLayout';

// 32 characters without ambiguous 0 / O / 1 / I
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const BLOCKED_WORDS = [
  'palavrao',
  'porra',
  'caralho',
  'puta',
  'merda',
  'foda',
  'bosta',
  'cuzao',
  'viado',
  'desgraca',
];

export function generateRoomCode(length = 6): string {
  let code = '';
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint8Array(length);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    return code;
  }
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/0/g, 'O')
    .replace(/1/g, 'I')
    .slice(0, 6);
}

export function isValidRoomCodeFormat(raw: string): boolean {
  const clean = raw.trim().toUpperCase();
  if (clean.length !== 6) return false;
  for (let i = 0; i < clean.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(clean[i])) return false;
  }
  return true;
}

export function sanitizePlayerName(raw: string): string {
  const stripped = raw
    .replace(/[<>`"'&/\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return stripped || 'Entregador';
}

export function sanitizeShortChatText(raw: string): string {
  let clean = raw
    .replace(/[<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);

  const lower = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  for (const bad of BLOCKED_WORDS) {
    if (lower.includes(bad)) {
      const rx = new RegExp(bad, 'gi');
      clean = clean.replace(rx, '***');
    }
  }
  return clean;
}

export function clampTransformPayload(
  next: RoomPlayerTransform,
  prev?: RoomPlayerTransform | null,
): { valid: boolean; sanitized: RoomPlayerTransform; reason?: string } {
  const maxCoord = WORLD_HALF_SIZE + 25;
  const x = Number.isFinite(next.x) ? Math.max(-maxCoord, Math.min(maxCoord, next.x)) : 0;
  const y = Number.isFinite(next.y) ? Math.max(-10, Math.min(80, next.y)) : 0;
  const z = Number.isFinite(next.z) ? Math.max(-maxCoord, Math.min(maxCoord, next.z)) : 0;
  const speedKmh = Number.isFinite(next.speedKmh)
    ? Math.max(0, Math.min(165, Math.round(next.speedKmh)))
    : 0;
  const vx = Number.isFinite(next.vx) ? Math.max(-55, Math.min(55, next.vx)) : 0;
  const vz = Number.isFinite(next.vz) ? Math.max(-55, Math.min(55, next.vz)) : 0;

  if (prev && prev.updatedAt > 0) {
    const dtSec = Math.max(0.05, (next.updatedAt - prev.updatedAt) / 1000);
    const jumpDist = Math.hypot(x - prev.x, z - prev.z);
    // Reject blatant speedhack / teleport (> 62 m/s sustained plus grace margin)
    const maxAllowed = 62 * dtSec + 18;
    if (jumpDist > maxAllowed && dtSec < 4) {
      return {
        valid: false,
        sanitized: { ...prev, seq: next.seq, updatedAt: next.updatedAt },
        reason: 'Deslocamento acima do limite de velocidade permitido.',
      };
    }
  }

  return {
    valid: true,
    sanitized: {
      ...next,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
      yaw: Number.isFinite(next.yaw) ? Number(next.yaw.toFixed(3)) : 0,
      vx: Number(vx.toFixed(2)),
      vz: Number(vz.toFixed(2)),
      speedKmh,
      steerAngle: Number.isFinite(next.steerAngle)
        ? Math.max(-0.8, Math.min(0.8, Number(next.steerAngle.toFixed(3))))
        : 0,
      loadedCylinders: Math.max(0, Math.min(50, Math.round(next.loadedCylinders))),
    },
  };
}

export function validateOrderCompletion(
  room: RoomSnapshot,
  playerId: string,
  payload: CompleteOrderPayload,
): { ok: boolean; error?: string; order?: SharedOrderState; cappedPay?: number; cappedXp?: number } {
  const order = room.orders[payload.orderId];
  if (!order) {
    return { ok: false, error: 'Pedido não encontrado na sala.' };
  }
  if (order.status === 'delivered' || order.status === 'expired') {
    return { ok: false, error: 'Este pedido já foi encerrado.' };
  }
  if (order.acceptedById !== playerId) {
    return { ok: false, error: 'Pedido atribuído a outro entregador.' };
  }
  if (!Number.isFinite(payload.playerX) || !Number.isFinite(payload.playerZ)) {
    return { ok: false, error: 'Posição inválida para entrega.' };
  }

  const distToCustomer = Math.hypot(
    payload.playerX - order.targetX,
    payload.playerZ - order.targetZ,
  );
  if (distToCustomer > 32) {
    return {
      ok: false,
      error: `Entregador muito longe do endereço do cliente (${Math.round(distToCustomer)}m).`,
    };
  }

  // Clamp tip & reward strictly from authoritative order data
  const stars = Math.max(1, Math.min(5, Math.round(payload.stars || 3)));
  const maxAllowedTip = stars === 5 ? Math.round(order.reward * 0.25) : stars === 4 ? Math.round(order.reward * 0.12) : 0;
  const safeTip = Math.max(0, Math.min(maxAllowedTip, Math.round(payload.tip || 0)));
  const cappedPay = Math.max(20, Math.min(2500, order.reward + safeTip));
  const cappedXp = Math.max(10, Math.min(500, order.xpReward));

  return { ok: true, order, cappedPay, cappedXp };
}

export class ChatAntiSpamLimiter {
  private lastQuickAt = 0;
  private lastTextAt = 0;

  public canSend(kind: 'quick' | 'text', now = Date.now()): { ok: boolean; waitSec?: number } {
    if (kind === 'quick') {
      const diff = now - this.lastQuickAt;
      if (diff < 1200) {
        return { ok: false, waitSec: Math.ceil((1200 - diff) / 1000) };
      }
      this.lastQuickAt = now;
      return { ok: true };
    }
    const diff = now - this.lastTextAt;
    if (diff < 3500) {
      return { ok: false, waitSec: Math.ceil((3500 - diff) / 1000) };
    }
    this.lastTextAt = now;
    return { ok: true };
  }
}

const DEFAULT_PUBLIC_APP_URL = 'https://gas-delivery-simulator.web.app/';

export function buildInviteUrl(roomCode: string): string {
  const cleanCode = roomCode.trim().toUpperCase();
  const envUrl = import.meta.env?.VITE_PUBLIC_APP_URL?.trim();
  let baseUrl = envUrl || DEFAULT_PUBLIC_APP_URL;

  if (typeof window !== 'undefined' && window.location) {
    const hostname = (window.location.hostname || '').toLowerCase();
    const href = (window.location.href || '').toLowerCase();
    const isPrivatePreview =
      !hostname ||
      hostname.includes('applet') ||
      hostname.includes('aistudio') ||
      hostname.includes('googleusercontent') ||
      hostname.includes('usercontent.goog') ||
      hostname.startsWith('ais-dev-') ||
      href.includes('applet-auth-bridge');

    if (!isPrivatePreview) {
      baseUrl = `${window.location.origin}${window.location.pathname || '/'}`;
    }
  }

  try {
    const url = new URL(baseUrl);
    url.search = '';
    url.hash = '';
    url.searchParams.set('sala', cleanCode);
    return url.toString();
  } catch {
    const fallback = DEFAULT_PUBLIC_APP_URL.endsWith('/')
      ? DEFAULT_PUBLIC_APP_URL
      : `${DEFAULT_PUBLIC_APP_URL}/`;
    return `${fallback}?sala=${encodeURIComponent(cleanCode)}`;
  }
}
