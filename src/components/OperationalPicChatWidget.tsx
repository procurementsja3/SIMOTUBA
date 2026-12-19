import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  X,
  Send,
  ChevronLeft,
  ShieldCheck,
  Scale,
  Warehouse,
  FlaskConical,
  Users,
  Truck,
  Paperclip,
  UserCog,
  Trash2,
  ArrowUpRight,
  Check,
  FileText,
  Image as ImageIcon,
  FileSpreadsheet,
  Presentation,
  Download,
  Loader2,
} from 'lucide-react';
import { ActiveTab, CoalTransaction, PurchaseOrder } from '../types/coal';
import {
  ChatClientEvent,
  ChatServerEvent,
  OnlinePicParticipant,
  PicAttachmentKind,
  PicChannelId,
  PicChatAttachment,
  PicChatMessage,
  PicChatReference,
  PicSenderRole,
} from '../types/chat';

interface OperationalPicChatWidgetProps {
  transactions: CoalTransaction[];
  purchaseOrders?: PurchaseOrder[];
  defaultSenderName?: string;
  onNavigate?: (tab: ActiveTab, filterId?: string) => void;
}

interface PicChannelMeta {
  id: PicChannelId;
  name: string;
  shortName: string;
  subtitle: string;
  stageTab: ActiveTab;
  quickReplies: string[];
}

const PIC_CHANNELS: PicChannelMeta[] = [
  {
    id: 'ALL_PIC',
    name: 'Semua PIC (Grup Alur)',
    shortName: 'Semua PIC',
    subtitle: 'Koordinasi lintas Pos Security s/d QC-PA',
    stageTab: 'dashboard',
    quickReplies: [
      'Mohon update posisi armada aktif',
      'Ada antrean baru masuk terminal',
      'Koordinasi jadwal bongkar hari ini',
    ],
  },
  {
    id: 'SECURITY',
    name: 'PIC Pos Security',
    shortName: 'Pos Security',
    subtitle: 'Gate In, Antrean, Terpal & Gate Out',
    stageTab: 'security',
    quickReplies: [
      'Apakah armada sudah tiba di Gate In?',
      'Mohon bantu proses Gate Out armada',
      'Cek kondisi segel & terpal muatan',
    ],
  },
  {
    id: 'TIMBANG_MASUK',
    name: 'PIC Timbang Masuk',
    shortName: 'Timbang Masuk',
    subtitle: 'Timbang Gross & Verifikasi Surat Jalan',
    stageTab: 'weigh-in',
    quickReplies: [
      'Armada menuju jembatan timbang masuk',
      'Mohon cek selisih berat SJ vs Gross',
      'Konfirmasi verifikasi Surat Jalan',
    ],
  },
  {
    id: 'BONGKAR',
    name: 'PIC Bongkar Muatan',
    shortName: 'Bongkar',
    subtitle: 'Stockpile & Verifikasi Clean Dump',
    stageTab: 'unloading',
    quickReplies: [
      'Konfirmasi lokasi stockpile tujuan',
      'Apakah proses bongkar sudah selesai?',
      'Pastikan bak truk sudah clean dump',
    ],
  },
  {
    id: 'TIMBANG_KELUAR',
    name: 'PIC Timbang Keluar',
    shortName: 'Timbang Keluar',
    subtitle: 'Timbang Tare, Netto & Susut',
    stageTab: 'weigh-out',
    quickReplies: [
      'Truk selesai bongkar, siap Timbang Tare',
      'Mohon cek angka Netto & susut muatan',
      'Tiket timbang siap lanjut Gate Out',
    ],
  },
  {
    id: 'QC_LAB',
    name: 'PIC QC-PA (Uji Lab)',
    shortName: 'QC-PA Lab',
    subtitle: 'Sampling & Hasil Kalori GAR',
    stageTab: 'qc',
    quickReplies: [
      'Mohon update hasil uji kalori GAR',
      'Sampel batubara siap diambil di stockpile',
      'Cek status mutu & kadar air muatan',
    ],
  },
];

const ROLE_OPTIONS: Array<{ value: PicSenderRole; label: string; shortLabel: string }> = [
  { value: 'ADMIN', label: 'Admin / Koordinator', shortLabel: 'Koordinator' },
  { value: 'SECURITY', label: 'PIC Pos Security', shortLabel: 'Security' },
  { value: 'TIMBANG_MASUK', label: 'PIC Timbang Masuk', shortLabel: 'Timbang Masuk' },
  { value: 'BONGKAR', label: 'PIC Bongkar Muatan', shortLabel: 'Bongkar' },
  { value: 'TIMBANG_KELUAR', label: 'PIC Timbang Keluar', shortLabel: 'Timbang Keluar' },
  { value: 'QC_LAB', label: 'PIC QC-PA Lab', shortLabel: 'QC-PA' },
];

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED_EXT_LIST = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
];

const CLIENT_ID_STORAGE_KEY = 'simotuba_pic_chat_client_id_v1';
const PROFILE_STORAGE_KEY = 'simotuba_pic_chat_profile_v1';
const LAST_READ_STORAGE_KEY = 'simotuba_pic_chat_last_read_v1';

