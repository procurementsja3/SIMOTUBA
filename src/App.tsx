import React, { useState, useEffect, useCallback } from 'react';
import { X, FileSpreadsheet } from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { DashboardOverview } from './components/DashboardOverview';
import { PoManagement } from './components/PoManagement';
import { ScheduleArrivals } from './components/ScheduleArrivals';
import { PosSecurity } from './components/PosSecurity';
import { WeighbridgeInbound } from './components/WeighbridgeInbound';
import { QCLabCheck } from './components/QCLabCheck';
import { UnloadingStockpile } from './components/UnloadingStockpile';
import { WeighbridgeOutbound } from './components/WeighbridgeOutbound';
import { TransactionsTable } from './components/TransactionsTable';
import { DriverContactsReport } from './components/DriverContactsReport';
import { CoalOutgoingOperational } from './components/CoalOutgoingOperational';
import { GoogleSheetSyncModal } from './components/GoogleSheetSyncModal';
import { PrintableTicketModal } from './components/PrintableTicketModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OperationalPicChatWidget } from './components/OperationalPicChatWidget';
import {
  SheetMutationConfirmModal,
  SheetMutationConfirmRequest,
} from './components/SheetMutationConfirmModal';
import {
  storageService,
  READ_NOTIFICATIONS_LOCAL_SAVE_EVENT,
} from './services/storageService';
import { evaluatePoQuotaStatus } from './utils/poQuotaUtils';
import { formatDisplayTicketNumber } from './utils/ticketUtils';
import {
  normalizePurchaseOrdersSupplier,
  normalizeSchedulesSupplier,
  normalizeTransactionsSupplier,
  normalizeAuditLogsSupplier,
} from './utils/supplierUtils';
import { normalizeSchedulesWeightTo33k } from './utils/scheduleWeightUtils';
import { revisePoGarCalorieTargets } from './utils/garCalorieUtils';
import {
  mapTransactionStatusToScheduleStatus,
  reconcileSchedulesWithTransactions,
  createScheduleFromBackdateTransaction,
  ensureBackdateScheduleLinks,
} from './utils/scheduleSyncUtils';
import { reconcilePurchaseOrdersAutoClose } from './utils/poStatusUtils';
import { reconcileBorneoL9837UmCorrection } from './utils/vendorCorrectionUtils';
import {
  sanitizePurchaseOrdersForRemovedPo,
  sanitizeSchedulesForRemovedPo,
  sanitizeTransactionsForRemovedPo,
  sanitizeAuditLogsForRemovedPo,
} from './utils/poCleanupUtils';
import {
  loadStockSafetyConfig,
  saveStockSafetyConfig,
  StockSafetyConfig,
  STOCK_SAFETY_CONFIG_LOCAL_SAVE_EVENT,
} from './utils/stockEnduranceUtils';
import {
  googleSheetService,
  sheetsApiService,
  SheetsApiError,
  SHEET_TABS,
} from './services/googleSheetService';
import {
  auth,
  signInWithGoogleSheets,
  getGoogleAccessToken,
  clearGoogleAccessToken,
  ensureSimotubaAuth,
  simotubaFirestoreService,
} from './services/firebase';
import {
  ActiveTab,
  PurchaseOrder,
  ArrivalSchedule,
  CoalTransaction,
  CoalOutgoingRecord,
  GoogleSheetConfig,
  VisualQC,
  LabQCResults,
  AuditLogEntry,
  AuditEntityType,
} from './types/coal';
import { calculateDuration } from './utils/timeUtils';
import { resolveTransactionRitInfo } from './utils/ritUtils';
import { calculateToleranceMetrics } from './utils/toleranceUtils';

