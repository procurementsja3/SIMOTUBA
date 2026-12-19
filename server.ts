import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import type { Request, Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  ChatClientEvent,
  ChatServerEvent,
  OnlinePicParticipant,
  PicAttachmentKind,
  PicChannelId,
  PicChatAttachment,
  PicChatMessage,
  PicChatReference,
  PicSenderRole,
} from './src/types/chat';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const VALID_CHANNELS = new Set<PicChannelId>([
  'ALL_PIC',
  'SECURITY',
  'TIMBANG_MASUK',
  'BONGKAR',
  'TIMBANG_KELUAR',
  'QC_LAB',
]);

const VALID_ROLES = new Set<PicSenderRole>([
  'ADMIN',
  'SECURITY',
  'TIMBANG_MASUK',
  'BONGKAR',
  'TIMBANG_KELUAR',
  'QC_LAB',
]);

const CHAT_STORE_PATH = path.resolve(__dirname, '.simotuba-pic-chat.json');
const CHAT_UPLOAD_DIR = path.resolve(__dirname, '.simotuba-chat-uploads');
const MAX_STORED_MESSAGES = 500;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB

const ALLOWED_ATTACHMENT_EXTS: Record<
  string,
  { mimeType: string; kind: PicAttachmentKind }
> = {
  '.jpg': { mimeType: 'image/jpeg', kind: 'IMAGE' },
  '.jpeg': { mimeType: 'image/jpeg', kind: 'IMAGE' },
  '.png': { mimeType: 'image/png', kind: 'IMAGE' },
  '.webp': { mimeType: 'image/webp', kind: 'IMAGE' },
  '.gif': { mimeType: 'image/gif', kind: 'IMAGE' },
  '.pdf': { mimeType: 'application/pdf', kind: 'PDF' },
  '.doc': { mimeType: 'application/msword', kind: 'WORD' },
  '.docx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    kind: 'WORD',
  },
  '.xls': { mimeType: 'application/vnd.ms-excel', kind: 'EXCEL' },
  '.xlsx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'EXCEL',
  },
  '.ppt': { mimeType: 'application/vnd.ms-powerpoint', kind: 'PPT' },
  '.pptx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    kind: 'PPT',
  },
};

const SAFE_ATTACHMENT_FILE_ID_RE =
  /^att-[a-z0-9]+-[a-f0-9]{16}\.(jpg|jpeg|png|webp|gif|pdf|doc|docx|xls|xlsx|ppt|pptx)$/;

function ensureUploadDir(): void {
  if (!fs.existsSync(CHAT_UPLOAD_DIR)) {
    fs.mkdirSync(CHAT_UPLOAD_DIR, { recursive: true });
  }
}