function getOrCreateClientId(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && existing.length >= 4) return existing;
    const created = `pic-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `pic-${Date.now().toString(36)}`;
  }
}

function loadSavedProfile(fallbackName: string): { name: string; role: PicSenderRole } {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { name?: string; role?: PicSenderRole };
      const validRole = ROLE_OPTIONS.some((r) => r.value === parsed.role)
        ? (parsed.role as PicSenderRole)
        : 'ADMIN';
      if (parsed.name && parsed.name.trim()) {
        return { name: parsed.name.trim(), role: validRole };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { name: fallbackName || 'Koordinator Operasional', role: 'ADMIN' };
}

function loadLastReadMap(): Partial<Record<PicChannelId, number>> {
  try {
    const raw = window.localStorage.getItem(LAST_READ_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveLastReadMap(map: Partial<Record<PicChannelId, number>>): void {
  try {
    window.localStorage.setItem(LAST_READ_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage write errors
  }
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatShortDateOrTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) {
    return formatMessageTime(iso);
  }
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isSafeAttachmentUrl(url?: string): boolean {
  return typeof url === 'string' && url.startsWith('/api/pic-chat/files/att-');
}

function getAttachmentBadgeStyle(kind: PicAttachmentKind): {
  label: string;
  className: string;
} {
  switch (kind) {
    case 'PDF':
      return { label: 'PDF', className: 'bg-red-100 text-red-900 border-red-300' };
    case 'WORD':
      return { label: 'WORD', className: 'bg-blue-100 text-blue-900 border-blue-300' };
    case 'EXCEL':
      return { label: 'EXCEL', className: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
    case 'PPT':
      return { label: 'PPT', className: 'bg-orange-100 text-orange-900 border-orange-300' };
    default:
      return { label: 'FOTO', className: 'bg-sky-100 text-sky-900 border-sky-300' };
  }
}

export const OperationalPicChatWidget: React.FC<OperationalPicChatWidgetProps> = ({
  transactions,
  defaultSenderName,
  onNavigate,
}) => {
  const [clientId] = useState<string>(() => getOrCreateClientId());
  const [profile, setProfile] = useState<{ name: string; role: PicSenderRole }>(() =>
    loadSavedProfile(defaultSenderName || 'Koordinator Operasional')
  );
  const [isOpen, setIsOpen] = useState(false);
  const [activeChannelId, setActiveChannelId] = useState<PicChannelId | null>(null);
  const [messages, setMessages] = useState<PicChatMessage[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlinePicParticipant[]>([]);
  const [lastReadMap, setLastReadMap] = useState<Partial<Record<PicChannelId, number>>>(() =>
    loadLastReadMap()
  );

  const [draftText, setDraftText] = useState('');
  const [selectedRef, setSelectedRef] = useState<PicChatReference | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<PicChatAttachment | null>(null);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<PicChatAttachment | null>(null);

  const [isAttachMenuOpen, setIsAttachMenuOpen] = useState(false);
  const [isProfileEditorOpen, setIsProfileEditorOpen] = useState(false);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [draftProfileName, setDraftProfileName] = useState(profile.name);
  const [draftProfileRole, setDraftProfileRole] = useState<PicSenderRole>(profile.role);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  const profileRef = useRef(profile);
  profileRef.current = profile;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const activeChannelRef = useRef(activeChannelId);
  activeChannelRef.current = activeChannelId;

  const markChannelAsRead = (channelId: PicChannelId) => {
    const nowTs = Date.now();
    setLastReadMap((prev) => {
      const next = { ...prev, [channelId]: nowTs };
      saveLastReadMap(next);
      return next;
    });
  };

  const sendPresence = (ws: WebSocket | null, nextProfile: { name: string; role: PicSenderRole }) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const evt: ChatClientEvent = {
      type: 'presence:join',
      clientId,
      name: nextProfile.name,
      role: nextProfile.role,
    };
    ws.send(JSON.stringify(evt));
  };

  // Real-time WebSocket connection + initial REST hydration + bounded auto-reconnect
  const wsConnectTriggerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let isUnmounted = false;
    let hasBackendSupport = false;
    const MAX_WS_RECONNECT_ATTEMPTS = 5;

    const clearReconnectTimer = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const hydrateViaRest = async (): Promise<boolean> => {
      try {
        const res = await fetch('/api/pic-chat/messages');
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          return false;
        }
        const data = (await res.json()) as {
          messages?: PicChatMessage[];
          onlineUsers?: OnlinePicParticipant[];
        };
        if (isUnmounted) return false;
        if (Array.isArray(data.messages)) {
          setMessages((prev) => {
            const byId = new Map<string, PicChatMessage>();
            prev.forEach((m) => byId.set(m.id, m));
            data.messages!.forEach((m) => byId.set(m.id, m));
            return Array.from(byId.values()).sort(
              (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
            );
          });
        }
        if (Array.isArray(data.onlineUsers)) {
          setOnlineUsers(data.onlineUsers);
        }
        return true;
      } catch {
        return false;
      }
    };

    const connectWebSocket = () => {
      if (isUnmounted || !hasBackendSupport) return;
      if (document.visibilityState === 'hidden') return;
      const existing = wsRef.current;
      if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
        return;
      }

      clearReconnectTimer();
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/pic-chat`;

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          reconnectAttemptRef.current = 0;
          sendPresence(ws, profileRef.current);
        };

        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as ChatServerEvent;
            if (payload.type === 'chat:init') {
              setMessages(payload.messages || []);
              setOnlineUsers(payload.onlineUsers || []);
              return;
            }
            if (payload.type === 'chat:message:created') {
              const incomingMsg = payload.message;
              setMessages((prev) => {
                if (prev.some((m) => m.id === incomingMsg.id)) return prev;
                return [...prev, incomingMsg];
              });
              if (isOpenRef.current && activeChannelRef.current === incomingMsg.channelId) {
                markChannelAsRead(incomingMsg.channelId);
              }
              return;
            }
            if (payload.type === 'chat:message:deleted') {
              setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
              return;
            }
            if (payload.type === 'chat:channel:cleared') {
              if (payload.channelId) {
                setMessages((prev) => prev.filter((m) => m.channelId !== payload.channelId));
              } else {
                setMessages([]);
              }
              return;
            }
            if (payload.type === 'chat:presence:update') {
              setOnlineUsers(payload.onlineUsers || []);
            }
          } catch {
            // Ignore malformed messages
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (isUnmounted) return;
          if (document.visibilityState === 'hidden') return;
          if (reconnectAttemptRef.current >= MAX_WS_RECONNECT_ATTEMPTS) return;

          const delay = Math.min(60000, 2500 * Math.pow(2, reconnectAttemptRef.current));
          reconnectAttemptRef.current += 1;
          clearReconnectTimer();
          reconnectTimerRef.current = window.setTimeout(connectWebSocket, delay);
        };

        ws.onerror = () => {
          // Let browser transition to onclose cleanly without double closing
        };
      } catch {
        // Fallback already handled via REST
      }
    };

    wsConnectTriggerRef.current = () => {
      if (!isUnmounted && hasBackendSupport) {
        reconnectAttemptRef.current = 0;
        connectWebSocket();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearReconnectTimer();
      } else if (hasBackendSupport && !isUnmounted) {
        connectWebSocket();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    void hydrateViaRest().then((hasBackend) => {
      hasBackendSupport = hasBackend;
      if (!isUnmounted && hasBackend) {
        connectWebSocket();
      }
    });

    return () => {
      isUnmounted = true;
      wsConnectTriggerRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearReconnectTimer();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [clientId]);

  useEffect(() => {
    if (isOpen) {
      wsConnectTriggerRef.current?.();
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && activeChannelId) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, activeChannelId, messages.length]);

  const stationInsights = useMemo(() => {
    const activeTxs = transactions.filter(
      (t) => t.status !== 'COMPLETED' && t.status !== 'REJECTED'
    );

    const queueByChannel: Record<PicChannelId, number> = {
      ALL_PIC: activeTxs.length,
      SECURITY: activeTxs.filter((t) => t.status === 'GATE_IN' || t.status === 'GATE_OUT').length,
      TIMBANG_MASUK: activeTxs.filter((t) => t.status === 'TIMBANG_MASUK').length,
      BONGKAR: activeTxs.filter((t) => t.status === 'BONGKAR' || t.status === 'QC_CHECK').length,
      TIMBANG_KELUAR: activeTxs.filter((t) => t.status === 'TIMBANG_KELUAR').length,
      QC_LAB: transactions.filter(
        (t) =>
          (Boolean(t.weighOutTime) || t.status === 'GATE_OUT' || t.status === 'COMPLETED') &&
          !t.qcTime
      ).length,
    };

    return { activeTxs, queueByChannel };
  }, [transactions]);

  const channelStats = useMemo(() => {
    const byChannel: Record<
      PicChannelId,
      { messages: PicChatMessage[]; lastMessage?: PicChatMessage; unreadCount: number }
    > = {
      ALL_PIC: { messages: [], unreadCount: 0 },
      SECURITY: { messages: [], unreadCount: 0 },
      TIMBANG_MASUK: { messages: [], unreadCount: 0 },
      BONGKAR: { messages: [], unreadCount: 0 },
      TIMBANG_KELUAR: { messages: [], unreadCount: 0 },
      QC_LAB: { messages: [], unreadCount: 0 },
    };

    messages.forEach((msg) => {
      const bucket = byChannel[msg.channelId];
      if (!bucket) return;
      bucket.messages.push(msg);
      bucket.lastMessage = msg;

      const lastReadTs = lastReadMap[msg.channelId] || 0;
      const msgTs = new Date(msg.createdAt).getTime();
      if (msg.senderClientId !== clientId && msgTs > lastReadTs) {
        bucket.unreadCount += 1;
      }
    });

    const totalUnread = (Object.values(byChannel) as Array<{ unreadCount: number }>).reduce(
      (acc, b) => acc + b.unreadCount,
      0
    );

    return { byChannel, totalUnread };
  }, [messages, lastReadMap, clientId]);

  const activeChannelMeta = activeChannelId
    ? PIC_CHANNELS.find((c) => c.id === activeChannelId) || null
    : null;

  const activeChannelMessages = activeChannelId ? channelStats.byChannel[activeChannelId].messages : [];

  // Only active trucks inside terminal (PO list removed as requested)
  const activeTruckRefs = useMemo<PicChatReference[]>(() => {
    return stationInsights.activeTxs.slice(0, 6).map((tx) => ({
      type: 'TRUCK',
      id: tx.id,
      label: `${tx.vehiclePlate} · ${tx.supplierName}`,
      sublabel: tx.status.replace(/_/g, ' '),
    }));
  }, [stationInsights.activeTxs]);

  const handleOpenChannel = (channelId: PicChannelId) => {
    setActiveChannelId(channelId);
    markChannelAsRead(channelId);
    setIsAttachMenuOpen(false);
    setIsClearConfirmOpen(false);
    setUploadError(null);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = draftProfileName.trim() || 'Koordinator Operasional';
    const nextProfile = { name: cleanedName, role: draftProfileRole };
    setProfile(nextProfile);
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
    } catch {
      // Ignore storage errors
    }
    sendPresence(wsRef.current, nextProfile);
    setIsProfileEditorOpen(false);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    const lowerName = file.name.toLowerCase();
    const hasAllowedExt = ALLOWED_EXT_LIST.some((ext) => lowerName.endsWith(ext));
    if (!hasAllowedExt) {
      setUploadError('Format file harus Foto (JPG/PNG/WEBP/GIF) atau Dokumen (PDF, Word, Excel, PPT).');
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError('Ukuran file maksimal 8 MB.');
      return;
    }

    setIsUploadingFile(true);
    setIsAttachMenuOpen(false);

    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/pic-chat/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          dataBase64,
        }),
      });

      const data = (await res.json()) as { attachment?: PicChatAttachment; error?: string };
      if (!res.ok || !data.attachment) {
        setUploadError(data.error || 'Gagal mengunggah file lampiran.');
        return;
      }

      setPendingAttachment(data.attachment);
    } catch {
      setUploadError('Gagal mengunggah lampiran. Coba lagi.');
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleSendMessage = async (textOverride?: string) => {
    if (!activeChannelId || isUploadingFile) return;
    const cleanText = (textOverride ?? draftText).trim();
    const attachmentToSend = pendingAttachment || undefined;
    if (!cleanText && !attachmentToSend) return;

    const msgId = `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const optimisticMessage: PicChatMessage = {
      id: msgId,
      channelId: activeChannelId,
      senderClientId: clientId,
      senderName: profile.name,
      senderRole: profile.role,
      text: cleanText,
      reference: selectedRef || undefined,
      attachment: attachmentToSend,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => {
      if (prev.some((m) => m.id === msgId)) return prev;
      return [...prev, optimisticMessage];
    });
    markChannelAsRead(activeChannelId);
    setDraftText('');
    setSelectedRef(null);
    setPendingAttachment(null);
    setUploadError(null);
    setIsAttachMenuOpen(false);

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const evt: ChatClientEvent = {
        type: 'message:create',
        id: msgId,
        channelId: activeChannelId,
        senderClientId: clientId,
        senderName: profile.name,
        senderRole: profile.role,
        text: cleanText,
        reference: optimisticMessage.reference,
        attachment: attachmentToSend,
      };
      ws.send(JSON.stringify(evt));
      return;
    }

    try {
      await fetch('/api/pic-chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(optimisticMessage),
      });
    } catch {
      // Keep local message visible until reconnect
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const evt: ChatClientEvent = {
        type: 'message:delete',
        messageId,
        requesterClientId: clientId,
      };
      ws.send(JSON.stringify(evt));
      return;
    }
    try {
      await fetch(
        `/api/pic-chat/messages/${encodeURIComponent(messageId)}?clientId=${encodeURIComponent(clientId)}`,
        { method: 'DELETE' }
      );
    } catch {
      // Ignore network errors
    }
  };

  const handleClearHistory = async () => {
    const targetChannel = activeChannelId || undefined;
    setIsClearConfirmOpen(false);

    if (targetChannel) {
      setMessages((prev) => prev.filter((m) => m.channelId !== targetChannel));
    } else {
      setMessages([]);
    }

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const evt: ChatClientEvent = {
        type: 'messages:clear',
        channelId: targetChannel,
      };
      ws.send(JSON.stringify(evt));
      return;
    }

    try {
      const url = targetChannel
        ? `/api/pic-chat/messages?channelId=${encodeURIComponent(targetChannel)}`
        : '/api/pic-chat/messages';
      await fetch(url, { method: 'DELETE' });
    } catch {
      // Ignore network errors
    }
  };

  const renderChannelIcon = (channelId: PicChannelId) => {
    switch (channelId) {
      case 'ALL_PIC':
        return <Users className="w-4 h-4 text-amber-700" />;
      case 'SECURITY':
        return <ShieldCheck className="w-4 h-4 text-sky-700" />;
      case 'TIMBANG_MASUK':
        return <Scale className="w-4 h-4 text-indigo-700" />;
      case 'BONGKAR':
        return <Warehouse className="w-4 h-4 text-emerald-700" />;
      case 'TIMBANG_KELUAR':
        return <Scale className="w-4 h-4 text-orange-700" />;
      case 'QC_LAB':
        return <FlaskConical className="w-4 h-4 text-purple-700" />;
    }
  };

  const renderAttachmentIcon = (kind: PicAttachmentKind) => {
    switch (kind) {
      case 'IMAGE':
        return <ImageIcon className="w-4 h-4 text-sky-700 shrink-0" />;
      case 'EXCEL':
        return <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />;
      case 'PPT':
        return <Presentation className="w-4 h-4 text-orange-700 shrink-0" />;
      case 'PDF':
        return <FileText className="w-4 h-4 text-red-700 shrink-0" />;
      case 'WORD':
        return <FileText className="w-4 h-4 text-blue-700 shrink-0" />;
    }
  };

  const getRoleShortLabel = (role: PicSenderRole) =>
    ROLE_OPTIONS.find((r) => r.value === role)?.shortLabel || role;

  const isRoleOnline = (channelId: PicChannelId): boolean => {
    if (channelId === 'ALL_PIC') return onlineUsers.length > 0;
    return onlineUsers.some((u) => u.role === channelId);
  };

  const handleReferenceNavigate = (ref: PicChatReference) => {
    if (!onNavigate) return;
    const tx = transactions.find((t) => t.id === ref.id);
    if (!tx) {
      onNavigate('transactions');
      return;
    }
    const stageMap: Record<string, ActiveTab> = {
      GATE_IN: 'weigh-in',
      TIMBANG_MASUK: 'unloading',
      QC_CHECK: 'unloading',
      BONGKAR: 'weigh-out',
      TIMBANG_KELUAR: 'security',
      GATE_OUT: 'security',
      COMPLETED: 'transactions',
    };
    onNavigate(stageMap[tx.status] || 'dashboard', tx.id);
  };

  const buildLastMessagePreview = (msg: PicChatMessage): string => {
    if (msg.text) {
      return `${msg.senderName}: ${msg.text}`;
    }
    if (msg.attachment) {
      return `${msg.senderName}: [${msg.attachment.kind === 'IMAGE' ? 'Foto' : msg.attachment.kind}] ${msg.attachment.fileName}`;
    }
    return msg.senderName;
  };

  return (
    <>
      {/* Hidden File Inputs for Photo & Document Uploads */}
      <input
        ref={photoInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif"
        onChange={handleFileSelected}
        className="hidden"
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Fullscreen In-App Image Lightbox Preview */}
      {previewImage && isSafeAttachmentUrl(previewImage.url) && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{previewImage.fileName}</p>
                {previewImage.sizeBytes > 0 && (
                  <p className="text-[10.5px] text-slate-500 font-mono-num">
                    {formatFileSize(previewImage.sizeBytes)}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`${previewImage.url}?download=1&name=${encodeURIComponent(previewImage.fileName)}`}
                  download={previewImage.fileName}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Foto
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewImage(null)}
                  className="p-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Tutup Pratinjau"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-100 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={previewImage.url}
                alt={previewImage.fileName}
                className="max-w-full max-h-[68vh] rounded-lg object-contain shadow-sm"
              />
            </div>
          </div>
        </div>
      )}

      <div className="fixed bottom-20 lg:bottom-5 right-4 lg:right-5 z-40 flex flex-col items-end gap-3">
        {/* Floating Chat Popup Window */}
        {isOpen && (
          <div className="w-[360px] sm:w-[400px] max-w-[calc(100vw-24px)] h-[540px] max-h-[calc(100vh-110px)] bg-white border border-slate-300 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-3.5 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {activeChannelMeta ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChannelId(null);
                      setIsAttachMenuOpen(false);
                      setIsClearConfirmOpen(false);
                      setUploadError(null);
                    }}
                    className="p-1.5 rounded-lg bg-white border border-amber-200 text-slate-700 hover:bg-amber-100 transition-colors cursor-pointer shrink-0"
                    title="Kembali ke Daftar PIC"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                ) : (
                  <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/60 flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4 text-amber-800" />
                  </div>
                )}

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-extrabold text-slate-900 truncate">
                      {activeChannelMeta ? activeChannelMeta.name : 'Chat PIC Alur Operasional'}
                    </h3>
                    {onlineUsers.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-lime-100 border border-lime-400 text-[9.5px] font-bold text-lime-900 whitespace-nowrap shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-lime-600 inline-block" />
                        {onlineUsers.length} Online
                      </span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-600 truncate">
                    {activeChannelMeta
                      ? activeChannelMeta.subtitle
                      : `Pengirim: ${profile.name} (${getRoleShortLabel(profile.role)})`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {(activeChannelMeta ? activeChannelMessages.length > 0 : messages.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileEditorOpen(false);
                      setIsClearConfirmOpen((prev) => !prev);
                    }}
                    className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                      isClearConfirmOpen
                        ? 'bg-red-100 border-red-400 text-red-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:text-red-700 hover:bg-red-50 hover:border-red-300'
                    }`}
                    title={
                      activeChannelMeta
                        ? `Hapus Histori Chat ${activeChannelMeta.shortName}`
                        : 'Hapus Semua Histori Chat'
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsClearConfirmOpen(false);
                    setDraftProfileName(profile.name);
                    setDraftProfileRole(profile.role);
                    setIsProfileEditorOpen((prev) => !prev);
                  }}
                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                    isProfileEditorOpen
                      ? 'bg-amber-500 border-amber-600 text-slate-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                  title="Atur Nama & Peran PIC Pengirim"
                >
                  <UserCog className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsClearConfirmOpen(false);
                    setIsOpen(false);
                  }}
                  className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Tutup Chat"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Inline Clear History Confirmation Bar */}
            {isClearConfirmOpen && (
              <div className="px-3.5 py-2.5 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2 shrink-0">
                <div className="text-[11px] font-bold text-red-900 leading-snug">
                  {activeChannelMeta
                    ? `Hapus semua histori chat ${activeChannelMeta.shortName}?`
                    : `Hapus seluruh histori chat (${messages.length} pesan)?`}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsClearConfirmOpen(false)}
                    className="px-2.5 py-1 rounded-md bg-white border border-slate-300 text-[10.5px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[10.5px] font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Hapus
                  </button>
                </div>
              </div>
            )}

            {/* Inline Sender Profile Editor */}
            {isProfileEditorOpen && (
              <form
                onSubmit={handleSaveProfile}
                className="px-3.5 py-3 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0"
              >
                <div className="text-[11px] font-bold text-slate-800">
                  Identitas Pengirim Chat Operasional
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={draftProfileName}
                    onChange={(e) => setDraftProfileName(e.target.value)}
                    maxLength={60}
                    placeholder="Nama Petugas / PIC"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-amber-500"
                  />
                  <select
                    value={draftProfileRole}
                    onChange={(e) => setDraftProfileRole(e.target.value as PicSenderRole)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-amber-500"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsProfileEditorOpen(false)}
                    className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-bold cursor-pointer"
                  >
                    <Check className="w-3 h-3" />
                    Simpan
                  </button>
                </div>
              </form>
            )}

            {/* VIEW 1: PIC Directory List */}
            {!activeChannelMeta ? (
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 bg-white">
                <div className="px-3.5 py-2 bg-slate-50/80 text-[10.5px] font-semibold text-slate-600">
                  Pilih PIC Alur Operasional Penerimaan untuk mulai koordinasi:
                </div>
                {PIC_CHANNELS.map((ch) => {
                  const stat = channelStats.byChannel[ch.id];
                  const queueCount = stationInsights.queueByChannel[ch.id];
                  const online = isRoleOnline(ch.id);

                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleOpenChannel(ch.id)}
                      className="w-full text-left px-3.5 py-3 hover:bg-amber-50/60 transition-colors flex items-start gap-3 cursor-pointer"
                    >
                      <div className="relative w-9 h-9 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                        {renderChannelIcon(ch.id)}
                        {online && (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-lime-500 border-2 border-white"
                            title="PIC terhubung"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {ch.name}
                          </span>
                          <span className="text-[10px] font-mono-num text-slate-500 shrink-0">
                            {stat.lastMessage ? formatShortDateOrTime(stat.lastMessage.createdAt) : ''}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className="text-[11px] text-slate-600 truncate">
                            {stat.lastMessage
                              ? buildLastMessagePreview(stat.lastMessage)
                              : ch.subtitle}
                          </p>
                          {stat.unreadCount > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-red-600 text-white text-[10px] font-black font-mono-num flex items-center justify-center shrink-0">
                              {stat.unreadCount > 99 ? '99+' : stat.unreadCount}
                            </span>
                          )}
                        </div>
                        {queueCount > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-bold text-sky-900 font-mono-num">
                              <Truck className="w-3 h-3 text-sky-600" />
                              {ch.id === 'QC_LAB'
                                ? `${queueCount} menunggu lab`
                                : `${queueCount} truk aktif`}
                            </span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              /* VIEW 2: Active PIC Chat Room */
              <>
                {/* Station Context Strip */}
                <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[10.5px] shrink-0">
                  <span className="text-slate-600 font-semibold truncate">
                    {stationInsights.queueByChannel[activeChannelMeta.id] > 0
                      ? activeChannelMeta.id === 'QC_LAB'
                        ? `${stationInsights.queueByChannel[activeChannelMeta.id]} ritase menunggu input hasil QC-PA`
                        : `${stationInsights.queueByChannel[activeChannelMeta.id]} armada sedang di tahap ini`
                      : activeChannelMeta.subtitle}
                  </span>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        onNavigate(activeChannelMeta.stageTab);
                      }}
                      className="inline-flex items-center gap-1 font-bold text-amber-800 hover:text-amber-950 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Buka Menu</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Message Feed */}
                <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 bg-slate-50/60">
                  {activeChannelMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8">
                      <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center mb-2">
                        {renderChannelIcon(activeChannelMeta.id)}
                      </div>
                      <p className="text-xs font-bold text-slate-800">
                        Ruang Koordinasi {activeChannelMeta.shortName}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        Kirim pesan, foto lapangan, atau dokumen (PDF, Word, Excel, PPT) langsung ke PIC {activeChannelMeta.shortName}.
                      </p>
                    </div>
                  ) : (
                    activeChannelMessages.map((msg) => {
                      const isMine = msg.senderClientId === clientId;
                      const safeAtt =
                        msg.attachment && isSafeAttachmentUrl(msg.attachment.url)
                          ? msg.attachment
                          : null;

                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-0.5 px-1">
                            <span className="text-[10px] font-bold text-slate-700">
                              {isMine ? 'Anda' : msg.senderName}
                            </span>
                            <span className="px-1.5 py-0.2 rounded bg-slate-200/80 text-[9px] font-bold text-slate-700">
                              {getRoleShortLabel(msg.senderRole)}
                            </span>
                          </div>
                          <div
                            className={`group relative max-w-[88%] rounded-2xl px-3 py-2 text-xs shadow-xs ${
                              isMine
                                ? 'bg-amber-100 border border-amber-300 text-slate-900 rounded-tr-sm'
                                : 'bg-white border border-slate-200 text-slate-900 rounded-tl-sm'
                            }`}
                          >
                            {msg.reference && msg.reference.type === 'TRUCK' && (
                              <button
                                type="button"
                                onClick={() => handleReferenceNavigate(msg.reference!)}
                                className="mb-1.5 w-full text-left px-2 py-1 rounded-lg bg-white/90 border border-slate-300/80 hover:border-amber-500 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="text-[10px] font-extrabold text-slate-900 flex items-center gap-1 truncate">
                                    <Truck className="w-3 h-3 text-sky-600 shrink-0" />
                                    <span className="truncate">{msg.reference.label}</span>
                                  </div>
                                  {msg.reference.sublabel && (
                                    <div className="text-[9.5px] text-slate-600 truncate">
                                      {msg.reference.sublabel}
                                    </div>
                                  )}
                                </div>
                                <ArrowUpRight className="w-3 h-3 text-amber-700 shrink-0" />
                              </button>
                            )}

                            {/* File / Photo Attachment Display */}
                            {safeAtt && (
                              <div className="mb-1.5">
                                {safeAtt.kind === 'IMAGE' ? (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewImage(safeAtt)}
                                    className="block rounded-xl overflow-hidden border border-slate-300 bg-white hover:opacity-95 transition-opacity cursor-pointer text-left"
                                    title="Klik untuk perbesar foto"
                                  >
                                    <img
                                      src={safeAtt.url}
                                      alt={safeAtt.fileName}
                                      className="max-h-44 w-full object-cover"
                                      loading="lazy"
                                    />
                                    <div className="px-2 py-1 bg-white/95 border-t border-slate-200 flex items-center justify-between gap-2 text-[10px] text-slate-700">
                                      <span className="truncate font-semibold">{safeAtt.fileName}</span>
                                      {safeAtt.sizeBytes > 0 && (
                                        <span className="font-mono-num text-slate-500 shrink-0">
                                          {formatFileSize(safeAtt.sizeBytes)}
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                ) : (
                                  (() => {
                                    const badge = getAttachmentBadgeStyle(safeAtt.kind);
                                    return (
                                      <a
                                        href={`${safeAtt.url}?download=1&name=${encodeURIComponent(safeAtt.fileName)}`}
                                        download={safeAtt.fileName}
                                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-white border border-slate-300/90 hover:border-amber-500 transition-colors"
                                      >
                                        <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                                          {renderAttachmentIcon(safeAtt.kind)}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                          <p className="text-[11px] font-bold text-slate-900 truncate">
                                            {safeAtt.fileName}
                                          </p>
                                          <div className="flex items-center gap-1.5 mt-0.5">
                                            <span
                                              className={`px-1.5 py-0.2 rounded border text-[9px] font-extrabold ${badge.className}`}
                                            >
                                              {badge.label}
                                            </span>
                                            {safeAtt.sizeBytes > 0 && (
                                              <span className="text-[9.5px] font-mono-num text-slate-500">
                                                {formatFileSize(safeAtt.sizeBytes)}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                        <Download className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                                      </a>
                                    );
                                  })()
                                )}
                              </div>
                            )}

                            {msg.text && (
                              <p className="whitespace-pre-wrap break-words leading-relaxed">
                                {msg.text}
                              </p>
                            )}

                            <div className="mt-1 flex items-center justify-end gap-2 text-[9.5px] font-mono-num text-slate-500">
                              <span>{formatMessageTime(msg.createdAt)} WIB</span>
                              {isMine && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMessage(msg.id)}
                                  className="opacity-60 hover:opacity-100 text-slate-500 hover:text-red-600 cursor-pointer"
                                  title="Hapus pesan"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Quick Operational Templates */}
                <div className="px-3 py-1.5 bg-white border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto shrink-0">
                  {activeChannelMeta.quickReplies.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setDraftText(tpl)}
                      className="px-2 py-1 rounded-full bg-slate-100 hover:bg-amber-100 border border-slate-200 hover:border-amber-300 text-[10px] font-semibold text-slate-700 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>

                {/* Attachment Picker Drawer (Foto, Dokumen PDF/Word/Excel/PPT, & Active Trucks only — No PO) */}
                {isAttachMenuOpen && (
                  <div className="px-3 py-2.5 bg-slate-50 border-t border-slate-200 space-y-2.5 max-h-56 overflow-y-auto shrink-0">
                    <div className="text-[10.5px] font-bold text-slate-700">
                      Lampirkan Foto atau Dokumen:
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 hover:border-sky-400 hover:bg-sky-50/60 transition-colors text-left cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-lg bg-sky-100 border border-sky-200 flex items-center justify-center shrink-0">
                          <ImageIcon className="w-4 h-4 text-sky-700" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-slate-900">Foto</div>
                          <div className="text-[9.5px] text-slate-500 truncate">JPG, PNG, WEBP</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => docInputRef.current?.click()}
                        className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 hover:border-amber-400 hover:bg-amber-50/60 transition-colors text-left cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4 text-amber-800" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-slate-900">Dokumen</div>
                          <div className="text-[9.5px] text-slate-500 truncate">
                            PDF, Word, Excel, PPT
                          </div>
                        </div>
                      </button>
                    </div>

                    {activeTruckRefs.length > 0 && (
                      <div className="pt-1 border-t border-slate-200/80 space-y-1">
                        <div className="text-[10px] font-bold text-slate-600">
                          Atau Tandai Armada Aktif di Terminal:
                        </div>
                        {activeTruckRefs.map((ref) => (
                          <button
                            key={ref.id}
                            type="button"
                            onClick={() => {
                              setSelectedRef(ref);
                              setIsAttachMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-amber-400 hover:bg-amber-50/50 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">{ref.label}</div>
                              {ref.sublabel && (
                                <div className="text-[10px] text-slate-500 truncate">
                                  {ref.sublabel}
                                </div>
                              )}
                            </div>
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-900 border border-sky-200 shrink-0">
                              Armada
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Upload Error Banner */}
                {uploadError && (
                  <div className="px-3 py-1.5 bg-red-50 border-t border-red-200 flex items-center justify-between gap-2 text-[10.5px] text-red-900 font-semibold shrink-0">
                    <span>{uploadError}</span>
                    <button
                      type="button"
                      onClick={() => setUploadError(null)}
                      className="p-0.5 rounded text-red-800 hover:bg-red-200/60 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Uploading Indicator */}
                {isUploadingFile && (
                  <div className="px-3 py-1.5 bg-sky-50 border-t border-sky-200 flex items-center gap-2 text-[10.5px] text-sky-900 font-semibold shrink-0">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-700" />
                    <span>Mengunggah lampiran...</span>
                  </div>
                )}

                {/* Pending File/Photo Attachment Preview Bar */}
                {pendingAttachment && (
                  <div className="px-3 py-2 bg-amber-50 border-t border-amber-200 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      {pendingAttachment.kind === 'IMAGE' && isSafeAttachmentUrl(pendingAttachment.url) ? (
                        <img
                          src={pendingAttachment.url}
                          alt={pendingAttachment.fileName}
                          className="w-9 h-9 rounded-lg object-cover border border-amber-300 shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-white border border-amber-300 flex items-center justify-center shrink-0">
                          {renderAttachmentIcon(pendingAttachment.kind)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-slate-900 truncate">
                          {pendingAttachment.fileName}
                        </div>
                        <div className="text-[9.5px] text-slate-600 font-mono-num">
                          {getAttachmentBadgeStyle(pendingAttachment.kind).label} ·{' '}
                          {formatFileSize(pendingAttachment.sizeBytes)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingAttachment(null)}
                      className="p-1 rounded text-amber-900 hover:bg-amber-200/70 cursor-pointer shrink-0"
                      title="Hapus file lampiran"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Selected Active Truck Reference Chip */}
                {selectedRef && (
                  <div className="px-3 py-1.5 bg-sky-50 border-t border-sky-200 flex items-center justify-between gap-2 text-[10.5px] shrink-0">
                    <span className="font-bold text-sky-950 truncate">
                      Armada: {selectedRef.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedRef(null)}
                      className="p-0.5 rounded text-sky-800 hover:bg-sky-200/70 cursor-pointer"
                      title="Hapus tanda armada"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Composer Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendMessage();
                  }}
                  className="p-2.5 bg-white border-t border-slate-200 flex items-end gap-1.5 shrink-0"
                >
                  <button
                    type="button"
                    disabled={isUploadingFile}
                    onClick={() => setIsAttachMenuOpen((prev) => !prev)}
                    className={`p-2 rounded-xl border transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                      isAttachMenuOpen || pendingAttachment || selectedRef
                        ? 'bg-amber-100 border-amber-400 text-amber-900'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                    title="Lampirkan Foto atau Dokumen (PDF, Word, Excel, PPT)"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <textarea
                    rows={1}
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    maxLength={1000}
                    placeholder={`Tulis pesan ke ${activeChannelMeta.shortName}...`}
                    className="flex-1 resize-none max-h-24 px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-amber-500"
                  />

                  <button
                    type="submit"
                    disabled={isUploadingFile || (!draftText.trim() && !pendingAttachment)}
                    className="p-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-slate-950 font-bold transition-colors cursor-pointer shrink-0"
                    title="Kirim Pesan"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        )}

        {/* Floating Bottom-Right Trigger Button */}
        <button
          type="button"
          onClick={() => {
            setIsOpen((prev) => {
              const next = !prev;
              if (next && activeChannelId) {
                markChannelAsRead(activeChannelId);
              }
              return next;
            });
          }}
          className="relative inline-flex items-center gap-2 px-4 py-3 rounded-full bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs shadow-xl border-2 border-amber-300 transition-all cursor-pointer"
          title="Buka Chat PIC Alur Operasional Penerimaan"
        >
          {isOpen ? <X className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
          <span>Chat PIC</span>
          {channelStats.totalUnread > 0 && !isOpen && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-red-600 text-white text-[10px] font-black font-mono-num flex items-center justify-center shadow-md border-2 border-white">
              {channelStats.totalUnread > 99 ? '99+' : channelStats.totalUnread}
            </span>
          )}
        </button>
      </div>
    </>
  );
};