export default function App() {
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [schedules, setSchedules] = useState<ArrivalSchedule[]>([]);
  const [transactions, setTransactions] = useState<CoalTransaction[]>([]);
  const [coalOutgoing, setCoalOutgoing] = useState<CoalOutgoingRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [sheetConfig, setSheetConfig] = useState<GoogleSheetConfig>({
    webhookUrl: '',
    sheetName: 'Data_Monitoring_Batubara',
    autoSyncEnabled: false,
    syncStatus: 'IDLE',
  });

  // Google Sheets In-Memory Session State (for optional Google Sheets API mode)
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [sheetsAccessToken, setSheetsAccessToken] = useState<string | null>(() =>
    getGoogleAccessToken()
  );
  const [isCloudBusy, setIsCloudBusy] = useState<boolean>(false);
  const [hasPendingSheetChanges, setHasPendingSheetChanges] = useState<boolean>(false);
  const [sheetConfirmRequest, setSheetConfirmRequest] =
    useState<SheetMutationConfirmRequest | null>(null);
  const [sheetsFeedback, setSheetsFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [selectedTxId, setSelectedTxId] = useState<string | undefined>(undefined);
  const [pendingTransactionEditId, setPendingTransactionEditId] = useState<string | undefined>(undefined);
  const [selectedScheduleForGateIn, setSelectedScheduleForGateIn] = useState<ArrivalSchedule | null>(null);
  const [printingTx, setPrintingTx] = useState<CoalTransaction | null>(null);
  const mainScrollRef = React.useRef<HTMLDivElement | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);

  const [selectedPoForSchedule, setSelectedPoForSchedule] = useState<string | null>(null);
  const [selectedScheduleStatusFilter, setSelectedScheduleStatusFilter] = useState<string | null>(null);
  const [securitySubTab, setSecuritySubTab] = useState<'GATE_IN' | 'GATE_OUT'>('GATE_IN');

  const hasSheetsToken = Boolean(sheetsAccessToken);
  const isSheetsDbConfigured = Boolean(sheetConfig.spreadsheetId && sheetConfig.databaseEnabled);
  const isSheetsDbReady = Boolean(isSheetsDbConfigured && hasSheetsToken);
  const isAdminUser = true;

  // Permanently set light mode as the official standard
  useEffect(() => {
    document.body.classList.add('light-mode');
    document.documentElement.classList.add('light-mode');
    try {
      localStorage.setItem('simontuba_theme', 'light');
    } catch (e) {
      console.warn('Storage:', e);
    }
  }, []);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  const toastTimerRef = React.useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const lastCloudErrorToastAtRef = React.useRef<number>(0);

  const notifyCloudSyncError = useCallback(
    (err: unknown, contextLabel: string, options?: { silentPermissionToast?: boolean }) => {
      const msg = err instanceof Error ? err.message : String(err);
      const isPermissionErr =
        msg.includes('permission-denied') ||
        msg.includes('Missing or insufficient permissions');

      if (options?.silentPermissionToast && isPermissionErr) {
        return;
      }

      const now = Date.now();
      if (now - lastCloudErrorToastAtRef.current < 20000) return;

      if (msg.includes('auth/unauthorized-domain')) {
        lastCloudErrorToastAtRef.current = now;
        showToast(
          `Sinkronisasi antar-PC tertahan (${contextLabel}): daftarkan domain "${window.location.hostname}" di Firebase Authorized Domains (simotuba-bb).`
        );
      } else if (isPermissionErr) {
        lastCloudErrorToastAtRef.current = now;
        showToast(
          `Sinkronisasi antar-PC ditolak Firestore (${contextLabel}): periksa Firestore Rules di project simotuba-bb agar mengizinkan akses auth.`
        );
      } else if (
        msg.includes('operation-not-allowed') ||
        msg.includes('admin-restricted-operation')
      ) {
        lastCloudErrorToastAtRef.current = now;
        showToast(
          `Sinkronisasi antar-PC belum aktif: aktifkan Anonymous Sign-In di Firebase Authentication (simotuba-bb).`
        );
      } else if (!navigator.onLine) {
        lastCloudErrorToastAtRef.current = now;
        showToast(
          `Koneksi internet terputus (${contextLabel}). Data tersimpan sementara lokal & akan otomatis dikirim saat online.`
        );
      }
    },
    [showToast]
  );

  const persistToSimotubaFirebase = useCallback(
    async (
      op: () => Promise<void>,
      contextLabel: string,
      onSuccess?: () => void,
      options?: { silentPermissionToast?: boolean }
    ) => {
      try {
        await op();
        onSuccess?.();
      } catch (err) {
        console.warn(`Firestore sync (${contextLabel}) deferred to local outbox:`, err);
        notifyCloudSyncError(err, contextLabel, options);
      }
    },
    [notifyCloudSyncError]
  );

  const flushPendingCloudSync = useCallback(async () => {
    const syncState = storageService.getSyncState();
    if (syncState.pendingClearAll) {
      try {
        await simotubaFirestoreService.clearAllCollections();
        storageService.clearSyncState();
      } catch (err) {
        console.warn('Deferred cloud clearAll failed:', err);
      }
      return;
    }

    const currentPos = storageService.getPurchaseOrders();
    const currentSchs = storageService.getSchedules();
    const currentTxs = storageService.getTransactions();
    const currentOutgoing = storageService.getCoalOutgoing();
    const currentLogs = storageService.getAuditLogs();

    const poUpsertSet = new Set(syncState.upsertPoIds);
    const schUpsertSet = new Set(syncState.upsertScheduleIds);
    const txUpsertSet = new Set(syncState.upsertTransactionIds);
    const outUpsertSet = new Set(syncState.upsertOutgoingIds);
    const auditUpsertSet = new Set(syncState.upsertAuditIds);

    const upsertPos = currentPos.filter((p) => poUpsertSet.has(p.id));
    const upsertSchedules = currentSchs.filter((s) => schUpsertSet.has(s.id));
    const upsertTransactions = currentTxs.filter((t) => txUpsertSet.has(t.id));
    const upsertOutgoing = currentOutgoing.filter((o) => outUpsertSet.has(o.id));
    const upsertAuditLogs = currentLogs.filter((l) => auditUpsertSet.has(l.id));

    const hasPendingCore =
      upsertPos.length > 0 ||
      upsertSchedules.length > 0 ||
      upsertTransactions.length > 0 ||
      syncState.deletePoIds.length > 0 ||
      syncState.deleteScheduleIds.length > 0 ||
      syncState.deleteTransactionIds.length > 0;

    const hasPendingOutgoing =
      upsertOutgoing.length > 0 || syncState.deleteOutgoingIds.length > 0;

    const hasPendingAudit =
      upsertAuditLogs.length > 0 || syncState.deleteAuditIds.length > 0;

    if (hasPendingCore) {
      try {
        await simotubaFirestoreService.flushPendingOperations({
          upsertPos,
          upsertSchedules,
          upsertTransactions,
          deletePoIds: syncState.deletePoIds,
          deleteScheduleIds: syncState.deleteScheduleIds,
          deleteTransactionIds: syncState.deleteTransactionIds,
        });

        storageService.markCloudUpsertsAcked('po', upsertPos.map((p) => p.id));
        storageService.markCloudUpsertsAcked('schedule', upsertSchedules.map((s) => s.id));
        storageService.markCloudUpsertsAcked('transaction', upsertTransactions.map((t) => t.id));
        storageService.markCloudDeletesAcked('po', syncState.deletePoIds);
        storageService.markCloudDeletesAcked('schedule', syncState.deleteScheduleIds);
        storageService.markCloudDeletesAcked('transaction', syncState.deleteTransactionIds);
      } catch (err) {
        console.warn('Deferred flushPendingCloudSync (core) failed:', err);
        notifyCloudSyncError(err, 'Sinkronisasi Tertunda');
      }
    }

    if (hasPendingOutgoing) {
      try {
        await simotubaFirestoreService.flushPendingOperations({
          upsertPos: [],
          upsertSchedules: [],
          upsertTransactions: [],
          upsertOutgoing,
          deletePoIds: [],
          deleteScheduleIds: [],
          deleteTransactionIds: [],
          deleteOutgoingIds: syncState.deleteOutgoingIds,
        });

        storageService.markCloudUpsertsAcked('outgoing', upsertOutgoing.map((o) => o.id));
        storageService.markCloudDeletesAcked('outgoing', syncState.deleteOutgoingIds);
      } catch (err) {
        console.warn('Deferred flushPendingCloudSync (outgoing) failed:', err);
        notifyCloudSyncError(err, 'Pengeluaran Batubara (coal_outgoing)');
      }
    }

    if (hasPendingAudit) {
      try {
        if (upsertAuditLogs.length > 0) {
          await simotubaFirestoreService.saveAuditLogs(upsertAuditLogs);
          storageService.markCloudUpsertsAcked('audit', upsertAuditLogs.map((l) => l.id));
        }
        if (syncState.deleteAuditIds.length > 0) {
          await simotubaFirestoreService.deleteAuditLogs(syncState.deleteAuditIds);
          storageService.markCloudDeletesAcked('audit', syncState.deleteAuditIds);
        }
      } catch (err) {
        console.warn('Deferred flushPendingCloudSync (audit) failed:', err);
      }
    }

    if (syncState.pendingStockSafetySync) {
      try {
        await simotubaFirestoreService.saveStockSafetyConfig(loadStockSafetyConfig());
        storageService.setPendingSettingsSync({ stockSafety: false });
      } catch (err) {
        console.warn('Deferred stockSafetyConfig sync warning:', err);
      }
    }

    if (syncState.pendingSheetConfigSync) {
      try {
        await simotubaFirestoreService.saveSheetConfig(storageService.getSheetConfig());
        storageService.setPendingSettingsSync({ sheetConfig: false });
      } catch (err) {
        console.warn('Deferred sheetConfig sync warning:', err);
      }
    }

    if (syncState.pendingReadNotifsSync) {
      try {
        await simotubaFirestoreService.saveReadNotifications(storageService.getReadNotificationIds());
        storageService.setPendingSettingsSync({ readNotifs: false });
      } catch (err) {
        console.warn('Deferred readNotifications sync warning:', err);
      }
    }
  }, [notifyCloudSyncError]);

  // Load initial local cache + connect silently to simotuba-bb Firestore with auto-reconnect & tab-focus refresh
  useEffect(() => {
    const localPos = storageService.getPurchaseOrders();
    const localRawSchs = storageService.getSchedules();
    const localRawTxs = storageService.getTransactions();
    const localDeletedSchIds = new Set(storageService.getSyncState().deleteScheduleIds);
    const backdateLinked = ensureBackdateScheduleLinks(
      localRawSchs,
      localRawTxs,
      localDeletedSchIds
    );
    const localTxs = backdateLinked.transactions;
    if (backdateLinked.updatedTransactionIds.length > 0) {
      storageService.saveTransactions(localTxs);
      storageService.markLocalUpserts('transaction', backdateLinked.updatedTransactionIds);
    }
    const localReconciled = reconcileSchedulesWithTransactions(
      backdateLinked.schedules,
      localTxs
    );
    const localVendorFix = reconcileBorneoL9837UmCorrection(
      localPos,
      localReconciled.items,
      localTxs
    );
    const localSchs = localVendorFix.schedules;
    const localFinalTxs = localVendorFix.transactions;
    const localTxUpserts = Array.from(
      new Set([
        ...backdateLinked.updatedTransactionIds,
        ...localVendorFix.changedTransactionIds,
      ])
    );
    if (localVendorFix.changedTransactionIds.length > 0) {
      storageService.saveTransactions(localFinalTxs);
      storageService.markLocalUpserts('transaction', localTxUpserts);
    }
    const localSchUpserts = Array.from(
      new Set([
        ...backdateLinked.addedScheduleIds,
        ...localReconciled.changedIds,
        ...localVendorFix.changedScheduleIds,
      ])
    );
    if (localSchUpserts.length > 0) {
      storageService.saveSchedules(localSchs);
      storageService.markLocalUpserts('schedule', localSchUpserts);
    }

    const localPoAutoClose = reconcilePurchaseOrdersAutoClose(
      localVendorFix.purchaseOrders,
      localSchs,
      localFinalTxs
    );
    const nextLocalPos = localPoAutoClose.items;
    const localPoUpserts = Array.from(
      new Set([...localVendorFix.changedPoIds, ...localPoAutoClose.changedIds])
    );
    if (localPoUpserts.length > 0) {
      storageService.savePurchaseOrders(nextLocalPos);
      storageService.markLocalUpserts('po', localPoUpserts);
    }

    setPurchaseOrders(nextLocalPos);
    setSchedules(localSchs);
    setTransactions(localFinalTxs);
    setCoalOutgoing(storageService.getCoalOutgoing());
    setSheetConfig(storageService.getSheetConfig());
    setAuditLogs(storageService.getAuditLogs());

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (user) {
        setFirebaseUser(user);
        setSheetsAccessToken(getGoogleAccessToken());
      } else {
        clearGoogleAccessToken();
        setSheetsAccessToken(null);
        setFirebaseUser(null);
      }
    });

    const sortPos = (list: PurchaseOrder[]) =>
      [...list].sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
    const sortSchedules = (list: ArrivalSchedule[]) =>
      [...list].sort(
        (a, b) =>
          new Date(b.createdAt || b.etaDateTime || 0).getTime() -
          new Date(a.createdAt || a.etaDateTime || 0).getTime()
      );
    const sortTransactions = (list: CoalTransaction[]) =>
      [...list].sort(
        (a, b) => new Date(b.gateInTime || 0).getTime() - new Date(a.gateInTime || 0).getTime()
      );
    const sortOutgoing = (list: CoalOutgoingRecord[]) =>
      [...list].sort(
        (a, b) =>
          new Date(b.date || b.createdAt || 0).getTime() -
          new Date(a.date || a.createdAt || 0).getTime()
      );
    const sortAuditLogs = (list: AuditLogEntry[]) =>
      [...list]
        .sort(
          (a, b) =>
            new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
        )
        .slice(0, 500);

    let isDisposed = false;
    let unsubscribeFirestore: (() => void) | null = null;
    let retryTimer: number | null = null;
    let retryDelayMs = 5000;
    let isConnecting = false;
    let isRefreshing = false;

    const applyCloudSnapshot = (cloud: {
      purchaseOrders: PurchaseOrder[];
      schedules: ArrivalSchedule[];
      transactions: CoalTransaction[];
      coalOutgoing: CoalOutgoingRecord[] | null;
      auditLogs: AuditLogEntry[] | null;
      stockSafetyConfig: StockSafetyConfig | null;
      sheetConfig: GoogleSheetConfig | null;
      readNotificationIds: string[] | null;
    }) => {
      if (isDisposed) return;

      const latestLocalPos = storageService.getPurchaseOrders();
      const latestLocalSchs = storageService.getSchedules();
      const latestLocalTxs = storageService.getTransactions();
      const latestLocalOut = storageService.getCoalOutgoing();
      const latestLocalLogs = storageService.getAuditLogs();

      const cloudTxClean = sanitizeTransactionsForRemovedPo(cloud.transactions);
      const cloudSchClean = sanitizeSchedulesForRemovedPo(cloud.schedules);
      const cloudPoClean = sanitizePurchaseOrdersForRemovedPo(
        cloud.purchaseOrders,
        cloudTxClean.items
      );

      const cloudPoSupplierNorm = normalizePurchaseOrdersSupplier(cloudPoClean.items);
      const cloudPoGarNorm = revisePoGarCalorieTargets(cloudPoSupplierNorm.items);
      const cloudPoChangedIds = Array.from(
        new Set([...cloudPoSupplierNorm.changedIds, ...cloudPoGarNorm.changedIds])
      );
      const cloudSchSupplierNorm = normalizeSchedulesSupplier(cloudSchClean.items);
      const cloudSchWeightNorm = normalizeSchedulesWeightTo33k(cloudSchSupplierNorm.items);
      const cloudSchChangedIds = Array.from(
        new Set([...cloudSchSupplierNorm.changedIds, ...cloudSchWeightNorm.changedIds])
      );
      const cloudTxNorm = normalizeTransactionsSupplier(cloudTxClean.items);

      const poMerge = storageService.mergeCloudCollection('po', cloudPoGarNorm.items, latestLocalPos);
      const schMerge = storageService.mergeCloudCollection(
        'schedule',
        cloudSchWeightNorm.items,
        latestLocalSchs
      );
      const txMerge = storageService.mergeCloudCollection('transaction', cloudTxNorm.items, latestLocalTxs);

      const deletedSchIdSet = new Set(storageService.getSyncState().deleteScheduleIds);
      const backdateLinked = ensureBackdateScheduleLinks(
        schMerge.merged,
        sortTransactions(txMerge.merged),
        deletedSchIdSet
      );
      const nextTxsMerged = sortTransactions(backdateLinked.transactions);
      const schReconciled = reconcileSchedulesWithTransactions(
        backdateLinked.schedules,
        nextTxsMerged
      );
      const cloudVendorFix = reconcileBorneoL9837UmCorrection(
        sortPos(poMerge.merged),
        sortSchedules(schReconciled.items),
        nextTxsMerged
      );
      const nextTxsFinal = sortTransactions(cloudVendorFix.transactions);
      const nextSchsMerged = sortSchedules(cloudVendorFix.schedules);
      const poAutoClose = reconcilePurchaseOrdersAutoClose(
        cloudVendorFix.purchaseOrders,
        nextSchsMerged,
        nextTxsFinal
      );
      const nextPosMerged = sortPos(poAutoClose.items);

      setPurchaseOrders(nextPosMerged);
      storageService.savePurchaseOrders(nextPosMerged);
      setSchedules(nextSchsMerged);
      storageService.saveSchedules(nextSchsMerged);
      setTransactions(nextTxsFinal);
      storageService.saveTransactions(nextTxsFinal);

      if (cloud.coalOutgoing !== null) {
        const outMerge = storageService.mergeCloudCollection(
          'outgoing',
          cloud.coalOutgoing,
          latestLocalOut
        );
        const nextOutMerged = sortOutgoing(outMerge.merged);
        setCoalOutgoing(nextOutMerged);
        storageService.saveCoalOutgoing(nextOutMerged);
      }

      if (cloud.auditLogs !== null) {
        const cleanCloudLogs = sanitizeAuditLogsForRemovedPo(cloud.auditLogs);
        const normCloudLogs = normalizeAuditLogsSupplier(cleanCloudLogs.items);
        const auditMerge = storageService.mergeCloudCollection(
          'audit',
          normCloudLogs.items,
          latestLocalLogs
        );
        const nextLogsMerged = sortAuditLogs(auditMerge.merged);
        setAuditLogs(nextLogsMerged);
        storageService.saveAuditLogs(nextLogsMerged);
      }

      const currentSyncState = storageService.getSyncState();
      if (cloud.stockSafetyConfig !== null && !currentSyncState.pendingStockSafetySync) {
        saveStockSafetyConfig(cloud.stockSafetyConfig, { fromCloud: true });
      }

      if (cloud.sheetConfig !== null && !currentSyncState.pendingSheetConfigSync) {
        setSheetConfig(cloud.sheetConfig);
        storageService.saveSheetConfig(cloud.sheetConfig);
      }

      if (cloud.readNotificationIds !== null) {
        const readMerge = storageService.mergeReadNotificationIds(cloud.readNotificationIds);
        if (readMerge.needsPush) {
          storageService.setPendingSettingsSync({ readNotifs: true });
        }
      }

      const allPoUpsertIds = Array.from(
        new Set([
          ...cloudPoChangedIds,
          ...cloudVendorFix.changedPoIds,
          ...poAutoClose.changedIds,
        ])
      );
      if (allPoUpsertIds.length > 0) {
        storageService.markLocalUpserts('po', allPoUpsertIds);
      }
      const allSchUpsertIds = Array.from(
        new Set([
          ...cloudSchChangedIds,
          ...backdateLinked.addedScheduleIds,
          ...schReconciled.changedIds,
          ...cloudVendorFix.changedScheduleIds,
        ])
      );
      if (allSchUpsertIds.length > 0) {
        storageService.markLocalUpserts('schedule', allSchUpsertIds);
      }
      const allTxUpsertIds = Array.from(
        new Set([
          ...cloudTxNorm.changedIds,
          ...backdateLinked.updatedTransactionIds,
          ...cloudVendorFix.changedTransactionIds,
        ])
      );
      if (allTxUpsertIds.length > 0) {
        storageService.markLocalUpserts('transaction', allTxUpsertIds);
      }
      if (cloudPoClean.removedIds.length > 0) {
        storageService.markLocalDeletes('po', cloudPoClean.removedIds);
      }
      if (cloudSchClean.removedIds.length > 0) {
        storageService.markLocalDeletes('schedule', cloudSchClean.removedIds);
      }
      if (cloudTxClean.removedIds.length > 0) {
        storageService.markLocalDeletes('transaction', cloudTxClean.removedIds);
      }
    };

    const scheduleReconnect = () => {
      if (isDisposed || retryTimer !== null) return;
      const delay = retryDelayMs;
      retryDelayMs = Math.min(retryDelayMs * 2, 30000);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        void connectSimotubaFirestore();
      }, delay);
    };

    const connectSimotubaFirestore = async () => {
      if (isDisposed || isConnecting) return;
      isConnecting = true;
      try {
        await ensureSimotubaAuth();
        if (isDisposed) return;

        const cloud = await simotubaFirestoreService.fetchAllSnapshot();
        if (isDisposed) return;

        applyCloudSnapshot(cloud);
        void flushPendingCloudSync();

        unsubscribeFirestore?.();
        unsubscribeFirestore = simotubaFirestoreService.subscribeAll({
          onPurchaseOrders: (nextPos) => {
            if (isDisposed) return;
            const latestLocal = storageService.getPurchaseOrders();
            const latestSchs = storageService.getSchedules();
            const latestTxs = storageService.getTransactions();
            const cleaned = sanitizePurchaseOrdersForRemovedPo(nextPos, latestTxs);
            const supplierNorm = normalizePurchaseOrdersSupplier(cleaned.items);
            const garNorm = revisePoGarCalorieTargets(supplierNorm.items);
            const { merged } = storageService.mergeCloudCollection('po', garNorm.items, latestLocal);
            const vendorFix = reconcileBorneoL9837UmCorrection(merged, latestSchs, latestTxs);
            const poAutoClose = reconcilePurchaseOrdersAutoClose(
              vendorFix.purchaseOrders,
              vendorFix.schedules,
              vendorFix.transactions
            );
            const changedIds = Array.from(
              new Set([
                ...supplierNorm.changedIds,
                ...garNorm.changedIds,
                ...vendorFix.changedPoIds,
                ...poAutoClose.changedIds,
              ])
            );
            const sorted = sortPos(poAutoClose.items);
            setPurchaseOrders(sorted);
            storageService.savePurchaseOrders(sorted);
            if (vendorFix.changedScheduleIds.length > 0) {
              const sortedSchs = sortSchedules(vendorFix.schedules);
              setSchedules(sortedSchs);
              storageService.saveSchedules(sortedSchs);
              storageService.markLocalUpserts('schedule', vendorFix.changedScheduleIds);
            }
            if (vendorFix.changedTransactionIds.length > 0) {
              const sortedTxs = sortTransactions(vendorFix.transactions);
              setTransactions(sortedTxs);
              storageService.saveTransactions(sortedTxs);
              storageService.markLocalUpserts('transaction', vendorFix.changedTransactionIds);
            }
            if (changedIds.length > 0) {
              storageService.markLocalUpserts('po', changedIds);
            }
            if (
              changedIds.length > 0 ||
              vendorFix.changedScheduleIds.length > 0 ||
              vendorFix.changedTransactionIds.length > 0
            ) {
              void flushPendingCloudSync();
            }
          },
          onSchedules: (nextSchs) => {
            if (isDisposed) return;
            const latestLocal = storageService.getSchedules();
            const latestPos = storageService.getPurchaseOrders();
            const latestTxs = storageService.getTransactions();
            const cleaned = sanitizeSchedulesForRemovedPo(nextSchs);
            const supplierNorm = normalizeSchedulesSupplier(cleaned.items);
            const weightNorm = normalizeSchedulesWeightTo33k(supplierNorm.items);
            const { merged } = storageService.mergeCloudCollection(
              'schedule',
              weightNorm.items,
              latestLocal
            );
            const reconciled = reconcileSchedulesWithTransactions(merged, latestTxs);
            const vendorFix = reconcileBorneoL9837UmCorrection(
              latestPos,
              reconciled.items,
              latestTxs
            );
            const changedIds = Array.from(
              new Set([
                ...supplierNorm.changedIds,
                ...weightNorm.changedIds,
                ...reconciled.changedIds,
                ...vendorFix.changedScheduleIds,
              ])
            );
            const sorted = sortSchedules(vendorFix.schedules);
            setSchedules(sorted);
            storageService.saveSchedules(sorted);
            if (vendorFix.changedTransactionIds.length > 0) {
              const sortedTxs = sortTransactions(vendorFix.transactions);
              setTransactions(sortedTxs);
              storageService.saveTransactions(sortedTxs);
              storageService.markLocalUpserts('transaction', vendorFix.changedTransactionIds);
            }
            const poAutoClose = reconcilePurchaseOrdersAutoClose(
              vendorFix.purchaseOrders,
              sorted,
              vendorFix.transactions
            );
            const poChangedIds = Array.from(
              new Set([...vendorFix.changedPoIds, ...poAutoClose.changedIds])
            );
            if (poChangedIds.length > 0) {
              const sortedPos = sortPos(poAutoClose.items);
              setPurchaseOrders(sortedPos);
              storageService.savePurchaseOrders(sortedPos);
              storageService.markLocalUpserts('po', poChangedIds);
            }
            if (changedIds.length > 0) {
              storageService.markLocalUpserts('schedule', changedIds);
            }
            if (
              changedIds.length > 0 ||
              vendorFix.changedTransactionIds.length > 0 ||
              poChangedIds.length > 0
            ) {
              void flushPendingCloudSync();
            }
          },
          onTransactions: (nextTxs) => {
            if (isDisposed) return;
            const latestLocal = storageService.getTransactions();
            const latestPos = storageService.getPurchaseOrders();
            const cleaned = sanitizeTransactionsForRemovedPo(nextTxs);
            const norm = normalizeTransactionsSupplier(cleaned.items);
            const { merged } = storageService.mergeCloudCollection('transaction', norm.items, latestLocal);
            const latestSchs = storageService.getSchedules();
            const deletedSchIds = new Set(storageService.getSyncState().deleteScheduleIds);
            const backdateLinked = ensureBackdateScheduleLinks(
              latestSchs,
              sortTransactions(merged),
              deletedSchIds
            );
            const sorted = sortTransactions(backdateLinked.transactions);
            setTransactions(sorted);
            storageService.saveTransactions(sorted);
            if (backdateLinked.updatedTransactionIds.length > 0) {
              storageService.markLocalUpserts('transaction', backdateLinked.updatedTransactionIds);
            }
            const reconciled = reconcileSchedulesWithTransactions(backdateLinked.schedules, sorted);
            const vendorFix = reconcileBorneoL9837UmCorrection(
              latestPos,
              reconciled.items,
              sorted
            );
            const finalTxsForPo =
              vendorFix.changedTransactionIds.length > 0
                ? sortTransactions(vendorFix.transactions)
                : sorted;
            if (vendorFix.changedTransactionIds.length > 0) {
              setTransactions(finalTxsForPo);
              storageService.saveTransactions(finalTxsForPo);
              storageService.markLocalUpserts('transaction', vendorFix.changedTransactionIds);
            }
            const schUpserts = Array.from(
              new Set([
                ...backdateLinked.addedScheduleIds,
                ...reconciled.changedIds,
                ...vendorFix.changedScheduleIds,
              ])
            );
            const finalSchsForPo =
              schUpserts.length > 0 ? sortSchedules(vendorFix.schedules) : latestSchs;
            if (schUpserts.length > 0) {
              setSchedules(finalSchsForPo);
              storageService.saveSchedules(finalSchsForPo);
              storageService.markLocalUpserts('schedule', schUpserts);
            }
            const poAutoClose = reconcilePurchaseOrdersAutoClose(
              vendorFix.purchaseOrders,
              finalSchsForPo,
              finalTxsForPo
            );
            const poChangedIds = Array.from(
              new Set([...vendorFix.changedPoIds, ...poAutoClose.changedIds])
            );
            if (poChangedIds.length > 0) {
              const sortedPos = sortPos(poAutoClose.items);
              setPurchaseOrders(sortedPos);
              storageService.savePurchaseOrders(sortedPos);
              storageService.markLocalUpserts('po', poChangedIds);
            }
            if (
              schUpserts.length > 0 ||
              backdateLinked.updatedTransactionIds.length > 0 ||
              vendorFix.changedTransactionIds.length > 0 ||
              poChangedIds.length > 0
            ) {
              void flushPendingCloudSync();
            }
          },
          onCoalOutgoing: (nextOut) => {
            if (isDisposed) return;
            const latestLocal = storageService.getCoalOutgoing();
            const { merged } = storageService.mergeCloudCollection('outgoing', nextOut, latestLocal);
            const sorted = sortOutgoing(merged);
            setCoalOutgoing(sorted);
            storageService.saveCoalOutgoing(sorted);
          },
          onAuditLogs: (nextLogs) => {
            if (isDisposed) return;
            const latestLocal = storageService.getAuditLogs();
            const cleaned = sanitizeAuditLogsForRemovedPo(nextLogs);
            const norm = normalizeAuditLogsSupplier(cleaned.items);
            const { merged } = storageService.mergeCloudCollection('audit', norm.items, latestLocal);
            const sorted = sortAuditLogs(merged);
            setAuditLogs(sorted);
            storageService.saveAuditLogs(sorted);
          },
          onStockSafetyConfig: (nextCfg) => {
            if (isDisposed || storageService.getSyncState().pendingStockSafetySync) return;
            saveStockSafetyConfig(nextCfg, { fromCloud: true });
          },
          onSheetConfig: (nextCfg) => {
            if (isDisposed || storageService.getSyncState().pendingSheetConfigSync) return;
            setSheetConfig(nextCfg);
            storageService.saveSheetConfig(nextCfg);
          },
          onReadNotificationIds: (cloudIds) => {
            if (isDisposed) return;
            const res = storageService.mergeReadNotificationIds(cloudIds);
            if (res.needsPush) {
              storageService.setPendingSettingsSync({ readNotifs: true });
              void flushPendingCloudSync();
            }
          },
          onError: (err) => {
            console.warn('Firestore realtime listener interrupted, scheduling reconnect:', err);
            notifyCloudSyncError(err, 'Listener Real-Time');
            unsubscribeFirestore?.();
            unsubscribeFirestore = null;
            scheduleReconnect();
          },
          onOutgoingError: (err) => {
            console.warn('Firestore coal_outgoing listener warning:', err);
            notifyCloudSyncError(err, 'Pengeluaran Batubara (coal_outgoing)');
          },
          onAuxError: (ctx, err) => {
            console.warn(`Firestore listener warning (${ctx}):`, err);
          },
        });

        retryDelayMs = 5000;
      } catch (err) {
        console.warn('Simotuba Firebase init warning:', err);
        notifyCloudSyncError(err, 'Koneksi Cloud');
        scheduleReconnect();
      } finally {
        isConnecting = false;
      }
    };

    const refreshFromCloud = async () => {
      if (isDisposed || isRefreshing || !navigator.onLine) return;
      if (!unsubscribeFirestore) {
        void connectSimotubaFirestore();
        return;
      }
      isRefreshing = true;
      try {
        await flushPendingCloudSync();
        const cloud = await simotubaFirestoreService.fetchAllSnapshot();
        if (!isDisposed) {
          applyCloudSnapshot(cloud);
          await flushPendingCloudSync();
        }
      } catch (err) {
        console.warn('Periodic cloud refresh warning:', err);
      } finally {
        isRefreshing = false;
      }
    };

    void connectSimotubaFirestore();

    const handleOnline = () => {
      retryDelayMs = 5000;
      void refreshFromCloud();
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshFromCloud();
      }
    };

    const handleStorageSync = (e: StorageEvent) => {
      if (!e.key) return;
      if (e.key === 'coal_monitor_pos_v2') {
        setPurchaseOrders(storageService.getPurchaseOrders());
      } else if (e.key === 'coal_monitor_schedules_v2') {
        setSchedules(storageService.getSchedules());
      } else if (e.key === 'coal_monitor_transactions_v2') {
        setTransactions(storageService.getTransactions());
      } else if (e.key === 'coal_monitor_outgoing_v1') {
        setCoalOutgoing(storageService.getCoalOutgoing());
      } else if (e.key === 'coal_monitor_sheet_config_v2') {
        setSheetConfig(storageService.getSheetConfig());
      } else if (e.key === 'coal_monitor_audit_logs_v1') {
        setAuditLogs(storageService.getAuditLogs());
      }
    };

    const handleLocalStockSafetySave = (e: Event) => {
      const customEvt = e as CustomEvent<StockSafetyConfig>;
      const cfgToSave = customEvt.detail || loadStockSafetyConfig();
      storageService.setPendingSettingsSync({ stockSafety: true });
      void persistToSimotubaFirebase(
        () => simotubaFirestoreService.saveStockSafetyConfig(cfgToSave),
        'Pengaturan Ketahanan Stok',
        () => storageService.setPendingSettingsSync({ stockSafety: false }),
        { silentPermissionToast: true }
      );
    };

    const handleLocalReadNotifsSave = (e: Event) => {
      const customEvt = e as CustomEvent<string[]>;
      const idsToSave = customEvt.detail || storageService.getReadNotificationIds();
      storageService.setPendingSettingsSync({ readNotifs: true });
      void persistToSimotubaFirebase(
        () => simotubaFirestoreService.saveReadNotifications(idsToSave),
        'Status Notifikasi',
        () => storageService.setPendingSettingsSync({ readNotifs: false }),
        { silentPermissionToast: true }
      );
    };

    const periodicSyncInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshFromCloud();
      }
    }, 45000);

    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorageSync);
    window.addEventListener(STOCK_SAFETY_CONFIG_LOCAL_SAVE_EVENT, handleLocalStockSafetySave);
    window.addEventListener(READ_NOTIFICATIONS_LOCAL_SAVE_EVENT, handleLocalReadNotifsSave);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      isDisposed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      window.clearInterval(periodicSyncInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener(STOCK_SAFETY_CONFIG_LOCAL_SAVE_EVENT, handleLocalStockSafetySave);
      window.removeEventListener(READ_NOTIFICATIONS_LOCAL_SAVE_EVENT, handleLocalReadNotifsSave);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      unsubscribeAuth();
      unsubscribeFirestore?.();
    };
  }, [flushPendingCloudSync, notifyCloudSyncError, persistToSimotubaFirebase]);

  const buildAuditEntry = (
    action: string,
    entityType: AuditEntityType,
    entityId: string,
    summary: string,
    details?: string
  ): AuditLogEntry => ({
    id: `LOG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
    timestamp: new Date().toISOString(),
    actorUid: firebaseUser?.uid || 'local-operator',
    actorEmail: firebaseUser?.email || 'local@simotuba.local',
    actorName: firebaseUser?.displayName || 'Operator SIMOTUBA',
    actorRole: 'ADMIN',
    action,
    entityType,
    entityId,
    summary,
    details,
  });

  const appendLocalAuditLog = (entry: AuditLogEntry): AuditLogEntry[] => {
    const nextLogs = [entry, ...auditLogs].slice(0, 500);
    storageService.markLocalUpserts('audit', [entry.id]);
    setAuditLogs(nextLogs);
    storageService.saveAuditLogs(nextLogs);
    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.saveAuditLogs([entry]),
      'Log Aktivitas',
      () => storageService.markCloudUpsertsAcked('audit', [entry.id]),
      { silentPermissionToast: true }
    );
    return nextLogs;
  };

  const syncSheetConfigToFirebase = useCallback(
    (nextCfg: GoogleSheetConfig) => {
      storageService.setPendingSettingsSync({ sheetConfig: true });
      void persistToSimotubaFirebase(
        () => simotubaFirestoreService.saveSheetConfig(nextCfg),
        'Konfigurasi Google Sheets',
        () => storageService.setPendingSettingsSync({ sheetConfig: false }),
        { silentPermissionToast: true }
      );
    },
    [persistToSimotubaFirebase]
  );

  const syncLoadedSheetDataToFirebase = async (
    db: Awaited<ReturnType<typeof sheetsApiService.loadDatabaseFromSheet>>,
    nextCfg: GoogleSheetConfig
  ) => {
    // Pertahankan jadwal lokal yang sudah dikunci agar tidak tertimpa tarikan Google Sheets
    const localLockedById = new Map(
      storageService
        .getSchedules()
        .filter((s) => s.isLocked)
        .map((s) => [s.id, s])
    );
    const mergedSheetSchedules = db.schedules.map((sch) => localLockedById.get(sch.id) || sch);

    // Simpan terlebih dahulu ke storageService agar normalisasi supplier/schedule/PO seragam
    storageService.savePurchaseOrders(db.purchaseOrders);
    storageService.saveSchedules(mergedSheetSchedules);
    storageService.saveTransactions(db.transactions);
    storageService.saveCoalOutgoing(db.coalOutgoing);
    if (db.auditLogs.length > 0) {
      storageService.saveAuditLogs(db.auditLogs);
    }
    storageService.saveSheetConfig(nextCfg);

    const nextPos = storageService.getPurchaseOrders();
    const nextSchs = storageService.getSchedules();
    const nextTxs = storageService.getTransactions();
    const nextOut = storageService.getCoalOutgoing();
    const nextLogs = db.auditLogs.length > 0 ? storageService.getAuditLogs() : auditLogs;

    setPurchaseOrders(nextPos);
    setSchedules(nextSchs);
    setTransactions(nextTxs);
    setCoalOutgoing(nextOut);
    if (db.auditLogs.length > 0) {
      setAuditLogs(nextLogs);
    }
    setSheetConfig(nextCfg);
    setHasPendingSheetChanges(false);

    // Catat ke outbox lokal terlebih dahulu sebelum push ke Firebase agar aman saat offline
    const prevState = storageService.getSyncState();
    const poIds = nextPos.map((p) => p.id);
    const schIds = nextSchs.map((s) => s.id);
    const txIds = nextTxs.map((t) => t.id);
    const outIds = nextOut.map((o) => o.id);
    const poIdSet = new Set(poIds);
    const schIdSet = new Set(schIds);
    const txIdSet = new Set(txIds);
    const outIdSet = new Set(outIds);

    storageService.markLocalDeletes(
      'po',
      prevState.knownCloudPoIds.filter((id) => !poIdSet.has(id))
    );
    storageService.markLocalDeletes(
      'schedule',
      prevState.knownCloudScheduleIds.filter((id) => !schIdSet.has(id))
    );
    storageService.markLocalDeletes(
      'transaction',
      prevState.knownCloudTransactionIds.filter((id) => !txIdSet.has(id))
    );
    storageService.markLocalDeletes(
      'outgoing',
      prevState.knownCloudOutgoingIds.filter((id) => !outIdSet.has(id))
    );
    storageService.markLocalUpserts('po', poIds);
    storageService.markLocalUpserts('schedule', schIds);
    storageService.markLocalUpserts('transaction', txIds);
    storageService.markLocalUpserts('outgoing', outIds);
    if (db.auditLogs.length > 0) {
      const logIds = nextLogs.map((l) => l.id);
      const logIdSet = new Set(logIds);
      storageService.markLocalDeletes(
        'audit',
        prevState.knownCloudAuditIds.filter((id) => !logIdSet.has(id))
      );
      storageService.markLocalUpserts('audit', logIds);
    }
    storageService.setPendingSettingsSync({ sheetConfig: true });

    await persistToSimotubaFirebase(
      async () => {
        await simotubaFirestoreService.replaceAllCollections(
          nextPos,
          nextSchs,
          nextTxs,
          nextOut
        );
        if (db.auditLogs.length > 0) {
          await simotubaFirestoreService.replaceAuditLogs(nextLogs).catch((err) => {
            console.warn('Firestore replace audit_logs warning:', err);
          });
        }
        await simotubaFirestoreService.saveSheetConfig(nextCfg).catch((err) => {
          console.warn('Firestore save sheet_config warning:', err);
        });
      },
      `Muat Google Sheets (${db.metadata.spreadsheetTitle})`,
      () => {
        const ackState = storageService.getSyncState();
        ackState.upsertPoIds = [];
        ackState.upsertScheduleIds = [];
        ackState.upsertTransactionIds = [];
        ackState.upsertOutgoingIds = [];
        ackState.deletePoIds = [];
        ackState.deleteScheduleIds = [];
        ackState.deleteTransactionIds = [];
        ackState.deleteOutgoingIds = [];
        ackState.knownCloudPoIds = poIds;
        ackState.knownCloudScheduleIds = schIds;
        ackState.knownCloudTransactionIds = txIds;
        ackState.knownCloudOutgoingIds = outIds;
        if (db.auditLogs.length > 0) {
          ackState.upsertAuditIds = [];
          ackState.deleteAuditIds = [];
          ackState.knownCloudAuditIds = nextLogs.map((l) => l.id);
        }
        ackState.pendingClearAll = false;
        ackState.pendingSheetConfigSync = false;
        storageService.saveSyncState(ackState);
      }
    );
  };

  const requireRole = (_requiredRole?: string): boolean => {
    return true;
  };

  // Helper to commit full snapshot to Google Sheets via API v4
  const commitDatabaseToSheet = async (
    nextPos: PurchaseOrder[],
    nextSchs: ArrivalSchedule[],
    nextTxs: CoalTransaction[],
    nextLogs: AuditLogEntry[],
    targetSpreadsheetId = sheetConfig.spreadsheetId || '',
    nextOutgoing: CoalOutgoingRecord[] = coalOutgoing
  ): Promise<boolean> => {
    const token = getGoogleAccessToken() || sheetsAccessToken;
    if (!token || !targetSpreadsheetId) {
      setHasPendingSheetChanges(true);
      showToast('Sesi Google Sheets belum aktif. Buka menu Database Google Sheets untuk menyimpan ke Google Sheets.');
      return false;
    }

    setIsSyncing(true);
    setIsCloudBusy(true);
    try {
      const meta = await sheetsApiService.writeFullDatabaseToSheet(token, targetSpreadsheetId, {
        purchaseOrders: nextPos,
        schedules: nextSchs,
        transactions: nextTxs,
        auditLogs: nextLogs,
        coalOutgoing: nextOutgoing,
      });

      const nowIso = new Date().toISOString();
      const updatedTxs = nextTxs.map((t) => ({
        ...t,
        syncedToGoogleSheet: true,
        lastSyncedAt: nowIso,
      }));
      setTransactions(updatedTxs);
      storageService.saveTransactions(updatedTxs);

      const nextCfg: GoogleSheetConfig = {
        ...sheetConfig,
        mode: 'SHEETS_API',
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.spreadsheetTitle,
        spreadsheetUrl: meta.spreadsheetUrl,
        databaseEnabled: true,
        lastSyncTime: nowIso,
        syncStatus: 'SUCCESS',
        lastErrorMessage: undefined,
      };
      setSheetConfig(nextCfg);
      storageService.saveSheetConfig(nextCfg);
      syncSheetConfigToFirebase(nextCfg);
      setHasPendingSheetChanges(false);
      showToast(`Data berhasil disimpan ke Google Sheet "${meta.spreadsheetTitle}"!`);
      return true;
    } catch (err) {
      if (err instanceof SheetsApiError && err.isAuthError) {
        clearGoogleAccessToken();
        setSheetsAccessToken(null);
        setHasPendingSheetChanges(true);
        showToast('Sesi akses Google Sheets kedaluwarsa. Buka menu Database Google Sheets untuk menghubungkan ulang.');
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        setHasPendingSheetChanges(true);
        showToast(`Gagal menyimpan ke Google Sheets: ${msg}`);
      }
      return false;
    } finally {
      setIsSyncing(false);
      setIsCloudBusy(false);
    }
  };

  // Mandatory explicit user confirmation dialog before mutating/overwriting/deleting Google Sheet data
  const promptSheetMutation = (params: {
    title: string;
    description: string;
    affectedTabs: string[];
    nextPos: PurchaseOrder[];
    nextSchs: ArrivalSchedule[];
    nextTxs: CoalTransaction[];
    nextLogs: AuditLogEntry[];
    nextOutgoing?: CoalOutgoingRecord[];
    isDestructive?: boolean;
    confirmLabel?: string;
    onAfterConfirmed?: () => void;
  }) => {
    const resolvedOutgoing = params.nextOutgoing ?? coalOutgoing;

    if (!isSheetsDbConfigured) {
      if (sheetConfig.autoSyncEnabled && sheetConfig.webhookUrl) {
        executeWebhookSync(
          params.nextTxs,
          params.nextPos,
          params.nextSchs,
          sheetConfig,
          resolvedOutgoing
        );
      }
      return;
    }

    const token = getGoogleAccessToken() || sheetsAccessToken;
    if (!token) {
      setHasPendingSheetChanges(true);
      showToast(
        'Data tersimpan lokal. Buka menu Database Google Sheets untuk menghubungkan ulang akses Google Sheets.'
      );
      return;
    }

    setSheetConfirmRequest({
      title: params.title,
      description: params.description,
      spreadsheetTitle: sheetConfig.spreadsheetTitle || sheetConfig.spreadsheetId || 'Google Sheet',
      affectedTabs: params.affectedTabs,
      affectedCounts: {
        pos: params.nextPos.length,
        schedules: params.nextSchs.length,
        transactions: params.nextTxs.length,
        outgoing: resolvedOutgoing.length,
      },
      isDestructive: params.isDestructive,
      confirmLabel: params.confirmLabel,
      onCancel: () => {
        setHasPendingSheetChanges(true);
        showToast('Perubahan disimpan lokal. Gunakan tombol "Simpan ke Google Sheet" kapan saja untuk memperbarui spreadsheet.');
      },
      onConfirm: async () => {
        const ok = await commitDatabaseToSheet(
          params.nextPos,
          params.nextSchs,
          params.nextTxs,
          params.nextLogs,
          sheetConfig.spreadsheetId || '',
          resolvedOutgoing
        );
        if (ok) {
          params.onAfterConfirmed?.();
        }
        setSheetConfirmRequest(null);
      },
    });
  };

  // Legacy Apps Script webhook helper (optional secondary mode)
  const executeWebhookSync = async (
    currentTxs = transactions,
    currentPos = purchaseOrders,
    currentSchs = schedules,
    currentCfg = sheetConfig,
    currentOutgoing = coalOutgoing
  ) => {
    if (!currentCfg.webhookUrl) {
      setActiveTab('googlesheet');
      showToast('Hubungkan Database Google Sheets atau isi URL Webhook terlebih dahulu.');
      return;
    }

    setIsSyncing(true);
    const result = await googleSheetService.syncToGoogleSheet(currentCfg.webhookUrl, {
      transactions: currentTxs,
      purchaseOrders: currentPos,
      schedules: currentSchs,
      coalOutgoing: currentOutgoing,
    });
    setIsSyncing(false);

    if (result.success) {
      const updatedTxs = currentTxs.map((t) => ({
        ...t,
        syncedToGoogleSheet: true,
        lastSyncedAt: new Date().toISOString(),
      }));
      setTransactions(updatedTxs);
      storageService.saveTransactions(updatedTxs);
      showToast('Data berhasil dikirim via Webhook Google Apps Script!');
    } else {
      showToast(`Gagal sinkron webhook: ${result.message}`);
    }
  };

  // Unified trigger sync button in header / hub
  const executeSync = async () => {
    if (isSheetsDbConfigured) {
      if (!sheetsAccessToken && !getGoogleAccessToken()) {
        setActiveTab('googlesheet');
        showToast('Hubungkan akun Google terlebih dahulu di menu Database Google Sheets.');
        return;
      }
      promptSheetMutation({
        title: 'Sinkronkan Semua Data ke Google Sheets?',
        description:
          'Operasi ini akan memperbarui seluruh isi 6 tab di Google Spreadsheet agar sama dengan data terbaru di aplikasi (PO, Jadwal, Timbangan & QC-PA, Pengeluaran Output, Rekap Boiler FBC 1 & 2, serta Audit Log).',
        affectedTabs: [
          SHEET_TABS.PO,
          SHEET_TABS.SCHEDULES,
          SHEET_TABS.TRANSACTIONS,
          SHEET_TABS.OUTGOING,
          SHEET_TABS.OUTGOING_RECAP,
          SHEET_TABS.AUDIT,
        ],
        nextPos: purchaseOrders,
        nextSchs: schedules,
        nextTxs: transactions,
        nextLogs: auditLogs,
        nextOutgoing: coalOutgoing,
        confirmLabel: 'Ya, Perbarui Google Sheet',
      });
      return;
    }

    if (sheetConfig.webhookUrl) {
      await executeWebhookSync();
      return;
    }

    setActiveTab('googlesheet');
    showToast('Buat atau hubungkan Database Google Sheets terlebih dahulu.');
  };

  // Ensure a valid Google Sheets OAuth token exists (triggers Sign-In popup directly if missing)
  const ensureSheetsAuthFromClick = async (): Promise<string | null> => {
    const existing = getGoogleAccessToken() || sheetsAccessToken;
    if (existing) return existing;

    setSheetsFeedback({
      type: 'info',
      message: 'Membuka jendela Sign in with Google untuk otorisasi akses Google Sheets...',
    });

    try {
      const { user, accessToken } = await signInWithGoogleSheets();
      setFirebaseUser(user);
      setSheetsAccessToken(accessToken);

      if (!accessToken) {
        const msg =
          'Login Google berhasil, namun izin akses Google Sheets tidak diberikan. Mohon izinkan akses Google Sheets saat popup login muncul.';
        setSheetsFeedback({ type: 'error', message: msg });
        showToast(msg);
        return null;
      }

      return accessToken;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const rawMsg = err instanceof Error ? err.message : String(err);
      let msg = `Login Google dibatalkan atau gagal (${rawMsg}).`;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        msg = 'Jendela login Google ditutup sebelum selesai. Klik tombol sekali lagi untuk melanjutkan.';
      } else if (code === 'auth/popup-blocked') {
        msg = 'Popup login Google diblokir oleh browser. Izinkan popup untuk situs ini lalu klik lagi.';
      }
      setSheetsFeedback({ type: 'error', message: msg });
      showToast(msg);
      return null;
    }
  };

  // Google Sign-In for Google Sheets API (in-memory token ONLY)
  const handleGoogleLogin = async () => {
    setIsCloudBusy(true);
    setSheetsFeedback(null);
    try {
      const { user, accessToken } = await signInWithGoogleSheets();
      setFirebaseUser(user);
      setSheetsAccessToken(accessToken);

      if (!accessToken) {
        const msg =
          'Login berhasil, namun token Google Sheets tidak diterima. Coba izinkan akses Google Sheets saat login.';
        setSheetsFeedback({ type: 'error', message: msg });
        showToast(msg);
        return;
      }

      if (sheetConfig.spreadsheetId && sheetConfig.databaseEnabled) {
        // Read-only refresh if local storage has no unsaved data
        const hasLocal =
          purchaseOrders.length > 0 ||
          schedules.length > 0 ||
          transactions.length > 0 ||
          coalOutgoing.length > 0;
        if (!hasLocal && !hasPendingSheetChanges) {
          try {
            const db = await sheetsApiService.loadDatabaseFromSheet(
              accessToken,
              sheetConfig.spreadsheetId
            );
            const nextCfg: GoogleSheetConfig = {
              ...sheetConfig,
              spreadsheetTitle: db.metadata.spreadsheetTitle,
              spreadsheetUrl: db.metadata.spreadsheetUrl,
              lastSyncTime: new Date().toISOString(),
              syncStatus: 'SUCCESS',
            };
            await syncLoadedSheetDataToFirebase(db, nextCfg);
            const loadedMsg = `Google Sheets terhubung! Data dimuat dari "${db.metadata.spreadsheetTitle}" dan disinkronkan ke Firebase.`;
            setSheetsFeedback({ type: 'success', message: loadedMsg });
            showToast(loadedMsg);
            return;
          } catch (readErr) {
            console.warn('Auto-load sheet after login failed:', readErr);
          }
        }
      }

      const okMsg = `Berhasil terhubung sebagai ${user.displayName || user.email} (Google Sheets aktif).`;
      setSheetsFeedback({ type: 'success', message: okMsg });
      showToast(okMsg);
    } catch (err) {
      console.error('Google login error:', err);
      const errMsg = 'Login Google dibatalkan atau gagal.';
      setSheetsFeedback({ type: 'error', message: errMsg });
      showToast(errMsg);
    } finally {
      setIsCloudBusy(false);
    }
  };

  // Create Brand-New Database Spreadsheet
  const handleCreateNewSpreadsheet = async (title: string) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      const msg = 'Masukkan nama file Spreadsheet baru terlebih dahulu.';
      setSheetsFeedback({ type: 'error', message: msg });
      showToast(msg);
      return;
    }

    setIsCloudBusy(true);
    setSheetsFeedback(null);
    try {
      const token = await ensureSheetsAuthFromClick();
      if (!token) return;

      setSheetsFeedback({
        type: 'info',
        message: `Sedang membuat Google Spreadsheet "${cleanTitle}" beserta 6 tab database...`,
      });

      const meta = await sheetsApiService.createDatabaseSpreadsheet(token, cleanTitle);
      const nowIso = new Date().toISOString();
      const nextCfg: GoogleSheetConfig = {
        ...sheetConfig,
        mode: 'SHEETS_API',
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.spreadsheetTitle,
        spreadsheetUrl: meta.spreadsheetUrl,
        sheetName: meta.spreadsheetTitle,
        databaseEnabled: true,
        lastSyncTime: nowIso,
        syncStatus: 'SUCCESS',
        lastErrorMessage: undefined,
      };
      setSheetConfig(nextCfg);
      storageService.saveSheetConfig(nextCfg);
      syncSheetConfigToFirebase(nextCfg);

      const entry = buildAuditEntry(
        'CREATE_GOOGLE_SHEET_DB',
        'SYSTEM',
        meta.spreadsheetId,
        `Buat database Google Sheet baru "${meta.spreadsheetTitle}"`
      );
      const nextLogs = appendLocalAuditLog(entry);

      if (
        purchaseOrders.length > 0 ||
        schedules.length > 0 ||
        transactions.length > 0 ||
        coalOutgoing.length > 0
      ) {
        await sheetsApiService.writeFullDatabaseToSheet(token, meta.spreadsheetId, {
          purchaseOrders,
          schedules,
          transactions,
          auditLogs: nextLogs,
          coalOutgoing,
        });
      }

      setHasPendingSheetChanges(false);
      const okMsg = `Database Google Sheet "${meta.spreadsheetTitle}" berhasil dibuat & terhubung!`;
      setSheetsFeedback({ type: 'success', message: okMsg });
      showToast(okMsg);
    } catch (err) {
      if (err instanceof SheetsApiError && err.isAuthError) {
        clearGoogleAccessToken();
        setSheetsAccessToken(null);
        const msg =
          'Otorisasi Google Sheets ditolak atau kedaluwarsa. Klik tombol lagi untuk login ulang dan izinkan akses Google Sheets.';
        setSheetsFeedback({ type: 'error', message: msg });
        showToast(msg);
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        const fullMsg = `Gagal membuat Spreadsheet: ${msg}`;
        setSheetsFeedback({ type: 'error', message: fullMsg });
        showToast(fullMsg);
      }
    } finally {
      setIsCloudBusy(false);
    }
  };

  // Connect Existing Spreadsheet & Inspect Metadata First
  const handleConnectExistingSpreadsheet = async (idOrUrl: string) => {
    const rawInput = idOrUrl.trim();
    if (!rawInput) {
      const msg = 'Tempelkan URL atau ID Google Spreadsheet terlebih dahulu.';
      setSheetsFeedback({ type: 'error', message: msg });
      showToast(msg);
      return;
    }

    setIsCloudBusy(true);
    setSheetsFeedback(null);
    try {
      const token = await ensureSheetsAuthFromClick();
      if (!token) return;

      setSheetsFeedback({
        type: 'info',
        message: 'Memeriksa metadata Spreadsheet, menyusun tab yang diperlukan, dan memuat data...',
      });

      const db = await sheetsApiService.loadDatabaseFromSheet(token, rawInput);
      const nowIso = new Date().toISOString();
      const nextCfg: GoogleSheetConfig = {
        ...sheetConfig,
        mode: 'SHEETS_API',
        spreadsheetId: db.metadata.spreadsheetId,
        spreadsheetTitle: db.metadata.spreadsheetTitle,
        spreadsheetUrl: db.metadata.spreadsheetUrl,
        sheetName: db.metadata.spreadsheetTitle,
        databaseEnabled: true,
        lastSyncTime: nowIso,
        syncStatus: 'SUCCESS',
        lastErrorMessage: undefined,
      };
      setSheetConfig(nextCfg);
      storageService.saveSheetConfig(nextCfg);

      const sheetHasRows =
        db.purchaseOrders.length > 0 ||
        db.schedules.length > 0 ||
        db.transactions.length > 0 ||
        db.coalOutgoing.length > 0;
      const appHasRows =
        purchaseOrders.length > 0 ||
        schedules.length > 0 ||
        transactions.length > 0 ||
        coalOutgoing.length > 0;

      if (sheetHasRows) {
        await syncLoadedSheetDataToFirebase(db, nextCfg);
        const okMsg = `Terhubung ke "${db.metadata.spreadsheetTitle}"! Dimuat ${db.purchaseOrders.length} PO, ${db.schedules.length} Jadwal, ${db.transactions.length} Transaksi, & ${db.coalOutgoing.length} Pengeluaran (tersinkron ke Firebase).`;
        setSheetsFeedback({ type: 'success', message: okMsg });
        showToast(okMsg);
      } else if (appHasRows) {
        syncSheetConfigToFirebase(nextCfg);
        const infoMsg = `Terhubung ke "${db.metadata.spreadsheetTitle}". Spreadsheet masih kosong — silakan konfirmasi untuk mengunggah data lokal ke Spreadsheet.`;
        setSheetsFeedback({ type: 'info', message: infoMsg });
        showToast(infoMsg);
        setSheetConfirmRequest({
          title: 'Isi Spreadsheet Kosong dengan Data Aplikasi Saat Ini?',
          description: `Spreadsheet "${db.metadata.spreadsheetTitle}" sudah terhubung dan memiliki 6 tab terstruktur, namun belum memiliki baris data. Simpan ${purchaseOrders.length} PO, ${schedules.length} Jadwal, ${transactions.length} Transaksi, dan ${coalOutgoing.length} Pengeluaran ke spreadsheet ini?`,
          spreadsheetTitle: db.metadata.spreadsheetTitle,
          affectedTabs: [
            SHEET_TABS.PO,
            SHEET_TABS.SCHEDULES,
            SHEET_TABS.TRANSACTIONS,
            SHEET_TABS.OUTGOING,
            SHEET_TABS.OUTGOING_RECAP,
            SHEET_TABS.AUDIT,
          ],
          affectedCounts: {
            pos: purchaseOrders.length,
            schedules: schedules.length,
            transactions: transactions.length,
            outgoing: coalOutgoing.length,
          },
          confirmLabel: 'Ya, Simpan Data ke Spreadsheet',
          onCancel: () => setHasPendingSheetChanges(true),
          onConfirm: async () => {
            await commitDatabaseToSheet(
              purchaseOrders,
              schedules,
              transactions,
              auditLogs,
              db.metadata.spreadsheetId,
              coalOutgoing
            );
            setSheetsFeedback({
              type: 'success',
              message: `Data aplikasi berhasil disimpan ke "${db.metadata.spreadsheetTitle}".`,
            });
            setSheetConfirmRequest(null);
          },
        });
      } else {
        syncSheetConfigToFirebase(nextCfg);
        setHasPendingSheetChanges(false);
        const okMsg = `Terhubung ke "${db.metadata.spreadsheetTitle}"! 6 tab database siap menerima data PO, QC-PA, dan Pengeluaran Boiler.`;
        setSheetsFeedback({ type: 'success', message: okMsg });
        showToast(okMsg);
      }
    } catch (err) {
      if (err instanceof SheetsApiError) {
        if (err.status === 401) {
          clearGoogleAccessToken();
          setSheetsAccessToken(null);
          const msg =
            'Sesi Google kedaluwarsa (401). Klik tombol Hubungkan lagi untuk login ulang.';
          setSheetsFeedback({ type: 'error', message: msg });
          showToast(msg);
        } else if (err.status === 403) {
          const msg = `Akses ditolak (403) untuk akun ${firebaseUser?.email || 'Google Anda'}. Pastikan akun Google yang dipakai login memiliki izin Editor di Spreadsheet tersebut, atau gunakan tab 2A untuk membuat Spreadsheet baru.`;
          setSheetsFeedback({ type: 'error', message: msg });
          showToast(msg);
        } else if (err.status === 404) {
          const msg =
            'Spreadsheet tidak ditemukan (404). Periksa kembali URL atau Spreadsheet ID yang ditempelkan.';
          setSheetsFeedback({ type: 'error', message: msg });
          showToast(msg);
        } else {
          const msg = `Gagal menghubungkan Spreadsheet (${err.status}): ${err.message}`;
          setSheetsFeedback({ type: 'error', message: msg });
          showToast(msg);
        }
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        const fullMsg = `Gagal menghubungkan Spreadsheet: ${msg}`;
        setSheetsFeedback({ type: 'error', message: fullMsg });
        showToast(fullMsg);
      }
    } finally {
      setIsCloudBusy(false);
    }
  };

  // Read-only Load from Connected Google Sheet
  const handleLoadFromSheet = async () => {
    if (!sheetConfig.spreadsheetId) {
      const msg = 'Belum ada Spreadsheet yang terhubung. Tempelkan URL Spreadsheet pada bagian 2B terlebih dahulu.';
      setSheetsFeedback({ type: 'error', message: msg });
      showToast(msg);
      return;
    }

    setIsCloudBusy(true);
    setSheetsFeedback(null);
    try {
      const token = await ensureSheetsAuthFromClick();
      if (!token) return;

      const db = await sheetsApiService.loadDatabaseFromSheet(token, sheetConfig.spreadsheetId);
      const nextCfg: GoogleSheetConfig = {
        ...sheetConfig,
        spreadsheetTitle: db.metadata.spreadsheetTitle,
        spreadsheetUrl: db.metadata.spreadsheetUrl,
        lastSyncTime: new Date().toISOString(),
        syncStatus: 'SUCCESS',
      };
      await syncLoadedSheetDataToFirebase(db, nextCfg);
      const okMsg = `Berhasil memuat ulang dari Google Sheet "${db.metadata.spreadsheetTitle}" (${db.purchaseOrders.length} PO, ${db.transactions.length} Transaksi, ${db.coalOutgoing.length} Pengeluaran) & menyinkronkan ke Firebase.`;
      setSheetsFeedback({ type: 'success', message: okMsg });
      showToast(okMsg);
    } catch (err) {
      if (err instanceof SheetsApiError && err.isAuthError) {
        clearGoogleAccessToken();
        setSheetsAccessToken(null);
        const msg = 'Sesi/izin Google Sheets kedaluwarsa atau ditolak. Klik "Sign in with Google" kembali.';
        setSheetsFeedback({ type: 'error', message: msg });
        showToast(msg);
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        const fullMsg = `Gagal memuat dari Google Sheets: ${msg}`;
        setSheetsFeedback({ type: 'error', message: fullMsg });
        showToast(fullMsg);
      }
    } finally {
      setIsCloudBusy(false);
    }
  };

  const handleDisconnectSheet = () => {
    const nextCfg: GoogleSheetConfig = {
      ...sheetConfig,
      spreadsheetId: '',
      spreadsheetTitle: '',
      spreadsheetUrl: '',
      databaseEnabled: false,
      syncStatus: 'IDLE',
    };
    setSheetConfig(nextCfg);
    storageService.saveSheetConfig(nextCfg);
    syncSheetConfigToFirebase(nextCfg);
    setHasPendingSheetChanges(false);
    showToast('Koneksi Spreadsheet diputus. Data browser lokal tetap aman.');
  };

  // PO Creation Handler (supports single or batch array up to 5 items)
  const handleSavePo = async (newPo: PurchaseOrder | PurchaseOrder[]) => {
    if (!requireRole('ADMIN')) return;

    const nowIso = new Date().toISOString();
    const toAdd = (Array.isArray(newPo) ? newPo : [newPo]).map((p) => ({
      ...p,
      createdAt: p.createdAt || nowIso,
      updatedAt: nowIso,
    }));
    const poNumbers = toAdd.map((p) => p.poNumber).join(', ');
    const auditEntry = buildAuditEntry(
      'CREATE_PO',
      'PO',
      toAdd[0]?.id || 'BATCH_PO',
      `Terbitkan ${toAdd.length} PO baru (${poNumbers})`
    );

    const nextPos = [...toAdd, ...purchaseOrders];
    const poIds = toAdd.map((p) => p.id);
    storageService.markLocalUpserts('po', poIds);
    setPurchaseOrders(nextPos);
    storageService.savePurchaseOrders(nextPos);
    const nextLogs = appendLocalAuditLog(auditEntry);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.savePurchaseOrders(toAdd),
      'PO baru',
      () => storageService.markCloudUpsertsAcked('po', poIds)
    );

    showToast(
      toAdd.length === 1
        ? `Purchase Order ${toAdd[0].poNumber} berhasil diterbitkan! Beralih ke menu Jadwal Pengiriman.`
        : `${toAdd.length} Purchase Order berhasil diterbitkan! Beralih ke menu Jadwal Pengiriman.`
    );
    setSelectedPoForSchedule(null);
    setActiveTab('schedules');

    promptSheetMutation({
      title: `Simpan ${toAdd.length} PO Baru ke Google Sheets?`,
      description: `Akan menambahkan ${toAdd.length} Purchase Order (${poNumbers}) ke tab DATA_PURCHASE_ORDER dan mencatat jejak audit di Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.PO, SHEET_TABS.AUDIT],
      nextPos,
      nextSchs: schedules,
      nextTxs: transactions,
      nextLogs,
    });
  };

  const handleCreateScheduleForPo = (po: PurchaseOrder) => {
    setSelectedPoForSchedule(po.id);
    setActiveTab('schedules');
  };

  // Update PO Handler (Edit PO)
  const handleUpdatePo = async (updatedPo: PurchaseOrder) => {
    if (!requireRole('ADMIN')) return;

    const lockedSkippedCount = schedules.filter(
      (s) => s.poId === updatedPo.id && s.isLocked
    ).length;
    const affectedSchedules = schedules
      .filter((s) => s.poId === updatedPo.id && !s.isLocked)
      .map((s) => ({
        ...s,
        poNumber: updatedPo.poNumber,
        supplierName: updatedPo.supplierName,
      }));

    const tol = updatedPo.tolerancePercentage || 5;
    const affectedTransactions: CoalTransaction[] = [];
    const updatedTransactions = transactions.map((t) => {
      if (t.poId !== updatedPo.id) return t;
      if (!t.nettoWeight || !t.suratJalanWeight) {
        const syncedHeader = {
          ...t,
          poNumber: updatedPo.poNumber,
          supplierName: updatedPo.supplierName,
        };
        affectedTransactions.push(syncedHeader);
        return syncedHeader;
      }
      const metrics = calculateToleranceMetrics({
        grossWeight: t.grossWeight,
        tareWeight: t.tareWeight,
        suratJalanWeight: t.suratJalanWeight,
        tolerancePercentage: tol,
      });
      const recalc = {
        ...t,
        poNumber: updatedPo.poNumber,
        supplierName: updatedPo.supplierName,
        weightDifference: metrics.weightDifference,
        shrinkagePercentage: metrics.shrinkagePercentage,
        toleranceStatus: metrics.toleranceStatus,
        claimPenaltyKg: metrics.claimPenaltyKg,
      };
      affectedTransactions.push(recalc);
      return recalc;
    });

    const nowIso = new Date().toISOString();
    const stampedPo: PurchaseOrder = { ...updatedPo, updatedAt: nowIso };
    const stampedSchedules = affectedSchedules.map((s) => ({ ...s, updatedAt: nowIso }));
    const stampedTransactions = affectedTransactions.map((t) => ({ ...t, updatedAt: nowIso }));

    const updatedPos = purchaseOrders.map((p) => (p.id === stampedPo.id ? stampedPo : p));
    const updatedSchedules = schedules.map(
      (s) => stampedSchedules.find((a) => a.id === s.id) || s
    );
    const syncedTransactions = transactions.map(
      (t) => stampedTransactions.find((a) => a.id === t.id) || t
    );

    const auditEntry = buildAuditEntry(
      'UPDATE_PO',
      'PO',
      stampedPo.id,
      `Perbarui PO ${stampedPo.poNumber} (${stampedPo.status})`,
      `Target: ${stampedPo.targetTonnage} Kg · Toleransi: ±${tol}%`
    );

    storageService.markLocalUpserts('po', [stampedPo.id]);
    if (stampedSchedules.length > 0) {
      storageService.markLocalUpserts('schedule', stampedSchedules.map((s) => s.id));
    }
    if (stampedTransactions.length > 0) {
      storageService.markLocalUpserts('transaction', stampedTransactions.map((t) => t.id));
    }

    setPurchaseOrders(updatedPos);
    storageService.savePurchaseOrders(updatedPos);
    setSchedules(updatedSchedules);
    storageService.saveSchedules(updatedSchedules);
    if (stampedTransactions.length > 0) {
      setTransactions(syncedTransactions);
      storageService.saveTransactions(syncedTransactions);
    }
    const nextLogs = appendLocalAuditLog(auditEntry);

    void persistToSimotubaFirebase(
      () =>
        simotubaFirestoreService.updatePurchaseOrderCascade(
          stampedPo,
          stampedSchedules,
          stampedTransactions
        ),
      `Edit PO ${stampedPo.poNumber}`,
      () => {
        storageService.markCloudUpsertsAcked('po', [stampedPo.id]);
        if (stampedSchedules.length > 0) {
          storageService.markCloudUpsertsAcked('schedule', stampedSchedules.map((s) => s.id));
        }
        if (stampedTransactions.length > 0) {
          storageService.markCloudUpsertsAcked('transaction', stampedTransactions.map((t) => t.id));
        }
      }
    );

    showToast(
      lockedSkippedCount > 0
        ? `PO ${updatedPo.poNumber} diperbarui! (${lockedSkippedCount} jadwal terkunci tetap dipertahankan & tidak diubah otomatis.)`
        : `Purchase Order ${updatedPo.poNumber} berhasil diperbarui & disimpan!`
    );

    promptSheetMutation({
      title: `Perbarui PO ${updatedPo.poNumber} di Google Sheets?`,
      description: `Perubahan PO ${updatedPo.poNumber} akan memperbarui tab DATA_PURCHASE_ORDER${affectedSchedules.length > 0 ? ', JADWAL_KEDATANGAN' : ''}${affectedTransactions.length > 0 ? ', dan DATA_TRANSAKSI_TIMBANGAN' : ''} pada Google Spreadsheet.`,
      affectedTabs: [
        SHEET_TABS.PO,
        ...(affectedSchedules.length > 0 ? [SHEET_TABS.SCHEDULES] : []),
        ...(affectedTransactions.length > 0 ? [SHEET_TABS.TRANSACTIONS] : []),
        SHEET_TABS.AUDIT,
      ],
      nextPos: updatedPos,
      nextSchs: updatedSchedules,
      nextTxs: updatedTransactions,
      nextLogs,
    });
  };

  // Delete PO Handler (Hapus PO)
  const handleDeletePo = async (poId: string) => {
    if (!requireRole('ADMIN')) return;

    const linkedTxCount = transactions.filter((t) => t.poId === poId).length;
    if (linkedTxCount > 0) {
      showToast('PO memiliki riwayat transaksi operasional dan tidak boleh dihapus. Ubah status menjadi CLOSED.');
      return;
    }

    const targetPo = purchaseOrders.find((p) => p.id === poId);
    const connectedScheduleIds = schedules.filter((s) => s.poId === poId).map((s) => s.id);
    const updatedPos = purchaseOrders.filter((p) => p.id !== poId);
    const updatedSchedules = schedules.filter((s) => s.poId !== poId);

    const auditEntry = buildAuditEntry(
      'DELETE_PO',
      'PO',
      poId,
      `Hapus PO ${targetPo?.poNumber || poId} beserta ${connectedScheduleIds.length} jadwal`
    );

    storageService.markLocalDeletes('po', [poId]);
    if (connectedScheduleIds.length > 0) {
      storageService.markLocalDeletes('schedule', connectedScheduleIds);
    }

    setPurchaseOrders(updatedPos);
    storageService.savePurchaseOrders(updatedPos);
    setSchedules(updatedSchedules);
    storageService.saveSchedules(updatedSchedules);
    const nextLogs = appendLocalAuditLog(auditEntry);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.deletePurchaseOrderAndSchedules(poId, connectedScheduleIds),
      `Hapus PO ${targetPo?.poNumber || poId}`,
      () => {
        storageService.markCloudDeletesAcked('po', [poId]);
        if (connectedScheduleIds.length > 0) {
          storageService.markCloudDeletesAcked('schedule', connectedScheduleIds);
        }
      }
    );

    showToast(`Purchase Order ${targetPo?.poNumber || ''} berhasil dihapus!`);

    promptSheetMutation({
      title: `Hapus PO ${targetPo?.poNumber || poId} dari Google Sheets?`,
      description: `Akan menghapus baris PO ${targetPo?.poNumber || poId} beserta ${connectedScheduleIds.length} jadwal terkait dari Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.PO, SHEET_TABS.SCHEDULES, SHEET_TABS.AUDIT],
      nextPos: updatedPos,
      nextSchs: updatedSchedules,
      nextTxs: transactions,
      nextLogs,
      isDestructive: true,
      confirmLabel: 'Ya, Hapus dari Google Sheet',
    });
  };

  // Schedule Creation Handler (supports single or batch array up to 20 items)
  const handleSaveSchedule = async (newSchedule: ArrivalSchedule | ArrivalSchedule[]) => {
    if (!requireRole('ADMIN')) return;

    const nowIso = new Date().toISOString();
    const toAdd = (Array.isArray(newSchedule) ? newSchedule : [newSchedule]).map((s) => {
      const shouldLock = s.isLocked ?? true;
      return {
        ...s,
        isLocked: shouldLock,
        lockedAt: shouldLock ? s.lockedAt || nowIso : undefined,
        createdAt: s.createdAt || nowIso,
        updatedAt: nowIso,
      };
    });
    const updated = [...toAdd, ...schedules];
    const schIds = toAdd.map((s) => s.id);
    const auditEntry = buildAuditEntry(
      'CREATE_SCHEDULE',
      'SCHEDULE',
      toAdd[0]?.id || 'BATCH_SCH',
      `Buat ${toAdd.length} jadwal kedatangan untuk PO ${toAdd[0]?.poNumber || ''}`
    );

    storageService.markLocalUpserts('schedule', schIds);
    setSchedules(updated);
    storageService.saveSchedules(updated);
    const nextLogs = appendLocalAuditLog(auditEntry);
    setSelectedScheduleForGateIn(null);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.saveSchedules(toAdd),
      'Jadwal Kedatangan',
      () => storageService.markCloudUpsertsAcked('schedule', schIds)
    );

    if (toAdd.length === 1) {
      showToast(`Jadwal pengiriman PO ${toAdd[0].poNumber} berhasil dibuat & tersimpan!`);
    } else {
      showToast(`${toAdd.length} data jadwal pengiriman PO ${toAdd[0].poNumber} berhasil dibuat & tersimpan!`);
    }

    promptSheetMutation({
      title: `Simpan ${toAdd.length} Jadwal Kedatangan ke Google Sheets?`,
      description: `Akan menambahkan ${toAdd.length} jadwal pengiriman untuk PO ${toAdd[0]?.poNumber || ''} ke tab JADWAL_KEDATANGAN.`,
      affectedTabs: [SHEET_TABS.SCHEDULES, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: updated,
      nextTxs: transactions,
      nextLogs,
    });
  };

  // Schedule Update / Revision Handler
  const handleUpdateSchedule = async (updatedSch: ArrivalSchedule) => {
    if (!requireRole('ADMIN')) return;

    const nowIso = new Date().toISOString();
    const prevSch = schedules.find((s) => s.id === updatedSch.id);
    const nextLocked = updatedSch.isLocked ?? prevSch?.isLocked ?? false;
    const stampedSch: ArrivalSchedule = {
      ...updatedSch,
      isLocked: nextLocked,
      lockedAt: nextLocked ? updatedSch.lockedAt || prevSch?.lockedAt || nowIso : undefined,
      updatedAt: nowIso,
    };
    const updatedSchedules = schedules.map((s) => (s.id === stampedSch.id ? stampedSch : s));
    const auditEntry = buildAuditEntry(
      'UPDATE_SCHEDULE',
      'SCHEDULE',
      stampedSch.id,
      `Revisi jadwal ${stampedSch.id} (PO ${stampedSch.poNumber} · ${stampedSch.supplierName}) · Status: ${stampedSch.status}${nextLocked ? ' · [Terkunci]' : ''}`
    );

    storageService.markLocalUpserts('schedule', [stampedSch.id]);
    setSchedules(updatedSchedules);
    storageService.saveSchedules(updatedSchedules);
    const nextLogs = appendLocalAuditLog(auditEntry);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.saveSchedules([stampedSch]),
      `Revisi Jadwal ${stampedSch.id}`,
      () => storageService.markCloudUpsertsAcked('schedule', [stampedSch.id])
    );

    showToast(`Jadwal ${stampedSch.id} (${stampedSch.supplierName} · PO ${stampedSch.poNumber}) berhasil direvisi!`);

    promptSheetMutation({
      title: `Perbarui Jadwal ${stampedSch.id} di Google Sheets?`,
      description: `Revisi jadwal ${stampedSch.supplierName} · PO ${stampedSch.poNumber} (Status: ${stampedSch.status}) akan diperbarui pada tab JADWAL_KEDATANGAN.`,
      affectedTabs: [SHEET_TABS.SCHEDULES, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: updatedSchedules,
      nextTxs: transactions,
      nextLogs,
    });
  };

  // Toggle Lock / Unlock single schedule
  const handleToggleScheduleLock = (schId: string) => {
    if (!requireRole('ADMIN')) return;
    const target = schedules.find((s) => s.id === schId);
    if (!target) return;

    const nowIso = new Date().toISOString();
    const nextLocked = !target.isLocked;
    const updatedSch: ArrivalSchedule = {
      ...target,
      isLocked: nextLocked,
      lockedAt: nextLocked ? nowIso : undefined,
      updatedAt: nowIso,
    };
    const updatedSchedules = schedules.map((s) => (s.id === schId ? updatedSch : s));
    const auditEntry = buildAuditEntry(
      'UPDATE_SCHEDULE',
      'SCHEDULE',
      schId,
      `${nextLocked ? 'Kunci' : 'Buka kunci'} jadwal ${schId} (${target.supplierName} · PO ${target.poNumber})`
    );

    storageService.markLocalUpserts('schedule', [schId]);
    setSchedules(updatedSchedules);
    storageService.saveSchedules(updatedSchedules);
    appendLocalAuditLog(auditEntry);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.saveSchedules([updatedSch]),
      `${nextLocked ? 'Kunci' : 'Buka Kunci'} Jadwal ${schId}`,
      () => storageService.markCloudUpsertsAcked('schedule', [schId])
    );

    showToast(
      nextLocked
        ? `Jadwal ${target.supplierName} (PO ${target.poNumber}) dikunci. Data terlindung dari perubahan otomatis.`
        : `Kunci jadwal ${target.supplierName} (PO ${target.poNumber}) dibuka.`
    );
  };

  // Lock all unlocked schedules in one click
  const handleLockAllSchedules = () => {
    if (!requireRole('ADMIN')) return;
    const nowIso = new Date().toISOString();
    const toLock: ArrivalSchedule[] = [];
    const updatedSchedules = schedules.map((s) => {
      if (s.isLocked) return s;
      const lockedItem: ArrivalSchedule = {
        ...s,
        isLocked: true,
        lockedAt: nowIso,
        updatedAt: nowIso,
      };
      toLock.push(lockedItem);
      return lockedItem;
    });

    if (toLock.length === 0) {
      showToast('Seluruh jadwal pengiriman sudah dalam kondisi terkunci.');
      return;
    }

    const lockedIds = toLock.map((s) => s.id);
    const auditEntry = buildAuditEntry(
      'UPDATE_SCHEDULE',
      'SCHEDULE',
      'BATCH_LOCK',
      `Kunci massal ${toLock.length} jadwal pengiriman batubara`
    );

    storageService.markLocalUpserts('schedule', lockedIds);
    setSchedules(updatedSchedules);
    storageService.saveSchedules(updatedSchedules);
    appendLocalAuditLog(auditEntry);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.saveSchedules(toLock),
      `Kunci ${toLock.length} Jadwal`,
      () => storageService.markCloudUpsertsAcked('schedule', lockedIds)
    );

    showToast(`${toLock.length} jadwal pengiriman berhasil dikunci agar data tetap stabil.`);
  };

  // Schedule Delete Handler
  const handleDeleteSchedule = async (schId: string) => {
    if (!requireRole('ADMIN')) return;

    const updatedSchedules = schedules.filter((s) => s.id !== schId);
    const auditEntry = buildAuditEntry(
      'DELETE_SCHEDULE',
      'SCHEDULE',
      schId,
      `Hapus jadwal pengiriman ${schId}`
    );

    storageService.markLocalDeletes('schedule', [schId]);
    setSchedules(updatedSchedules);
    storageService.saveSchedules(updatedSchedules);
    const nextLogs = appendLocalAuditLog(auditEntry);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.deleteSchedule(schId),
      `Hapus Jadwal ${schId}`,
      () => storageService.markCloudDeletesAcked('schedule', [schId])
    );

    showToast(`Jadwal ${schId} berhasil dihapus!`);

    promptSheetMutation({
      title: `Hapus Jadwal ${schId} dari Google Sheets?`,
      description: `Baris jadwal ${schId} akan dihapus dari tab JADWAL_KEDATANGAN di Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.SCHEDULES, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: updatedSchedules,
      nextTxs: transactions,
      nextLogs,
      isDestructive: true,
      confirmLabel: 'Ya, Hapus dari Google Sheet',
    });
  };

  // Transaction / Riwayat Bongkar Delete Handler
  const handleDeleteTransaction = async (txId: string) => {
    if (!requireRole('ADMIN')) return;

    const targetTx = transactions.find((t) => t.id === txId);
    if (!targetTx) return;

    const nowIso = new Date().toISOString();
    const updatedTxs = transactions.filter((t) => t.id !== txId);

    // Revert linked schedule status back to SCHEDULED if no other transaction references it
    const shouldRevertSchedule =
      Boolean(targetTx.scheduleId) &&
      !updatedTxs.some((t) => t.scheduleId === targetTx.scheduleId);
    const updatedSchs = shouldRevertSchedule
      ? schedules.map((s) =>
          s.id === targetTx.scheduleId && s.status !== 'CANCELLED'
            ? { ...s, status: 'SCHEDULED' as const, updatedAt: nowIso }
            : s
        )
      : schedules;
    const affectedSchedule: ArrivalSchedule | null =
      shouldRevertSchedule && targetTx.scheduleId
        ? updatedSchs.find((s) => s.id === targetTx.scheduleId && s.status === 'SCHEDULED') || null
        : null;

    // Roll back PO receivedTonnage fallback if no weighed transactions remain, then reconcile with remaining transactions
    const nettoKgToRollback =
      targetTx.status !== 'REJECTED'
        ? targetTx.nettoWeight || Math.round((targetTx.nettoTons || 0) * 1000)
        : 0;
    const baseRolledBackPos =
      nettoKgToRollback > 0 && targetTx.poId
        ? purchaseOrders.map((po) => {
            if (po.id === targetTx.poId) {
              const nextReceived = Math.max(
                0,
                Math.round((po.receivedTonnage || 0) - nettoKgToRollback)
              );
              return { ...po, receivedTonnage: nextReceived, updatedAt: nowIso };
            }
            return po;
          })
        : purchaseOrders;
    const poReconciled = reconcilePurchaseOrdersAutoClose(
      baseRolledBackPos,
      updatedSchs,
      updatedTxs,
      nowIso
    );
    const updatedPos = poReconciled.items;
    const targetPoWasUpdated =
      Boolean(targetTx.poId) &&
      (nettoKgToRollback > 0 || poReconciled.changedIds.includes(targetTx.poId));
    const affectedPo: PurchaseOrder | null =
      targetPoWasUpdated && targetTx.poId
        ? updatedPos.find((po) => po.id === targetTx.poId) || null
        : null;
    const poUpsertIds = Array.from(
      new Set([...(affectedPo ? [affectedPo.id] : []), ...poReconciled.changedIds])
    );

    const auditEntry = buildAuditEntry(
      'DELETE_TRANSACTION',
      'TRANSACTION',
      txId,
      `Hapus riwayat bongkar ${targetTx.vehiclePlate} (PO: ${targetTx.poNumber}, Tiket: ${formatDisplayTicketNumber(targetTx.ticketNumber)})`
    );

    storageService.markLocalDeletes('transaction', [txId]);
    if (poUpsertIds.length > 0) {
      storageService.markLocalUpserts('po', poUpsertIds);
    }
    if (affectedSchedule) {
      storageService.markLocalUpserts('schedule', [affectedSchedule.id]);
    }

    setTransactions(updatedTxs);
    storageService.saveTransactions(updatedTxs);
    if (poUpsertIds.length > 0) {
      setPurchaseOrders(updatedPos);
      storageService.savePurchaseOrders(updatedPos);
    }
    if (affectedSchedule) {
      setSchedules(updatedSchs);
      storageService.saveSchedules(updatedSchs);
    }
    if (printingTx?.id === txId) {
      setPrintingTx(null);
    }
    const nextLogs = appendLocalAuditLog(auditEntry);

    void persistToSimotubaFirebase(
      () =>
        simotubaFirestoreService.deleteTransactionBundle({
          txId,
          schedule: affectedSchedule,
          po: affectedPo,
        }),
      `Hapus Riwayat ${targetTx.vehiclePlate}`,
      () => {
        storageService.markCloudDeletesAcked('transaction', [txId]);
        if (affectedPo) storageService.markCloudUpsertsAcked('po', [affectedPo.id]);
        if (affectedSchedule) storageService.markCloudUpsertsAcked('schedule', [affectedSchedule.id]);
      }
    );

    showToast(`Data riwayat bongkar ${targetTx.vehiclePlate} berhasil dihapus!`);

    const affectedTabs: string[] = [SHEET_TABS.TRANSACTIONS, SHEET_TABS.AUDIT];
    if (affectedPo) affectedTabs.push(SHEET_TABS.PO);
    if (affectedSchedule) affectedTabs.push(SHEET_TABS.SCHEDULES);

    promptSheetMutation({
      title: `Hapus Riwayat Bongkar ${targetTx.vehiclePlate} dari Google Sheets?`,
      description: `Transaksi ${targetTx.vehiclePlate} (Tiket ${formatDisplayTicketNumber(targetTx.ticketNumber)}) akan dihapus dari Google Spreadsheet${affectedPo ? ' dan realisasi kuota PO akan disesuaikan' : ''}.`,
      affectedTabs,
      nextPos: updatedPos,
      nextSchs: updatedSchs,
      nextTxs: updatedTxs,
      nextLogs,
      isDestructive: true,
      confirmLabel: 'Ya, Hapus dari Google Sheet',
    });
  };

  // Check-In to Security from Schedule
  const handleScheduleCheckInDirect = (schedule: ArrivalSchedule) => {
    setSelectedScheduleForGateIn(schedule);
    setSecuritySubTab('GATE_IN');
    setActiveTab('security');
  };

  // Helper to sync linked schedule locally (status & actual scheduledDeliveryDate)
  const syncLinkedScheduleStatusLocal = (
    targetTx: CoalTransaction | undefined,
    nextStatus: ArrivalSchedule['status'],
    currentSchedules: ArrivalSchedule[] = schedules
  ): ArrivalSchedule[] => {
    if (!targetTx?.scheduleId) return currentSchedules;
    let changed = false;
    const nowIso = new Date().toISOString();
    const rawTxDate = (targetTx.scheduledDeliveryDate || targetTx.suratJalanDate || '').slice(0, 10);
    const validTxDate = /^\d{4}-\d{2}-\d{2}$/.test(rawTxDate) ? rawTxDate : '';

    const updatedSchedules = currentSchedules.map((s) => {
      if (s.id === targetTx.scheduleId && s.status !== 'CANCELLED') {
        const statusNeedsUpdate = s.status !== nextStatus;
        const currentEtaKey = (s.etaDateTime || '').slice(0, 10);
        const etaNeedsUpdate = Boolean(!s.isLocked && validTxDate && currentEtaKey !== validTxDate);
        if (statusNeedsUpdate || etaNeedsUpdate) {
          changed = true;
          return {
            ...s,
            status: nextStatus,
            ...(etaNeedsUpdate ? { etaDateTime: validTxDate } : {}),
            updatedAt: nowIso,
          };
        }
      }
      return s;
    });
    if (changed) {
      storageService.markLocalUpserts('schedule', [targetTx.scheduleId]);
      setSchedules(updatedSchedules);
      storageService.saveSchedules(updatedSchedules);
    }
    return updatedSchedules;
  };

  // Check-In Truck at Security -> Langsung Masuk Timbang Masuk
  const handleCheckInTruck = async (newTx: CoalTransaction) => {
    if (!requireRole('SECURITY')) return;

    let resolvedScheduleId = newTx.scheduleId;

    // Auto-match an unlinked pending schedule when date & PO match
    if (!resolvedScheduleId) {
      const linkedIds = new Set(transactions.map((t) => t.scheduleId).filter(Boolean));
      const txEtaDate = (newTx.scheduledDeliveryDate || '').slice(0, 10);
      const candidate = schedules.find(
        (s) =>
          s.poId === newTx.poId &&
          !linkedIds.has(s.id) &&
          (s.status === 'ON_WAY' || s.status === 'SCHEDULED' || s.status === 'OVERDUE') &&
          (!txEtaDate || (s.etaDateTime || '').slice(0, 10) === txEtaDate)
      );
      if (candidate) {
        resolvedScheduleId = candidate.id;
      }
    }

    const baseNewTx: CoalTransaction = resolvedScheduleId
      ? { ...newTx, scheduleId: resolvedScheduleId }
      : newTx;

    const resolvedRit = resolveTransactionRitInfo(baseNewTx, [baseNewTx, ...transactions], schedules);
    const nowIso = new Date().toISOString();
    const finalNewTx: CoalTransaction = {
      ...baseNewTx,
      ritCategory: baseNewTx.ritCategory || resolvedRit.ritCategory,
      ritRemarks: baseNewTx.ritRemarks || resolvedRit.ritRemarks,
      createdAt: baseNewTx.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const scheduleStatusFromTx: ArrivalSchedule['status'] =
      finalNewTx.status === 'GATE_IN'
        ? 'ARRIVED_GATE'
        : finalNewTx.status === 'QC_CHECK'
          ? 'BONGKAR'
          : finalNewTx.status;

    const matchedPoForAlert = purchaseOrders.find((p) => p.id === finalNewTx.poId);
    const gateInQuotaCheck = matchedPoForAlert
      ? evaluatePoQuotaStatus(matchedPoForAlert, schedules, transactions, {
          incomingWeightKg: Number(finalNewTx.suratJalanWeight || 0),
          incomingRitCount: 1,
          hasSelectedSchedule: Boolean(finalNewTx.scheduleId),
        })
      : null;

    const excessNoteForAudit =
      gateInQuotaCheck && gateInQuotaCheck.hasExcessAlert
        ? ` · PERINGATAN: ${gateInQuotaCheck.alertReasons.join('; ')}`
        : '';

    const auditEntry = buildAuditEntry(
      'CHECK_IN_GATE_IN',
      'TRANSACTION',
      finalNewTx.id,
      `Gate In ${finalNewTx.vehiclePlate} (${finalNewTx.driverName}) · Tiket ${formatDisplayTicketNumber(finalNewTx.ticketNumber)}`,
      `PO: ${finalNewTx.poNumber} · Berat SJ: ${finalNewTx.suratJalanWeight} kg${excessNoteForAudit}`
    );

    const updatedTxs = [finalNewTx, ...transactions];
    storageService.markLocalUpserts('transaction', [finalNewTx.id]);
    setTransactions(updatedTxs);
    storageService.saveTransactions(updatedTxs);
    const updatedSchs = syncLinkedScheduleStatusLocal(finalNewTx, scheduleStatusFromTx, schedules);
    const nextLogs = appendLocalAuditLog(auditEntry);

    const linkedSchAfterGateIn = finalNewTx.scheduleId
      ? updatedSchs.find((s) => s.id === finalNewTx.scheduleId) || null
      : null;
    void persistToSimotubaFirebase(
      () =>
        simotubaFirestoreService.saveTransactionBundle({
          transaction: finalNewTx,
          schedule: linkedSchAfterGateIn,
        }),
      `Gate In ${finalNewTx.vehiclePlate}`,
      () => {
        storageService.markCloudUpsertsAcked('transaction', [finalNewTx.id]);
        if (linkedSchAfterGateIn) {
          storageService.markCloudUpsertsAcked('schedule', [linkedSchAfterGateIn.id]);
        }
      }
    );

    setSelectedScheduleForGateIn(null);
    setSelectedTxId(finalNewTx.id);
    setActiveTab('weigh-in');
    if (gateInQuotaCheck && gateInQuotaCheck.hasExcessAlert) {
      showToast(
        `PERINGATAN POSKO: Gate In ${finalNewTx.vehiclePlate} (PO ${finalNewTx.poNumber}) dicatat dengan ${gateInQuotaCheck.alertReasons.join(' & ')}.`
      );
    } else {
      showToast(
        `Check-In Pos Security selesai! Nopol ${finalNewTx.vehiclePlate} (${finalNewTx.driverName}) langsung masuk ke data Timbang Masuk.`
      );
    }

    promptSheetMutation({
      title: `Simpan Gate In ${finalNewTx.vehiclePlate} ke Google Sheets?`,
      description: `Menyimpan tiket ${formatDisplayTicketNumber(finalNewTx.ticketNumber)} (${finalNewTx.vehiclePlate} · PO ${finalNewTx.poNumber}) ke tab DATA_TRANSAKSI_TIMBANGAN.`,
      affectedTabs: [SHEET_TABS.TRANSACTIONS, SHEET_TABS.SCHEDULES, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: updatedSchs,
      nextTxs: updatedTxs,
      nextLogs,
    });
  };

  // Advance Gate In -> Weigh In Gross
  const handleAdvanceToWeighIn = async (txId: string) => {
    if (!requireRole('SECURITY')) return;

    const targetTx = transactions.find((t) => t.id === txId);
    const auditEntry = buildAuditEntry(
      'ADVANCE_WEIGH_IN',
      'TRANSACTION',
      txId,
      `Teruskan ${targetTx?.vehiclePlate || txId} ke Jembatan Timbang Masuk`
    );

    const nowIso = new Date().toISOString();
    const updated = transactions.map((t) =>
      t.id === txId ? { ...t, status: 'TIMBANG_MASUK' as const, updatedAt: nowIso } : t
    );
    storageService.markLocalUpserts('transaction', [txId]);
    setTransactions(updated);
    storageService.saveTransactions(updated);
    const updatedSchs = syncLinkedScheduleStatusLocal(targetTx, 'TIMBANG_MASUK');
    const nextLogs = appendLocalAuditLog(auditEntry);

    const updatedTx = updated.find((t) => t.id === txId);
    const linkedSch = targetTx?.scheduleId
      ? updatedSchs.find((s) => s.id === targetTx.scheduleId) || null
      : null;
    if (updatedTx) {
      void persistToSimotubaFirebase(
        () =>
          simotubaFirestoreService.saveTransactionBundle({
            transaction: updatedTx,
            schedule: linkedSch,
          }),
        `Lanjut Timbang Masuk ${updatedTx.vehiclePlate}`,
        () => {
          storageService.markCloudUpsertsAcked('transaction', [updatedTx.id]);
          if (linkedSch) {
            storageService.markCloudUpsertsAcked('schedule', [linkedSch.id]);
          }
        }
      );
    }

    setSelectedTxId(txId);
    setActiveTab('weigh-in');

    promptSheetMutation({
      title: `Perbarui Status Timbang Masuk ke Google Sheets?`,
      description: `Status armada ${targetTx?.vehiclePlate || txId} akan diperbarui menjadi TIMBANG_MASUK di Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.TRANSACTIONS, SHEET_TABS.SCHEDULES, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: updatedSchs,
      nextTxs: updated,
      nextLogs,
    });
  };

  // Complete Weigh In Gross -> Langsung masuk ke Bongkar Muatan (QC-PA independen diluar alur)
  const handleCompleteWeighIn = async (
    txId: string,
    grossWeight: number,
    operatorName: string,
    scaleId: string,
    customWeighInTime?: string,
    weighInNotes?: string
  ) => {
    if (!requireRole('TIMBANG_MASUK')) return;

    const targetTx = transactions.find((t) => t.id === txId);
    if (!targetTx) return;
    const parsedCustomTime = customWeighInTime ? new Date(customWeighInTime) : null;
    const weighInTime =
      parsedCustomTime && !Number.isNaN(parsedCustomTime.getTime())
        ? parsedCustomTime.toISOString()
        : new Date().toISOString();
    const initialDiscrepancy =
      targetTx.suratJalanWeight > 0 ? grossWeight - targetTx.suratJalanWeight : 0;

    const nowIso = new Date().toISOString();
    const trimmedNotes = weighInNotes?.trim();
    const updated = transactions.map((t) =>
      t.id === txId
        ? {
            ...t,
            grossWeight,
            weighInTime,
            weighInOperator: operatorName,
            weighInScaleId: scaleId,
            initialDiscrepancy,
            ...(trimmedNotes ? { weighInNotes: trimmedNotes } : {}),
            status: 'BONGKAR' as const,
            updatedAt: nowIso,
          }
        : t
    );

    const auditEntry = buildAuditEntry(
      'WEIGH_IN_GROSS',
      'TRANSACTION',
      txId,
      `Timbang Masuk ${targetTx.vehiclePlate}: Gross ${grossWeight.toLocaleString('id-ID')} kg (Op: ${operatorName})`
    );

    storageService.markLocalUpserts('transaction', [txId]);
    setTransactions(updated);
    storageService.saveTransactions(updated);
    const updatedSchs = syncLinkedScheduleStatusLocal(targetTx, 'BONGKAR');
    const nextLogs = appendLocalAuditLog(auditEntry);

    const updatedTx = updated.find((t) => t.id === txId);
    const linkedSch = targetTx.scheduleId
      ? updatedSchs.find((s) => s.id === targetTx.scheduleId) || null
      : null;
    if (updatedTx) {
      void persistToSimotubaFirebase(
        () =>
          simotubaFirestoreService.saveTransactionBundle({
            transaction: updatedTx,
            schedule: linkedSch,
          }),
        `Timbang Masuk ${targetTx.vehiclePlate}`,
        () => {
          storageService.markCloudUpsertsAcked('transaction', [updatedTx.id]);
          if (linkedSch) {
            storageService.markCloudUpsertsAcked('schedule', [linkedSch.id]);
          }
        }
      );
    }

    setSelectedTxId(txId);
    setActiveTab('unloading');
    showToast(`Gross Weight ${grossWeight.toLocaleString('id-ID')} kg berhasil dicatat. Lanjut ke Bongkar Muatan.`);

    promptSheetMutation({
      title: `Simpan Data Timbang Masuk (${targetTx.vehiclePlate}) ke Google Sheets?`,
      description: `Berat Gross ${grossWeight.toLocaleString('id-ID')} kg untuk tiket ${formatDisplayTicketNumber(targetTx.ticketNumber)} akan disimpan ke tab DATA_TRANSAKSI_TIMBANGAN.`,
      affectedTabs: [SHEET_TABS.TRANSACTIONS, SHEET_TABS.SCHEDULES, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: updatedSchs,
      nextTxs: updated,
      nextLogs,
    });
  };

  // Complete / Update QC-PA Lab (Independen setelah Timbang Keluar, tidak mengubah alur status atau hitungan jam operasional)
  const handleCompleteQC = async (
    txId: string,
    sampleId: string,
    samplingMethod: 'KADAR_AIR' | 'AUGUR_SAMPLER' | 'MANUAL_CORING' | 'CROSS_BELT' | 'GRAB' | 'RAPID_MOISTURE' | string,
    visual: VisualQC,
    lab: LabQCResults,
    decision: 'APPROVED' | 'CONDITIONAL_PENALTY' | 'REJECTED',
    stockpile: string,
    inspector: string,
    notes: string
  ) => {
    if (!requireRole('QC_LAB')) return;

    const targetTx = transactions.find((t) => t.id === txId);
    if (!targetTx) return;
    const qcTime = new Date().toISOString();
    const nextStockpile = stockpile || targetTx.assignedStockpile || targetTx.unloadingStockpile;
    const nextStatus = targetTx.status === 'QC_CHECK' ? ('BONGKAR' as const) : targetTx.status;

    const nowIso = new Date().toISOString();
    const updated = transactions.map((t) => {
      if (t.id !== txId) return t;
      return {
        ...t,
        sampleId,
        samplingMethod,
        visualAssessment: visual,
        labResults: lab,
        qcStatus: decision,
        assignedStockpile: nextStockpile,
        qcInspector: inspector,
        qcDecisionNotes: notes,
        qcTime,
        status: nextStatus,
        updatedAt: nowIso,
      };
    });

    const auditEntry = buildAuditEntry(
      'QC_LAB_UPDATE',
      'TRANSACTION',
      txId,
      `Update Uji Lab QC-PA ${targetTx.vehiclePlate} (${decision}) · Kalori ${lab.calorieGAR} kcal`
    );

    storageService.markLocalUpserts('transaction', [txId]);
    setTransactions(updated);
    storageService.saveTransactions(updated);
    const nextLogs = appendLocalAuditLog(auditEntry);

    const updatedTx = updated.find((t) => t.id === txId);
    if (updatedTx) {
      void persistToSimotubaFirebase(
        () => simotubaFirestoreService.saveTransaction(updatedTx),
        `QC-PA ${targetTx.vehiclePlate}`,
        () => storageService.markCloudUpsertsAcked('transaction', [updatedTx.id])
      );
    }

    showToast(
      `Data QC-PA untuk Nopol ${targetTx.vehiclePlate || txId} (${decision}) berhasil diperbarui oleh PIC QC.`
    );

    promptSheetMutation({
      title: `Simpan Hasil Uji Lab QC-PA (${sampleId}) ke Google Sheets?`,
      description: `Hasil Proximate Analysis (Kalori GAR ${lab.calorieGAR} kcal/kg, TM ${lab.totalMoisture}%, Ash ${lab.ashContent}%, Sulfur ${lab.totalSulfur}%, HGI ${lab.hgi}, Status ${decision}) untuk ${targetTx.vehiclePlate} akan diperbarui di tab DATA_TRANSAKSI_TIMBANGAN.`,
      affectedTabs: [SHEET_TABS.TRANSACTIONS, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: schedules,
      nextTxs: updated,
      nextLogs,
    });
  };

  // Complete Stockpile Unloading
  const handleCompleteUnloading = async (
    txId: string,
    checkerName: string,
    cleanDumpVerified: boolean,
    notes: string,
    customUnloadingEndTime?: string
  ) => {
    if (!requireRole('BONGKAR')) return;

    const targetTx = transactions.find((t) => t.id === txId);
    if (!targetTx) return;
    const nowIso = new Date().toISOString();
    const parsedCustomTime = customUnloadingEndTime ? new Date(customUnloadingEndTime) : null;
    const unloadingEndTime =
      parsedCustomTime && !Number.isNaN(parsedCustomTime.getTime())
        ? parsedCustomTime.toISOString()
        : nowIso;

    const updated = transactions.map((t) =>
      t.id === txId
        ? {
            ...t,
            unloadingChecker: checkerName,
            cleanDumpVerified,
            unloadingNotes: notes,
            unloadingEndTime,
            status: 'TIMBANG_KELUAR' as const,
            updatedAt: nowIso,
          }
        : t
    );

    const auditEntry = buildAuditEntry(
      'UNLOADING_COMPLETE',
      'TRANSACTION',
      txId,
      `Selesai Bongkar ${targetTx.vehiclePlate} (Checker: ${checkerName})`
    );

    storageService.markLocalUpserts('transaction', [txId]);
    setTransactions(updated);
    storageService.saveTransactions(updated);
    const updatedSchs = syncLinkedScheduleStatusLocal(targetTx, 'TIMBANG_KELUAR');
    const nextLogs = appendLocalAuditLog(auditEntry);

    const updatedTx = updated.find((t) => t.id === txId);
    const linkedSch = targetTx.scheduleId
      ? updatedSchs.find((s) => s.id === targetTx.scheduleId) || null
      : null;
    if (updatedTx) {
      void persistToSimotubaFirebase(
        () =>
          simotubaFirestoreService.saveTransactionBundle({
            transaction: updatedTx,
            schedule: linkedSch,
          }),
        `Bongkar ${targetTx.vehiclePlate}`,
        () => {
          storageService.markCloudUpsertsAcked('transaction', [updatedTx.id]);
          if (linkedSch) {
            storageService.markCloudUpsertsAcked('schedule', [linkedSch.id]);
          }
        }
      );
    }

    setSelectedTxId(txId);
    setActiveTab('weigh-out');
    showToast('Pembongkaran selesai. Truk kosong menuju Jembatan Timbang Keluar.');

    promptSheetMutation({
      title: `Simpan Status Bongkar Muatan (${targetTx.vehiclePlate}) ke Google Sheets?`,
      description: `Status selesai bongkar & verifikasi bak bersih (Checker: ${checkerName}) akan diperbarui di Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.TRANSACTIONS, SHEET_TABS.SCHEDULES, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: updatedSchs,
      nextTxs: updated,
      nextLogs,
    });
  };

  // Complete Weigh Out Tare & Netto Finalize -> Masuk Tahap Akhir Pos Security (Gate Out)
  const handleCompleteWeighOut = async (
    txId: string,
    tareWeight: number,
    operatorName: string,
    scaleId: string,
    gateOutOfficer: string,
    customWeighOutTime?: string,
    weighOutNotes?: string
  ) => {
    if (!requireRole('TIMBANG_KELUAR')) return;

    const targetTx = transactions.find((t) => t.id === txId);
    if (!targetTx) return;
    if (tareWeight <= 0 || tareWeight >= targetTx.grossWeight) {
      showToast('Berat Tare tidak valid (harus > 0 dan lebih kecil dari Gross Weight).');
      return;
    }

    const po = purchaseOrders.find((p) => p.id === targetTx.poId);
    const tol = po?.tolerancePercentage || 5;
    const metrics = calculateToleranceMetrics({
      grossWeight: targetTx.grossWeight,
      tareWeight,
      suratJalanWeight: targetTx.suratJalanWeight,
      tolerancePercentage: tol,
    });
    const nowIso = new Date().toISOString();
    const parsedCustomTime = customWeighOutTime ? new Date(customWeighOutTime) : null;
    const weighOutTime =
      parsedCustomTime && !Number.isNaN(parsedCustomTime.getTime())
        ? parsedCustomTime.toISOString()
        : nowIso;
    const trimmedNotes = weighOutNotes?.trim();

    const updated = transactions.map((t) =>
      t.id === txId
        ? {
            ...t,
            tareWeight,
            weighOutTime,
            weighOutOperator: operatorName,
            weighOutScaleId: scaleId,
            nettoWeight: metrics.nettoWeight,
            nettoTons: metrics.nettoTons,
            weightDifference: metrics.weightDifference,
            shrinkagePercentage: metrics.shrinkagePercentage,
            toleranceStatus: metrics.toleranceStatus,
            claimPenaltyKg: metrics.claimPenaltyKg,
            ...(trimmedNotes ? { weighOutNotes: trimmedNotes } : {}),
            gateOutOfficer,
            status: 'GATE_OUT' as const,
            updatedAt: nowIso,
          }
        : t
    );

    const auditEntry = buildAuditEntry(
      'WEIGH_OUT_TARE',
      'TRANSACTION',
      txId,
      `Timbang Keluar ${targetTx.vehiclePlate}: Tare ${tareWeight.toLocaleString('id-ID')} kg · Netto ${metrics.nettoTons.toFixed(2)} Ton (${metrics.shrinkagePercentage.toFixed(2)}%)`
    );

    storageService.markLocalUpserts('transaction', [txId]);
    setTransactions(updated);
    storageService.saveTransactions(updated);
    const updatedSchs = syncLinkedScheduleStatusLocal(targetTx, 'GATE_OUT');
    const poReconciled = reconcilePurchaseOrdersAutoClose(
      purchaseOrders,
      updatedSchs,
      updated,
      nowIso
    );
    const nextPosAfterWeighOut =
      poReconciled.changedIds.length > 0 ? poReconciled.items : purchaseOrders;
    if (poReconciled.changedIds.length > 0) {
      storageService.markLocalUpserts('po', poReconciled.changedIds);
      setPurchaseOrders(nextPosAfterWeighOut);
      storageService.savePurchaseOrders(nextPosAfterWeighOut);
    }
    const nextLogs = appendLocalAuditLog(auditEntry);

    const updatedTx = updated.find((t) => t.id === txId);
    const linkedSch = targetTx.scheduleId
      ? updatedSchs.find((s) => s.id === targetTx.scheduleId) || null
      : null;
    const syncedPo =
      targetTx.poId && poReconciled.changedIds.includes(targetTx.poId)
        ? nextPosAfterWeighOut.find((p) => p.id === targetTx.poId) || null
        : null;
    if (updatedTx) {
      void persistToSimotubaFirebase(
        () =>
          simotubaFirestoreService.saveTransactionBundle({
            transaction: updatedTx,
            schedule: linkedSch,
            po: syncedPo,
          }),
        `Timbang Keluar ${targetTx.vehiclePlate}`,
        () => {
          storageService.markCloudUpsertsAcked('transaction', [updatedTx.id]);
          if (linkedSch) {
            storageService.markCloudUpsertsAcked('schedule', [linkedSch.id]);
          }
          if (syncedPo) {
            storageService.markCloudUpsertsAcked('po', [syncedPo.id]);
          }
        }
      );
    }

    setSelectedTxId(txId);
    setSecuritySubTab('GATE_OUT');
    setActiveTab('security');
    showToast(`Timbang Keluar selesai! Netto: ${metrics.nettoTons.toFixed(2)} Ton. Truk ${targetTx.vehiclePlate} diarahkan ke Pos Security (Gate Out) untuk pengeluaran akhir.`);

    promptSheetMutation({
      title: `Simpan Data Timbang Keluar & Netto (${targetTx.vehiclePlate}) ke Google Sheets?`,
      description: `Berat Tare ${tareWeight.toLocaleString('id-ID')} kg dan Netto ${metrics.nettoTons.toFixed(2)} Ton akan disimpan ke tab DATA_TRANSAKSI_TIMBANGAN.`,
      affectedTabs: [
        SHEET_TABS.TRANSACTIONS,
        SHEET_TABS.SCHEDULES,
        ...(poReconciled.changedIds.length > 0 ? [SHEET_TABS.PO] : []),
        SHEET_TABS.AUDIT,
      ],
      nextPos: nextPosAfterWeighOut,
      nextSchs: updatedSchs,
      nextTxs: updated,
      nextLogs,
    });
  };

  // Complete Gate Out at Pos Security (Final Stage of Full Pipeline)
  const handleCompleteGateOut = async (
    txId: string,
    officerName: string,
    customGateOutTime?: string,
    gateOutNotes?: string
  ) => {
    if (!requireRole('SECURITY')) return;

    const existingTx = transactions.find((t) => t.id === txId);
    if (!existingTx) return;

    const nowIso = new Date().toISOString();
    const parsedCustomTime = customGateOutTime ? new Date(customGateOutTime) : null;
    const gateOutTime =
      parsedCustomTime && !Number.isNaN(parsedCustomTime.getTime())
        ? parsedCustomTime.toISOString()
        : nowIso;
    const trimmedNotes = gateOutNotes?.trim();
    const finalTx: CoalTransaction = {
      ...existingTx,
      gateOutTime,
      gateOutOfficer: officerName,
      ...(trimmedNotes ? { gateOutNotes: trimmedNotes } : {}),
      status: 'COMPLETED' as const,
      updatedAt: nowIso,
    };

    const updated = transactions.map((t) => (t.id === txId ? finalTx : t));
    const nettoKgAdded = finalTx.nettoWeight || (finalTx.nettoTons || 0) * 1000;
    const targetPoId = finalTx.poId;
    const targetPo = purchaseOrders.find((po) => po.id === targetPoId);

    const updatedSchs = syncLinkedScheduleStatusLocal(finalTx, 'COMPLETED');
    const poAutoClose = reconcilePurchaseOrdersAutoClose(
      purchaseOrders,
      updatedSchs,
      updated,
      nowIso
    );
    const updatedPos = poAutoClose.items;

    const auditEntry = buildAuditEntry(
      'COMPLETE_GATE_OUT',
      'TRANSACTION',
      txId,
      `Gate Out Selesai ${finalTx.vehiclePlate} · Netto ${(nettoKgAdded / 1000).toFixed(2)} Ton (Petugas: ${officerName})`
    );

    const poUpsertIds = Array.from(
      new Set([...(targetPo ? [targetPoId] : []), ...poAutoClose.changedIds])
    );
    storageService.markLocalUpserts('transaction', [txId]);
    if (poUpsertIds.length > 0) {
      storageService.markLocalUpserts('po', poUpsertIds);
    }
    setTransactions(updated);
    setPurchaseOrders(updatedPos);
    storageService.saveTransactions(updated);
    storageService.savePurchaseOrders(updatedPos);
    const nextLogs = appendLocalAuditLog(auditEntry);

    const linkedSch = finalTx.scheduleId
      ? updatedSchs.find((s) => s.id === finalTx.scheduleId) || null
      : null;
    const updatedPo = updatedPos.find((po) => po.id === targetPoId) || null;
    void persistToSimotubaFirebase(
      () =>
        simotubaFirestoreService.saveTransactionBundle({
          transaction: finalTx,
          schedule: linkedSch,
          po: updatedPo,
        }),
      `Gate Out ${finalTx.vehiclePlate}`,
      () => {
        storageService.markCloudUpsertsAcked('transaction', [finalTx.id]);
        if (linkedSch) storageService.markCloudUpsertsAcked('schedule', [linkedSch.id]);
        if (updatedPo) storageService.markCloudUpsertsAcked('po', [updatedPo.id]);
      }
    );

    const dur = calculateDuration(finalTx.gateInTime, finalTx.gateOutTime);
    showToast(`Penyelesaian Armada Sukses! Nopol ${finalTx.vehiclePlate} resmi keluar dari Pos Security. Total Waktu Operasional: ${dur.text}.`);
    setPrintingTx(finalTx);

    promptSheetMutation({
      title: `Simpan Penyelesaian Gate Out (${finalTx.vehiclePlate}) ke Google Sheets?`,
      description: `Status armada ${finalTx.vehiclePlate} menjadi COMPLETED dan realisasi kuota PO ${finalTx.poNumber} akan diperbarui (+${nettoKgAdded.toLocaleString('id-ID')} kg) pada Google Spreadsheet.`,
      affectedTabs: [
        SHEET_TABS.TRANSACTIONS,
        SHEET_TABS.PO,
        SHEET_TABS.SCHEDULES,
        SHEET_TABS.AUDIT,
      ],
      nextPos: updatedPos,
      nextSchs: updatedSchs,
      nextTxs: updated,
      nextLogs,
    });
  };

  // Shortcut Input Rit Susulan (Backdate) — langsung COMPLETED, buat jadwal terkait, update PO, Firebase & Google Sheets
  const handleCreateBackdateTransaction = async (newTx: CoalTransaction) => {
    if (!requireRole('ADMIN')) return;

    const nowIso = new Date().toISOString();
    const resolvedRit = resolveTransactionRitInfo(newTx, [newTx, ...transactions], schedules);
    const provisionalTx: CoalTransaction = {
      ...newTx,
      status: 'COMPLETED',
      ritCategory: newTx.ritCategory || resolvedRit.ritCategory,
      ritRemarks: newTx.ritRemarks || resolvedRit.ritRemarks,
      createdAt: newTx.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const linkedSchedule = provisionalTx.scheduleId
      ? schedules.find((s) => s.id === provisionalTx.scheduleId) || null
      : createScheduleFromBackdateTransaction(provisionalTx);

    const finalTx: CoalTransaction = {
      ...provisionalTx,
      scheduleId: linkedSchedule ? linkedSchedule.id : provisionalTx.scheduleId,
    };

    const updatedTxs = [finalTx, ...transactions].sort((a, b) => {
      const tA = new Date(a.gateInTime || a.createdAt || 0).getTime();
      const tB = new Date(b.gateInTime || b.createdAt || 0).getTime();
      return tB - tA;
    });

    const updatedSchs = linkedSchedule
      ? [linkedSchedule, ...schedules.filter((s) => s.id !== linkedSchedule.id)].sort((a, b) => {
          const tA = new Date(a.createdAt || a.etaDateTime || 0).getTime();
          const tB = new Date(b.createdAt || b.etaDateTime || 0).getTime();
          return tB - tA;
        })
      : schedules;

    const nettoKgAdded = finalTx.nettoWeight || Math.round((finalTx.nettoTons || 0) * 1000);
    const targetPoId = finalTx.poId;
    const targetPo = purchaseOrders.find((po) => po.id === targetPoId);

    const poAutoClose = reconcilePurchaseOrdersAutoClose(
      purchaseOrders,
      updatedSchs,
      updatedTxs,
      nowIso
    );
    const updatedPos = poAutoClose.items;

    const txDateDisplay = (finalTx.gateInTime || '').slice(0, 10);
    const auditEntry = buildAuditEntry(
      'CREATE_BACKDATE_TRANSACTION',
      'TRANSACTION',
      finalTx.id,
      `Input Rit Susulan ${finalTx.vehiclePlate} (${finalTx.supplierName}) Tgl ${txDateDisplay} · Netto ${(nettoKgAdded / 1000).toFixed(2)} Ton`,
      `PO: ${finalTx.poNumber} · Tiket: ${formatDisplayTicketNumber(finalTx.ticketNumber)} · Berat Netto: ${nettoKgAdded.toLocaleString('id-ID')} kg`
    );

    const poUpsertIds = Array.from(
      new Set([...(targetPo ? [targetPoId] : []), ...poAutoClose.changedIds])
    );
    storageService.markLocalUpserts('transaction', [finalTx.id]);
    if (linkedSchedule) {
      storageService.markLocalUpserts('schedule', [linkedSchedule.id]);
    }
    if (poUpsertIds.length > 0) {
      storageService.markLocalUpserts('po', poUpsertIds);
    }
    setTransactions(updatedTxs);
    setSchedules(updatedSchs);
    setPurchaseOrders(updatedPos);
    storageService.saveTransactions(updatedTxs);
    storageService.saveSchedules(updatedSchs);
    storageService.savePurchaseOrders(updatedPos);
    const nextLogs = appendLocalAuditLog(auditEntry);

    const updatedPo = updatedPos.find((po) => po.id === targetPoId) || null;
    void persistToSimotubaFirebase(
      () =>
        simotubaFirestoreService.saveTransactionBundle({
          transaction: finalTx,
          schedule: linkedSchedule,
          po: updatedPo,
        }),
      `Rit Susulan ${finalTx.vehiclePlate}`,
      () => {
        storageService.markCloudUpsertsAcked('transaction', [finalTx.id]);
        if (linkedSchedule) {
          storageService.markCloudUpsertsAcked('schedule', [linkedSchedule.id]);
        }
        if (updatedPo) {
          storageService.markCloudUpsertsAcked('po', [updatedPo.id]);
        }
      }
    );

    showToast(
      `Rit susulan ${finalTx.vehiclePlate} (${finalTx.supplierName}) tgl ${txDateDisplay} berhasil disimpan (+${(nettoKgAdded / 1000).toFixed(2)} Ton).`
    );

    promptSheetMutation({
      title: `Simpan Rit Susulan (${finalTx.vehiclePlate}) ke Google Sheets?`,
      description: `Menyimpan rit susulan tanggal ${txDateDisplay} (${finalTx.supplierName} · PO ${finalTx.poNumber} · +${nettoKgAdded.toLocaleString('id-ID')} kg) ke Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.TRANSACTIONS, SHEET_TABS.SCHEDULES, SHEET_TABS.PO, SHEET_TABS.AUDIT],
      nextPos: updatedPos,
      nextSchs: updatedSchs,
      nextTxs: updatedTxs,
      nextLogs,
    });
  };

  // Update Transaction from Riwayat Operasional Batubara (Edit jam, berat, data armada, petugas)
  const handleUpdateTransaction = async (updatedTx: CoalTransaction) => {
    if (!requireRole('ADMIN')) return;

    const existingTx = transactions.find((t) => t.id === updatedTx.id);
    if (!existingTx) return;

    const nowIso = new Date().toISOString();
    const stampedTx: CoalTransaction = { ...updatedTx, updatedAt: nowIso };
    const updatedTransactions = transactions.map((t) =>
      t.id === stampedTx.id ? stampedTx : t
    );

    let updatedPos = purchaseOrders;
    let poDeltaUpdate: { poId: string; receivedTonnage: number } | null = null;
    if (existingTx.status !== 'REJECTED' || stampedTx.status !== 'REJECTED') {
      const oldNetto =
        existingTx.status !== 'REJECTED'
          ? existingTx.nettoWeight || (existingTx.nettoTons || 0) * 1000
          : 0;
      const newNetto =
        stampedTx.status !== 'REJECTED'
          ? stampedTx.nettoWeight || (stampedTx.nettoTons || 0) * 1000
          : 0;
      const deltaKg = newNetto - oldNetto;
      if (deltaKg !== 0) {
        const targetPo = purchaseOrders.find((po) => po.id === stampedTx.poId);
        const nextReceived = Math.max(0, Math.round((targetPo?.receivedTonnage || 0) + deltaKg));
        poDeltaUpdate = { poId: stampedTx.poId, receivedTonnage: nextReceived };
        updatedPos = purchaseOrders.map((po) =>
          po.id === stampedTx.poId
            ? { ...po, receivedTonnage: nextReceived, updatedAt: nowIso }
            : po
        );
      }
    }

    const auditEntry = buildAuditEntry(
      'ADMIN_EDIT_TRANSACTION',
      'TRANSACTION',
      stampedTx.id,
      `Revisi riwayat ${stampedTx.vehiclePlate} (${formatDisplayTicketNumber(stampedTx.ticketNumber)})`,
      `Netto: ${stampedTx.nettoTons.toFixed(2)} Ton`
    );

    const updatedSchs = syncLinkedScheduleStatusLocal(
      stampedTx,
      mapTransactionStatusToScheduleStatus(stampedTx.status),
      schedules
    );
    const poAutoClose = reconcilePurchaseOrdersAutoClose(
      updatedPos,
      updatedSchs,
      updatedTransactions,
      nowIso
    );
    const finalUpdatedPos = poAutoClose.items;
    const poUpsertIds = Array.from(
      new Set([...(poDeltaUpdate ? [poDeltaUpdate.poId] : []), ...poAutoClose.changedIds])
    );

    storageService.markLocalUpserts('transaction', [stampedTx.id]);
    if (poUpsertIds.length > 0) {
      storageService.markLocalUpserts('po', poUpsertIds);
      setPurchaseOrders(finalUpdatedPos);
      storageService.savePurchaseOrders(finalUpdatedPos);
    }
    setTransactions(updatedTransactions);
    storageService.saveTransactions(updatedTransactions);
    const linkedSchUpdated =
      stampedTx.scheduleId && updatedSchs !== schedules
        ? updatedSchs.find((s) => s.id === stampedTx.scheduleId) || null
        : null;
    const nextLogs = appendLocalAuditLog(auditEntry);

    const updatedPoIfChanged =
      poDeltaUpdate || poAutoClose.changedIds.includes(stampedTx.poId)
        ? finalUpdatedPos.find((po) => po.id === (poDeltaUpdate?.poId || stampedTx.poId)) || null
        : null;
    void persistToSimotubaFirebase(
      () =>
        simotubaFirestoreService.saveTransactionBundle({
          transaction: stampedTx,
          po: updatedPoIfChanged,
          schedule: linkedSchUpdated,
        }),
      `Revisi ${stampedTx.vehiclePlate}`,
      () => {
        storageService.markCloudUpsertsAcked('transaction', [stampedTx.id]);
        if (updatedPoIfChanged) {
          storageService.markCloudUpsertsAcked('po', [updatedPoIfChanged.id]);
        }
        if (linkedSchUpdated) {
          storageService.markCloudUpsertsAcked('schedule', [linkedSchUpdated.id]);
        }
      }
    );

    showToast(`Data operasional ${updatedTx.vehiclePlate} (${formatDisplayTicketNumber(updatedTx.ticketNumber)}) berhasil diperbarui.`);

    promptSheetMutation({
      title: `Perbarui Revisi Transaksi ${updatedTx.vehiclePlate} di Google Sheets?`,
      description: `Revisi tiket ${formatDisplayTicketNumber(updatedTx.ticketNumber)} (Netto: ${updatedTx.nettoTons.toFixed(2)} Ton) akan diperbarui di tab DATA_TRANSAKSI_TIMBANGAN${poDeltaUpdate ? ' dan DATA_PURCHASE_ORDER' : ''}.`,
      affectedTabs: [
        SHEET_TABS.TRANSACTIONS,
        ...(poUpsertIds.length > 0 ? [SHEET_TABS.PO] : []),
        ...(linkedSchUpdated ? [SHEET_TABS.SCHEDULES] : []),
        SHEET_TABS.AUDIT,
      ],
      nextPos: finalUpdatedPos,
      nextSchs: updatedSchs,
      nextTxs: updatedTransactions,
      nextLogs,
    });
  };

  // Save Google Sheet config
  const handleSaveSheetConfig = async (newCfg: GoogleSheetConfig) => {
    setSheetConfig(newCfg);
    storageService.saveSheetConfig(newCfg);
    syncSheetConfigToFirebase(newCfg);

    appendLocalAuditLog(
      buildAuditEntry(
        'UPDATE_GOOGLE_SHEET_CONFIG',
        'SYSTEM',
        'GOOGLE_SHEET',
        `Simpan konfigurasi Google Sheets (${newCfg.spreadsheetTitle || newCfg.sheetName})`
      )
    );
    showToast('Konfigurasi Google Sheets berhasil disimpan.');
  };

  // Queue Counts (QC-PA dihitung dari armada pasca Timbang Keluar yang belum diupdate PIC QC)
  const linkedScheduleIds = new Set(
    transactions.map((t) => t.scheduleId).filter((id): id is string => Boolean(id))
  );
  const outstandingSchedulesCount = schedules.filter(
    (s) =>
      !linkedScheduleIds.has(s.id) &&
      (s.status === 'ON_WAY' || s.status === 'SCHEDULED' || s.status === 'OVERDUE')
  ).length;
  const queueCounts = {
    schedules: outstandingSchedulesCount,
    security:
      transactions.filter((t) => t.status === 'GATE_IN' || t.status === 'GATE_OUT').length +
      outstandingSchedulesCount,
    weighIn: transactions.filter((t) => t.status === 'TIMBANG_MASUK').length,
    qc: transactions.filter((t) => (Boolean(t.weighOutTime) || t.status === 'GATE_OUT' || t.status === 'COMPLETED') && !t.qcTime).length,
    unloading: transactions.filter((t) => t.status === 'BONGKAR' || t.status === 'QC_CHECK').length,
    weighOut: transactions.filter((t) => t.status === 'TIMBANG_KELUAR').length,
  };

  // Handlers Operasional Pengeluaran Batubara Harian (terintegrasi sinkronisasi Google Sheets & Rekap Boiler FBC 1/2)
  const handleAddCoalOutgoing = (
    data: Omit<CoalOutgoingRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    const nowIso = new Date().toISOString();
    const newRecord: CoalOutgoingRecord = {
      ...data,
      id: `OUT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const next = [newRecord, ...coalOutgoing];
    storageService.markLocalUpserts('outgoing', [newRecord.id]);
    setCoalOutgoing(next);
    storageService.saveCoalOutgoing(next);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.saveCoalOutgoing([newRecord]),
      `Pengeluaran ${newRecord.destinationUnit}`,
      () => storageService.markCloudUpsertsAcked('outgoing', [newRecord.id])
    );

    const nextLogs = appendLocalAuditLog(
      buildAuditEntry(
        'ADD_COAL_OUTGOING',
        'SYSTEM',
        newRecord.id,
        `Input Pengeluaran Batubara: ${newRecord.quantityKg.toLocaleString('id-ID')} Kg (${newRecord.quantityTons.toFixed(2)} Ton) ke ${newRecord.destinationUnit} (${newRecord.shift})`
      )
    );
    showToast(
      `Pengeluaran ${newRecord.quantityKg.toLocaleString('id-ID')} Kg ke ${newRecord.destinationUnit} berhasil dicatat.`
    );

    promptSheetMutation({
      title: 'Simpan Pengeluaran & Rekap Boiler ke Google Sheets?',
      description: `Catat pengeluaran ${newRecord.quantityKg.toLocaleString('id-ID')} Kg (${newRecord.quantityTons.toFixed(2)} Ton) untuk ${newRecord.destinationUnit} (${newRecord.shift}) dan perbarui rekap Mingguan/Bulanan/Tahunan di Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.OUTGOING, SHEET_TABS.OUTGOING_RECAP, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: schedules,
      nextTxs: transactions,
      nextLogs,
      nextOutgoing: next,
      confirmLabel: 'Simpan ke Google Sheet',
    });
  };

  const handleAddCoalOutgoingBatch = (
    items: Omit<CoalOutgoingRecord, 'id' | 'createdAt' | 'updatedAt'>[]
  ) => {
    if (!items.length) return;
    if (items.length === 1) {
      handleAddCoalOutgoing(items[0]);
      return;
    }

    const baseTs = Date.now();
    const nowIso = new Date().toISOString();
    const newRecords: CoalOutgoingRecord[] = items.map((data, idx) => ({
      ...data,
      id: `OUT-${baseTs + idx}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    const newIds = newRecords.map((r) => r.id);
    const totalBatchKg = newRecords.reduce((acc, r) => acc + (Number(r.quantityKg) || 0), 0);
    const totalBatchTons = totalBatchKg / 1000;
    const sortedDates = [...newRecords.map((r) => r.date)].sort();
    const firstDate = sortedDates[0] || '';
    const lastDate = sortedDates[sortedDates.length - 1] || '';
    const unitLabel = newRecords[0]?.destinationUnit || 'Operasional';

    const next = [...newRecords.slice().reverse(), ...coalOutgoing];
    storageService.markLocalUpserts('outgoing', newIds);
    setCoalOutgoing(next);
    storageService.saveCoalOutgoing(next);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.saveCoalOutgoing(newRecords),
      `Pengeluaran Periode ${unitLabel} (${newRecords.length} hari)`,
      () => storageService.markCloudUpsertsAcked('outgoing', newIds)
    );

    const nextLogs = appendLocalAuditLog(
      buildAuditEntry(
        'ADD_COAL_OUTGOING_BATCH',
        'SYSTEM',
        newRecords[0].id,
        `Input Pengeluaran Periode (${firstDate} s/d ${lastDate}): ${newRecords.length} catatan harian, total ${totalBatchKg.toLocaleString('id-ID')} Kg (${totalBatchTons.toFixed(2)} Ton) ke ${unitLabel}`
      )
    );

    showToast(
      `Pengeluaran periode ${newRecords.length} hari (${totalBatchKg.toLocaleString('id-ID')} Kg) berhasil dicatat.`
    );

    promptSheetMutation({
      title: 'Simpan Pengeluaran Periode & Rekap Boiler ke Google Sheets?',
      description: `Simpan ${newRecords.length} catatan harian (${firstDate} s/d ${lastDate}) dengan total ${totalBatchKg.toLocaleString('id-ID')} Kg (${totalBatchTons.toFixed(2)} Ton) untuk ${unitLabel} dan perbarui rekap Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.OUTGOING, SHEET_TABS.OUTGOING_RECAP, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: schedules,
      nextTxs: transactions,
      nextLogs,
      nextOutgoing: next,
      confirmLabel: 'Simpan ke Google Sheet',
    });
  };

  const handleUpdateCoalOutgoing = (updated: CoalOutgoingRecord) => {
    const stampedUpdated: CoalOutgoingRecord = {
      ...updated,
      updatedAt: new Date().toISOString(),
    };
    const next = coalOutgoing.map((r) => (r.id === stampedUpdated.id ? stampedUpdated : r));
    storageService.markLocalUpserts('outgoing', [stampedUpdated.id]);
    setCoalOutgoing(next);
    storageService.saveCoalOutgoing(next);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.saveCoalOutgoing([stampedUpdated]),
      `Update Pengeluaran ${stampedUpdated.destinationUnit}`,
      () => storageService.markCloudUpsertsAcked('outgoing', [stampedUpdated.id])
    );

    const nextLogs = appendLocalAuditLog(
      buildAuditEntry(
        'UPDATE_COAL_OUTGOING',
        'SYSTEM',
        stampedUpdated.id,
        `Update Pengeluaran Batubara: ${stampedUpdated.quantityKg.toLocaleString('id-ID')} Kg ke ${stampedUpdated.destinationUnit} (${stampedUpdated.shift})`
      )
    );
    showToast(`Data pengeluaran batubara (${stampedUpdated.destinationUnit}) berhasil diperbarui.`);

    promptSheetMutation({
      title: 'Perbarui Data Pengeluaran & Rekap Boiler di Google Sheets?',
      description: `Perbarui catatan pengeluaran ${stampedUpdated.quantityKg.toLocaleString('id-ID')} Kg untuk ${stampedUpdated.destinationUnit} (${stampedUpdated.shift}) serta hitung ulang rekap Mingguan/Bulanan/Tahunan di Google Spreadsheet.`,
      affectedTabs: [SHEET_TABS.OUTGOING, SHEET_TABS.OUTGOING_RECAP, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: schedules,
      nextTxs: transactions,
      nextLogs,
      nextOutgoing: next,
      confirmLabel: 'Perbarui Google Sheet',
    });
  };

  const handleDeleteCoalOutgoing = (id: string) => {
    const target = coalOutgoing.find((r) => r.id === id);
    const next = coalOutgoing.filter((r) => r.id !== id);
    storageService.markLocalDeletes('outgoing', [id]);
    setCoalOutgoing(next);
    storageService.saveCoalOutgoing(next);

    void persistToSimotubaFirebase(
      () => simotubaFirestoreService.deleteCoalOutgoing(id),
      `Hapus Pengeluaran ${target?.destinationUnit || id}`,
      () => storageService.markCloudDeletesAcked('outgoing', [id])
    );

    const nextLogs = target
      ? appendLocalAuditLog(
          buildAuditEntry(
            'DELETE_COAL_OUTGOING',
            'SYSTEM',
            id,
            `Hapus Pengeluaran Batubara: ${target.quantityKg.toLocaleString('id-ID')} Kg (${target.destinationUnit} · ${target.date})`
          )
        )
      : auditLogs;
    showToast('Data pengeluaran batubara berhasil dihapus.');

    promptSheetMutation({
      title: 'Hapus Data Pengeluaran dari Google Sheets Juga?',
      description: target
        ? `Hapus catatan pengeluaran ${target.quantityKg.toLocaleString('id-ID')} Kg (${target.destinationUnit} · ${target.date}) dan perbarui rekap Boiler FBC 1/2 di Google Spreadsheet.`
        : 'Perbarui tab pengeluaran dan rekap Boiler FBC 1/2 di Google Spreadsheet setelah penghapusan.',
      affectedTabs: [SHEET_TABS.OUTGOING, SHEET_TABS.OUTGOING_RECAP, SHEET_TABS.AUDIT],
      nextPos: purchaseOrders,
      nextSchs: schedules,
      nextTxs: transactions,
      nextLogs,
      nextOutgoing: next,
      isDestructive: true,
      confirmLabel: 'Ya, Perbarui Google Sheet',
    });
  };

  const handleSelectMainTab = (tab: ActiveTab) => {
    setSelectedTxId(undefined);
    setPendingTransactionEditId(undefined);
    setSelectedScheduleStatusFilter(null);
    setSelectedPoForSchedule(null);
    setSelectedScheduleForGateIn(null);
    setActiveTab(tab);
  };

  const handleNavigateWithFilter = (tab: ActiveTab, filterId?: string) => {
    if (tab === 'schedules') {
      setSelectedTxId(undefined);
      setPendingTransactionEditId(undefined);
      setSelectedScheduleStatusFilter(filterId || null);
    } else if (tab === 'transactions') {
      setSelectedTxId(undefined);
      setPendingTransactionEditId(filterId || undefined);
    } else {
      setPendingTransactionEditId(undefined);
      setSelectedTxId(filterId || undefined);
    }
    setActiveTab(tab);
  };

  return (
    <div id="app-shell-root" className="flex h-screen overflow-hidden font-sans selection:bg-amber-500 selection:text-slate-950 bg-slate-100 text-slate-900 light-mode">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-5 z-50 bg-amber-500 text-slate-950 px-4 py-2.5 rounded-lg shadow-xl font-bold text-xs flex items-center gap-2 border border-amber-400">
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Modern Sidebar with per-section Accordion Toggles & Collapse support */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={handleSelectMainTab}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        queueCounts={queueCounts}
      />

      {/* Main Layout Area: TopHeader + Scrollable Main Content + Footer */}
      <div ref={mainScrollRef} className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto">
        <TopHeader
          activeTab={activeTab}
          onToggleSidebarMobile={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
          onToggleSidebarCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          isSidebarCollapsed={isSidebarCollapsed}
          sheetConfig={sheetConfig}
          onTriggerSync={() => executeSync()}
          isSyncing={isSyncing}
          pendingSheetSync={hasPendingSheetChanges}
          onOpenSheetsHub={() => handleSelectMainTab('googlesheet')}
          purchaseOrders={purchaseOrders}
          schedules={schedules}
          transactions={transactions}
          coalOutgoing={coalOutgoing}
          onNavigate={handleNavigateWithFilter}
        />

        {/* Main Viewport Container */}
        <main className="flex-1 w-full px-3 sm:px-5 lg:px-6 py-4 sm:py-6 pb-24 lg:pb-8">
          {/* Prompt reconnect when spreadsheet is linked but in-memory token needs refresh */}
          {isSheetsDbConfigured && !hasSheetsToken && activeTab !== 'googlesheet' && (
            <div className="mb-4 p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  <strong>Database Google Sheets ({sheetConfig.spreadsheetTitle || sheetConfig.spreadsheetId}):</strong> Hubungkan kembali akun Google Anda untuk membaca &amp; menyimpan perubahan ke Google Spreadsheet.
                </span>
              </div>
              <button
                type="button"
                disabled={isCloudBusy}
                onClick={handleGoogleLogin}
                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                Hubungkan Google Sheets
              </button>
            </div>
          )}

          {/* Prompt user when local changes are pending sync to Google Sheet */}
          {isSheetsDbReady && hasPendingSheetChanges && activeTab !== 'googlesheet' && (
            <div className="mb-4 p-3.5 bg-sky-50 border border-sky-300 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-sky-950">
              <span>
                <strong>Perubahan Belum Disimpan ke Google Sheet:</strong> Ada data PO / Jadwal / Timbangan / QC-PA baru yang siap dikirim ke <strong>{sheetConfig.spreadsheetTitle}</strong>.
              </span>
              <button
                type="button"
                disabled={isSyncing || isCloudBusy}
                onClick={() => executeSync()}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                Simpan Perubahan ke Google Sheet
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardOverview
              purchaseOrders={purchaseOrders}
              schedules={schedules}
              transactions={transactions}
              coalOutgoing={coalOutgoing}
              onNavigate={handleNavigateWithFilter}
              onOpenTicket={(tx) => setPrintingTx(tx)}
              onCheckInSchedule={handleScheduleCheckInDirect}
              onDeleteTransaction={handleDeleteTransaction}
              onCreateBackdateTransaction={handleCreateBackdateTransaction}
              defaultOperatorName={
                firebaseUser?.displayName ||
                firebaseUser?.email?.split('@')[0] ||
                'Admin Operasional'
              }
            />
          )}

          {activeTab === 'po' && (
            <PoManagement
              purchaseOrders={purchaseOrders}
              schedules={schedules}
              transactions={transactions}
              isAdmin={isAdminUser}
              onSavePo={handleSavePo}
              onCreateScheduleForPo={handleCreateScheduleForPo}
              onUpdatePo={handleUpdatePo}
              onDeletePo={handleDeletePo}
            />
          )}

          {activeTab === 'schedules' && (
            <ScheduleArrivals
              schedules={schedules}
              purchaseOrders={purchaseOrders}
              transactions={transactions}
              isAdmin={isAdminUser}
              onSaveSchedule={handleSaveSchedule}
              onCheckInToSecurity={handleScheduleCheckInDirect}
              onUpdateSchedule={handleUpdateSchedule}
              onDeleteSchedule={handleDeleteSchedule}
              onToggleScheduleLock={handleToggleScheduleLock}
              onLockAllSchedules={handleLockAllSchedules}
              initialPoId={selectedPoForSchedule}
              onClearInitialPoId={() => setSelectedPoForSchedule(null)}
              initialStatusFilter={selectedScheduleStatusFilter}
              onClearInitialStatusFilter={() => setSelectedScheduleStatusFilter(null)}
            />
          )}

          {activeTab === 'security' && (
            <PosSecurity
              transactions={transactions}
              purchaseOrders={purchaseOrders}
              schedules={schedules}
              onCheckInTruck={handleCheckInTruck}
              onAdvanceToWeighIn={handleAdvanceToWeighIn}
              preselectedSchedule={selectedScheduleForGateIn}
              onCompleteGateOut={handleCompleteGateOut}
              onOpenTicket={(tx) => setPrintingTx(tx)}
              onUpdateSchedule={handleUpdateSchedule}
              onDeleteSchedule={handleDeleteSchedule}
              initialSubTab={securitySubTab}
            />
          )}

          {activeTab === 'weigh-in' && (
            <WeighbridgeInbound
              transactions={transactions}
              onCompleteWeighIn={handleCompleteWeighIn}
              selectedTxId={selectedTxId}
            />
          )}

          {activeTab === 'qc' && (
            <QCLabCheck
              transactions={transactions}
              purchaseOrders={purchaseOrders}
              onCompleteQC={handleCompleteQC}
              selectedTxId={selectedTxId}
            />
          )}

          {activeTab === 'unloading' && (
            <UnloadingStockpile
              transactions={transactions}
              onCompleteUnloading={handleCompleteUnloading}
              selectedTxId={selectedTxId}
            />
          )}

          {activeTab === 'weigh-out' && (
            <WeighbridgeOutbound
              transactions={transactions}
              purchaseOrders={purchaseOrders}
              onCompleteWeighOut={handleCompleteWeighOut}
              onOpenPrintTicket={(tx) => setPrintingTx(tx)}
              selectedTxId={selectedTxId}
            />
          )}

          {activeTab === 'transactions' && (
            <TransactionsTable
              transactions={transactions}
              purchaseOrders={purchaseOrders}
              schedules={schedules}
              onOpenTicket={(tx) => setPrintingTx(tx)}
              onNavigateToStage={handleNavigateWithFilter}
              onUpdateTransaction={handleUpdateTransaction}
              canEditTransactions={isAdminUser}
              initialEditTxId={pendingTransactionEditId}
              onClearInitialEditTxId={() => setPendingTransactionEditId(undefined)}
            />
          )}

          {activeTab === 'driver-contacts' && (
            <DriverContactsReport
              transactions={transactions}
              onUpdateTransaction={handleUpdateTransaction}
              canEditTransactions={isAdminUser}
            />
          )}

          {activeTab === 'googlesheet' && (
            <GoogleSheetSyncModal
              config={sheetConfig}
              onSaveConfig={handleSaveSheetConfig}
              transactions={transactions}
              purchaseOrders={purchaseOrders}
              schedules={schedules}
              coalOutgoing={coalOutgoing}
              onTriggerSync={() => executeWebhookSync()}
              isSyncing={isSyncing}
              hasSheetsToken={hasSheetsToken}
              googleUserEmail={firebaseUser?.email}
              isBusySheets={isCloudBusy || isSyncing}
              pendingLocalChanges={hasPendingSheetChanges}
              onSignInForSheets={handleGoogleLogin}
              onCreateNewSpreadsheet={handleCreateNewSpreadsheet}
              onConnectExistingSpreadsheet={handleConnectExistingSpreadsheet}
              onLoadFromSheet={handleLoadFromSheet}
              onWriteFullToSheet={() => executeSync()}
              onDisconnectSheet={handleDisconnectSheet}
              sheetsFeedback={sheetsFeedback}
              onClearSheetsFeedback={() => setSheetsFeedback(null)}
            />
          )}

          {activeTab === 'coal-outgoing' && (
            <CoalOutgoingOperational
              records={coalOutgoing}
              transactions={transactions}
              purchaseOrders={purchaseOrders}
              onAddRecord={handleAddCoalOutgoing}
              onAddRecordsBatch={handleAddCoalOutgoingBatch}
              onUpdateRecord={handleUpdateCoalOutgoing}
              onDeleteRecord={handleDeleteCoalOutgoing}
            />
          )}
        </main>

        {/* Footer */}
        <footer className="border-t border-slate-900 bg-slate-950/80 py-4 text-center text-xs text-slate-500 mt-auto">
          <div className="w-full px-3 sm:px-5 lg:px-6 flex items-center justify-center">
            <div>
              SIMOTUBA - Sistem Monitoring Operasional Batubara
            </div>
          </div>
        </footer>
      </div>

      {/* Mobile Bottom App Navigation Bar (Only on mobile viewport) */}
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={handleSelectMainTab}
        onOpenSidebar={() => setIsMobileSidebarOpen(true)}
        queueCounts={queueCounts}
      />

      {/* Printable Ticket Modal */}
      {printingTx && (
        <PrintableTicketModal
          transaction={printingTx}
          purchaseOrder={
            purchaseOrders.find((p) => p.id === printingTx.poId) ||
            purchaseOrders.find(
              (p) =>
                (p.poNumber || '').trim().toUpperCase() ===
                (printingTx.poNumber || '').trim().toUpperCase()
            )
          }
          allTransactions={transactions}
          schedules={schedules}
          onClose={() => setPrintingTx(null)}
        />
      )}

      {/* Mandatory Confirmation Dialog Before Any Google Sheet Mutation/Overwrite/Delete */}
      <SheetMutationConfirmModal
        request={sheetConfirmRequest}
        isBusy={isSyncing || isCloudBusy}
        onClose={() => setSheetConfirmRequest(null)}
      />

      {/* Floating Bottom-Right Chat Popup for Operational Receiving PICs */}
      <OperationalPicChatWidget
        transactions={transactions}
        purchaseOrders={purchaseOrders}
        defaultSenderName={firebaseUser?.displayName || firebaseUser?.email?.split('@')[0]}
        onNavigate={handleNavigateWithFilter}
      />
    </div>
  );
}