function removeUploadedFileById(fileId?: string): void {
  if (!fileId || !SAFE_ATTACHMENT_FILE_ID_RE.test(fileId)) return;
  const resolved = path.resolve(CHAT_UPLOAD_DIR, fileId);
  if (!resolved.startsWith(CHAT_UPLOAD_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Ignore file cleanup errors
  }
}

function loadPersistedChatMessages(): PicChatMessage[] {
  try {
    if (!fs.existsSync(CHAT_STORE_PATH)) return [];
    const raw = fs.readFileSync(CHAT_STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is PicChatMessage =>
          Boolean(m) &&
          typeof m.id === 'string' &&
          typeof m.text === 'string' &&
          VALID_CHANNELS.has(m.channelId) &&
          VALID_ROLES.has(m.senderRole)
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

function savePersistedChatMessages(messages: PicChatMessage[]): void {
  try {
    fs.writeFileSync(
      CHAT_STORE_PATH,
      JSON.stringify(messages.slice(-MAX_STORED_MESSAGES), null, 2),
      'utf-8'
    );
  } catch (err) {
    console.error('Failed to persist PIC chat messages:', err);
  }
}

function sanitizeAttachment(raw: unknown): PicChatAttachment | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!SAFE_ATTACHMENT_FILE_ID_RE.test(id)) return undefined;

  const ext = path.extname(id).toLowerCase();
  const allowed = ALLOWED_ATTACHMENT_EXTS[ext];
  if (!allowed) return undefined;

  const fileNameRaw = typeof obj.fileName === 'string' ? obj.fileName.trim() : id;
  const fileName = fileNameRaw.replace(/[\r\n<>:"/\\|?*]/g, '_').slice(0, 140) || id;
  const sizeBytes =
    typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) && obj.sizeBytes > 0
      ? Math.min(Math.round(obj.sizeBytes), MAX_UPLOAD_BYTES)
      : 0;

  return {
    id,
    fileName,
    mimeType: allowed.mimeType,
    sizeBytes,
    kind: allowed.kind,
    url: `/api/pic-chat/files/${id}`,
  };
}

function sanitizeChatMessagePayload(raw: {
  id?: unknown;
  channelId?: unknown;
  senderClientId?: unknown;
  senderName?: unknown;
  senderRole?: unknown;
  text?: unknown;
  reference?: unknown;
  attachment?: unknown;
}): PicChatMessage | null {
  const channelId = raw.channelId as PicChannelId;
  const senderRole = raw.senderRole as PicSenderRole;
  if (!VALID_CHANNELS.has(channelId) || !VALID_ROLES.has(senderRole)) return null;

  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, 1000) : '';
  const attachment = sanitizeAttachment(raw.attachment);
  if (!text && !attachment) return null;

  const senderName =
    typeof raw.senderName === 'string' && raw.senderName.trim().length > 0
      ? raw.senderName.trim().slice(0, 80)
      : 'Petugas Operasional';

  const senderClientId =
    typeof raw.senderClientId === 'string' && raw.senderClientId.trim().length > 0
      ? raw.senderClientId.trim().slice(0, 80)
      : `client-${Date.now()}`;

  const id =
    typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(raw.id.trim())
      ? raw.id.trim()
      : `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let reference: PicChatReference | undefined;
  if (raw.reference && typeof raw.reference === 'object') {
    const refObj = raw.reference as Record<string, unknown>;
    if (
      refObj.type === 'TRUCK' &&
      typeof refObj.id === 'string' &&
      typeof refObj.label === 'string' &&
      refObj.label.trim().length > 0
    ) {
      reference = {
        type: 'TRUCK',
        id: refObj.id.trim().slice(0, 100),
        label: refObj.label.trim().slice(0, 80),
        sublabel:
          typeof refObj.sublabel === 'string' && refObj.sublabel.trim().length > 0
            ? refObj.sublabel.trim().slice(0, 100)
            : undefined,
      };
    }
  }

  return {
    id,
    channelId,
    senderClientId,
    senderName,
    senderRole,
    text,
    reference,
    attachment,
    createdAt: new Date().toISOString(),
  };
}

interface ScheduleAdviceRequestBody {
  po?: {
    poNumber?: string;
    supplierName?: string;
    targetTonnage?: number;
    receivedTonnage?: number;
    remainingTonnage?: number;
    destinationStockpile?: string;
    tolerancePercentage?: number;
    calorieMin?: number;
    existingScheduleCount?: number;
    remainingSlotCount?: number;
  };
  draftRows?: Array<{
    etaDateTime?: string;
    estimatedTonnage?: number;
    estimatedTruckCount?: number;
    remarks?: string;
  }>;
  sameDaySummary?: Array<{
    date?: string;
    existingSchedulesSameDate?: number;
    existingTrucksSameDate?: number;
    existingTonnageSameDate?: number;
    draftRowsSameDate?: number;
    draftTrucksSameDate?: number;
    draftTonnageSameDate?: number;
  }>;
}

async function startServer() {
  const app = express();
  app.use((req, res, next) => {
    if (req.path === '/api/pic-chat/upload') {
      express.json({ limit: '12mb' })(req, res, next);
      return;
    }
    express.json({ limit: '1mb' })(req, res, next);
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  let chatMessages: PicChatMessage[] = loadPersistedChatMessages();
  const socketPresence = new Map<WebSocket, OnlinePicParticipant>();

  const getOnlineUsers = (): OnlinePicParticipant[] => {
    const dedup = new Map<string, OnlinePicParticipant>();
    socketPresence.forEach((participant) => {
      dedup.set(participant.clientId, participant);
    });
    return Array.from(dedup.values());
  };

  const broadcastChatEvent = (event: ChatServerEvent) => {
    const payload = JSON.stringify(event);
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    });
  };

  const appendChatMessage = (message: PicChatMessage): { created: boolean; message: PicChatMessage } => {
    const existing = chatMessages.find((m) => m.id === message.id);
    if (existing) {
      return { created: false, message: existing };
    }
    chatMessages = [...chatMessages, message].slice(-MAX_STORED_MESSAGES);
    savePersistedChatMessages(chatMessages);
    broadcastChatEvent({ type: 'chat:message:created', message });
    return { created: true, message };
  };

  const removeChatMessage = (messageId: string, requesterClientId?: string): boolean => {
    const target = chatMessages.find((m) => m.id === messageId);
    if (!target) return false;
    if (requesterClientId && target.senderClientId !== requesterClientId) {
      return false;
    }
    chatMessages = chatMessages.filter((m) => m.id !== messageId);
    removeUploadedFileById(target.attachment?.id);
    savePersistedChatMessages(chatMessages);
    broadcastChatEvent({ type: 'chat:message:deleted', messageId });
    return true;
  };

  const clearChatMessages = (channelId?: PicChannelId): number => {
    const beforeCount = chatMessages.length;
    if (channelId && VALID_CHANNELS.has(channelId)) {
      chatMessages
        .filter((m) => m.channelId === channelId)
        .forEach((m) => removeUploadedFileById(m.attachment?.id));
      chatMessages = chatMessages.filter((m) => m.channelId !== channelId);
      savePersistedChatMessages(chatMessages);
      broadcastChatEvent({ type: 'chat:channel:cleared', channelId });
    } else {
      chatMessages.forEach((m) => removeUploadedFileById(m.attachment?.id));
      chatMessages = [];
      savePersistedChatMessages(chatMessages);
      broadcastChatEvent({ type: 'chat:channel:cleared' });
    }
    return beforeCount - chatMessages.length;
  };

  httpServer.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath === '/ws/pic-chat') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (ws) => {
    const initEvent: ChatServerEvent = {
      type: 'chat:init',
      messages: chatMessages,
      onlineUsers: getOnlineUsers(),
    };
    ws.send(JSON.stringify(initEvent));

    ws.on('message', (rawData) => {
      try {
        const parsed = JSON.parse(rawData.toString()) as ChatClientEvent;
        if (!parsed || typeof parsed !== 'object') return;

        if (parsed.type === 'presence:join') {
          const clientId =
            typeof parsed.clientId === 'string' && parsed.clientId.trim().length > 0
              ? parsed.clientId.trim().slice(0, 80)
              : `client-${Date.now()}`;
          const name =
            typeof parsed.name === 'string' && parsed.name.trim().length > 0
              ? parsed.name.trim().slice(0, 80)
              : 'Petugas Operasional';
          const role: PicSenderRole = VALID_ROLES.has(parsed.role) ? parsed.role : 'ADMIN';

          socketPresence.set(ws, {
            clientId,
            name,
            role,
            connectedAt: new Date().toISOString(),
          });
          broadcastChatEvent({
            type: 'chat:presence:update',
            onlineUsers: getOnlineUsers(),
          });
          return;
        }

        if (parsed.type === 'message:create') {
          const sanitized = sanitizeChatMessagePayload(parsed);
          if (sanitized) {
            appendChatMessage(sanitized);
          }
          return;
        }

        if (parsed.type === 'message:delete') {
          if (typeof parsed.messageId === 'string' && typeof parsed.requesterClientId === 'string') {
            removeChatMessage(parsed.messageId, parsed.requesterClientId);
          }
          return;
        }

        if (parsed.type === 'messages:clear') {
          const targetChannel =
            typeof parsed.channelId === 'string' && VALID_CHANNELS.has(parsed.channelId)
              ? parsed.channelId
              : undefined;
          clearChatMessages(targetChannel);
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      if (socketPresence.delete(ws)) {
        broadcastChatEvent({
          type: 'chat:presence:update',
          onlineUsers: getOnlineUsers(),
        });
      }
    });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // REST endpoints for initial fetch / fallback when WebSocket is reconnecting
  app.get('/api/pic-chat/messages', (_req: Request, res: Response) => {
    res.json({
      messages: chatMessages,
      onlineUsers: getOnlineUsers(),
    });
  });

  app.post('/api/pic-chat/messages', (req: Request, res: Response) => {
    const sanitized = sanitizeChatMessagePayload((req.body || {}) as Record<string, unknown>);
    if (!sanitized) {
      res.status(400).json({ error: 'Pesan chat tidak valid.' });
      return;
    }
    const result = appendChatMessage(sanitized);
    res.status(result.created ? 201 : 200).json({ message: result.message });
  });

  app.post('/api/pic-chat/upload', (req: Request, res: Response) => {
      try {
        const body = (req.body || {}) as {
          fileName?: unknown;
          dataBase64?: unknown;
        };
        const rawFileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
        const rawBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';
        if (!rawFileName || !rawBase64) {
          res.status(400).json({ error: 'File lampiran tidak valid atau kosong.' });
          return;
        }

        const ext = path.extname(rawFileName).toLowerCase();
        const allowed = ALLOWED_ATTACHMENT_EXTS[ext];
        if (!allowed) {
          res.status(400).json({
            error:
              'Format file tidak didukung. Gunakan Foto (JPG/PNG/WEBP/GIF) atau Dokumen (PDF, Word, Excel, PowerPoint).',
          });
          return;
        }

        const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
        const buffer = Buffer.from(cleanBase64, 'base64');
        if (buffer.length === 0) {
          res.status(400).json({ error: 'Isi file kosong.' });
          return;
        }
        if (buffer.length > MAX_UPLOAD_BYTES) {
          res.status(413).json({ error: 'Ukuran file melebihi batas maksimal 8 MB.' });
          return;
        }

        ensureUploadDir();
        const fileId = `att-${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}${ext}`;
        const destPath = path.resolve(CHAT_UPLOAD_DIR, fileId);
        if (!destPath.startsWith(CHAT_UPLOAD_DIR + path.sep)) {
          res.status(400).json({ error: 'Nama file tidak valid.' });
          return;
        }

        fs.writeFileSync(destPath, buffer);

        const safeDisplayName =
          path.basename(rawFileName).replace(/[\r\n<>:"/\\|?*]/g, '_').slice(0, 140) || fileId;

        const attachment: PicChatAttachment = {
          id: fileId,
          fileName: safeDisplayName,
          mimeType: allowed.mimeType,
          sizeBytes: buffer.length,
          kind: allowed.kind,
          url: `/api/pic-chat/files/${fileId}`,
        };

        res.status(201).json({ attachment });
      } catch (err) {
        console.error('PIC chat file upload error:', err);
        res.status(500).json({ error: 'Gagal mengunggah file lampiran.' });
      }
  });

  app.get('/api/pic-chat/files/:fileId', (req: Request, res: Response) => {
    const fileId = String(req.params.fileId || '').trim();
    if (!SAFE_ATTACHMENT_FILE_ID_RE.test(fileId)) {
      res.status(400).json({ error: 'ID file tidak valid.' });
      return;
    }

    const ext = path.extname(fileId).toLowerCase();
    const allowed = ALLOWED_ATTACHMENT_EXTS[ext];
    if (!allowed) {
      res.status(400).json({ error: 'Format file tidak diizinkan.' });
      return;
    }

    const resolvedPath = path.resolve(CHAT_UPLOAD_DIR, fileId);
    if (!resolvedPath.startsWith(CHAT_UPLOAD_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'File lampiran tidak ditemukan.' });
      return;
    }

    const requestedName =
      typeof req.query.name === 'string' && req.query.name.trim()
        ? req.query.name.trim().replace(/[^a-zA-Z0-9._\- ()]/g, '_').slice(0, 140)
        : fileId;

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', allowed.mimeType);
    if (allowed.kind === 'IMAGE' && req.query.download !== '1') {
      res.setHeader('Content-Disposition', `inline; filename="${requestedName}"`);
    } else {
      res.setHeader('Content-Disposition', `attachment; filename="${requestedName}"`);
    }
    res.sendFile(resolvedPath);
  });

  app.delete('/api/pic-chat/messages', (req: Request, res: Response) => {
    const rawChannel = typeof req.query.channelId === 'string' ? req.query.channelId.trim() : '';
    const targetChannel = VALID_CHANNELS.has(rawChannel as PicChannelId)
      ? (rawChannel as PicChannelId)
      : undefined;
    const clearedCount = clearChatMessages(targetChannel);
    res.json({ clearedCount, channelId: targetChannel || 'ALL' });
  });

  app.delete('/api/pic-chat/messages/:id', (req: Request, res: Response) => {
    const messageId = String(req.params.id || '').trim();
    const requesterClientId =
      typeof req.query.clientId === 'string' ? req.query.clientId.trim() : undefined;
    const deleted = removeChatMessage(messageId, requesterClientId);
    res.json({ deleted });
  });

  app.post('/api/gemini/schedule-advice', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(500).json({
        error:
          'GEMINI_API_KEY belum tersedia di server. Silakan periksa panel Settings > Secrets untuk mengaktifkan Saran AI.',
      });
      return;
    }

    const body = (req.body || {}) as ScheduleAdviceRequestBody;
    if (!body.po || !body.po.poNumber) {
      res.status(400).json({ error: 'Data Purchase Order (PO) belum dipilih.' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const compactContext = {
        poNumber: body.po.poNumber,
        supplier: body.po.supplierName,
        sisaKuotaKg: body.po.remainingTonnage,
        sisaSlot: body.po.remainingSlotCount,
        stockpile: body.po.destinationStockpile,
        draf: body.draftRows?.slice(0, 6),
        kepadatanTanggal: body.sameDaySummary?.slice(0, 6),
      };

      const prompt = [
        'Analisis singkat rencana jadwal pengiriman batubara:',
        JSON.stringify(compactContext),
        'Fokus pada pengiriman 2 rit atau 2 armada terpisah dalam 1 hari (jeda jam tiba pagi/siang, antrean timbangan & stockpile, serta pemenuhan sisa kuota dalam batas 20 slot/PO). Buat maksimal 2 kalimat per bagian dan maksimal 3 poin langkah.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
        config: {
          systemInstruction:
            'Asisten logistik batubara SIMOTUBA. Jawab super ringkas, padat, dan praktis dalam Bahasa Indonesia sesuai JSON skema.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              ringkasanStrategi: {
                type: Type.STRING,
                description: 'Maks 2 kalimat: kondisi sisa kuota PO & estimasi rit.',
              },
              rekomendasiDuaRitHarian: {
                type: Type.STRING,
                description:
                  'Maks 2 kalimat: saran jeda jam kedatangan (pagi & siang) untuk 2 rit / 2 armada dalam 1 hari.',
              },
              analisisAntreanDanStockpile: {
                type: Type.STRING,
                description: 'Maks 2 kalimat: potensi antrean timbangan & stockpile.',
              },
              saranAksiCepat: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2-3 poin aksi singkat.',
              },
              usulPembagianBaris: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tanggalEta: {
                      type: Type.STRING,
                      description: 'Format YYYY-MM-DD.',
                    },
                    beratKg: {
                      type: Type.NUMBER,
                      description: 'Berat muatan Kg (misal 33000).',
                    },
                    jumlahArmada: {
                      type: Type.INTEGER,
                      description: '1 rit per baris atau sesuai kebutuhan.',
                    },
                    keterangan: {
                      type: Type.STRING,
                      description: 'Catatan singkat huruf kapital.',
                    },
                  },
                },
                description: 'Maksimal 4 baris jadwal contoh.',
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json({ advice: parsed });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      console.error('Gemini schedule advice error:', err);
      const status = typeof errorObj?.status === 'number' && errorObj.status >= 400 ? errorObj.status : 500;
      res.status(status).json({
        error:
          errorObj?.message ||
          'Gagal menghubungi layanan Gemini AI. Pastikan GEMINI_API_KEY aktif dan coba lagi.',
      });
    }
  });

  const distDir = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');

  const getLatestSourceMtimeMs = (dirPath: string): number => {
    let latest = 0;
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          latest = Math.max(latest, getLatestSourceMtimeMs(fullPath));
        } else if (entry.isFile()) {
          latest = Math.max(latest, fs.statSync(fullPath).mtimeMs);
        }
      }
    } catch {
      return 0;
    }
    return latest;
  };

  const isDistUpToDate = (): boolean => {
    try {
      if (!fs.existsSync(distIndexPath)) return false;
      const distMtime = fs.statSync(distIndexPath).mtimeMs;
      const rootHtmlPath = path.resolve(__dirname, 'index.html');
      const viteConfigPath = path.resolve(__dirname, 'vite.config.ts');
      let latestSourceMtime = getLatestSourceMtimeMs(path.resolve(__dirname, 'src'));
      if (fs.existsSync(rootHtmlPath)) {
        latestSourceMtime = Math.max(latestSourceMtime, fs.statSync(rootHtmlPath).mtimeMs);
      }
      if (fs.existsSync(viteConfigPath)) {
        latestSourceMtime = Math.max(latestSourceMtime, fs.statSync(viteConfigPath).mtimeMs);
      }
      return distMtime >= latestSourceMtime;
    } catch {
      return false;
    }
  };

  const serveBundledDist = isProduction || isDistUpToDate();

  if (!serveBundledDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('/index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (normalized.includes('/assets/') && !normalized.includes('/assets/aistudio/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(distIndexPath);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SIMOTUBA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
