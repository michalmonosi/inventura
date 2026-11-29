// Inventúra Skener - PWA Application Logic
const STORAGE_KEY = 'inventura_items_v1';

// State
let items = [];
let html5QrCode = null;
let isCameraRunning = false;
let isCameraPausedByUser = false;
let isTorchOn = false;
let activeModalState = {
  isOpen: false,
  isManual: false,
  isDirectEdit: false,
  code: '',
  format: 'EAN',
  combineMode: 'add' // 'add' | 'set'
};

// DOM Elements
const totalItemsCountEl = document.getElementById('totalItemsCount');
const totalPiecesCountEl = document.getElementById('totalPiecesCount');
const scannerWrapperEl = document.querySelector('.scanner-wrapper');
const scannerOverlayEl = document.getElementById('scannerOverlay');
const cameraStatusBoxEl = document.getElementById('cameraStatusBox');
const cameraStatusTextEl = document.getElementById('cameraStatusText');
const btnRetryCamera = document.getElementById('btnRetryCamera');
const btnToggleCamera = document.getElementById('btnToggleCamera');
const toggleCameraIcon = document.getElementById('toggleCameraIcon');
const toggleCameraLabel = document.getElementById('toggleCameraLabel');
const btnTorch = document.getElementById('btnTorch');
const btnManualAdd = document.getElementById('btnManualAdd');
const btnClearAll = document.getElementById('btnClearAll');
const searchInput = document.getElementById('searchInput');
const searchWrapper = document.getElementById('searchWrapper');
const itemsListEl = document.getElementById('itemsList');
const emptyStateEl = document.getElementById('emptyState');
const btnExportCsv = document.getElementById('btnExportCsv');

// Modal Elements
const entryModal = document.getElementById('entryModal');
const modalTitle = document.getElementById('modalTitle');
const btnCloseModal = document.getElementById('btnCloseModal');
const manualCodeGroup = document.getElementById('manualCodeGroup');
const manualCodeInput = document.getElementById('manualCodeInput');
const scannedCodeDisplayBox = document.getElementById('scannedCodeDisplayBox');
const scannedFormatBadge = document.getElementById('scannedFormatBadge');
const scannedCodeText = document.getElementById('scannedCodeText');
const existingItemNotice = document.getElementById('existingItemNotice');
const existingQtyValue = document.getElementById('existingQtyValue');
const btnModeAdd = document.getElementById('btnModeAdd');
const btnModeSet = document.getElementById('btnModeSet');
const qtyLabel = document.getElementById('qtyLabel');
const qtyInput = document.getElementById('qtyInput');
const btnSaveItem = document.getElementById('btnSaveItem');
const toastEl = document.getElementById('toast');

let toastTimeout = null;
let audioCtx = null;

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
  registerServiceWorker();
  loadItemsFromStorage();
  renderList();
  bindEvents();
  initScanner();
});

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('SW registration failed:', err);
    });
  }
}

// LocalStorage Persistence
function loadItemsFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        items = parsed;
      }
    }
  } catch (e) {
    console.error('Chyba pri čítaní z LocalStorage:', e);
    items = [];
  }
}

function saveItemsToStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch (e) {
    console.error('Chyba pri ukladaní do LocalStorage:', e);
    showToast('⚠️ Pamäť zariadenia je plná alebo nedostupná');
  }
}

// Beep & Haptic Feedback on Scan
function playScanFeedback() {
  if (navigator.vibrate) {
    navigator.vibrate(70);
  }
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1150, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.12);
    }
  } catch (err) {
    // Ignore audio errors if blocked by autoplay policy
  }
}

// Barcode Scanner Setup
function initScanner() {
  if (typeof Html5Qrcode === 'undefined') {
    showCameraStatus('Načítavam skener čiarových kódov...', true);
    setTimeout(initScanner, 500);
    return;
  }

  const formats = [
    Html5QrcodeSupportedFormats.EAN_13,
    Html5QrcodeSupportedFormats.EAN_8,
    Html5QrcodeSupportedFormats.QR_CODE,
    Html5QrcodeSupportedFormats.CODE_128,
    Html5QrcodeSupportedFormats.CODE_39,
    Html5QrcodeSupportedFormats.UPC_A,
    Html5QrcodeSupportedFormats.UPC_E
  ];

  html5QrCode = new Html5Qrcode('reader', {
    formatsToSupport: formats,
    useBarCodeDetectorIfSupported: true,
    verbose: false
  });

  startCamera();
}

async function startCamera() {
  if (!html5QrCode || isCameraRunning) return;

  showCameraStatus('Zapínam fotoaparát...', false);
  scannerWrapperEl.classList.remove('paused');

  const config = {
    fps: 12,
    qrbox: (viewfinderWidth, viewfinderHeight) => {
      const width = Math.min(Math.floor(viewfinderWidth * 0.8), 300);
      const height = Math.min(Math.floor(viewfinderHeight * 0.58), 130);
      return { width: Math.max(width, 180), height: Math.max(height, 80) };
    },
    aspectRatio: 1.777778
  };

  try {
    await html5QrCode.start(
      { facingMode: 'environment' },
      config,
      onScanSuccess,
      () => {} // ignore frame scan misses
    );

    isCameraRunning = true;
    isCameraPausedByUser = false;
    cameraStatusBoxEl.classList.add('hidden');
    scannerOverlayEl.classList.remove('hidden');
    updateCameraControlsUI();
    checkTorchCapability();
  } catch (err) {
    console.warn('Camera start error:', err);
    isCameraRunning = false;
    scannerOverlayEl.classList.add('hidden');
    showCameraStatus(
      'Fotoaparát sa nepodarilo zapnúť (skontrolujte povolenie kamery alebo HTTPS). Kódy môžete zadávať aj ručne.',
      true
    );
    updateCameraControlsUI();
  }
}

async function stopCamera(pausedByUser = false) {
  if (!html5QrCode || !isCameraRunning) return;
  try {
    await html5QrCode.stop();
  } catch (e) {
    console.warn('Stop camera error:', e);
  }
  isCameraRunning = false;
  isCameraPausedByUser = pausedByUser;
  isTorchOn = false;
  btnTorch.classList.add('hidden');
  btnTorch.classList.remove('active-torch');
  scannerOverlayEl.classList.add('hidden');

  if (pausedByUser) {
    scannerWrapperEl.classList.add('paused');
    showCameraStatus('Fotoaparát je pozastavený', true);
  }
  updateCameraControlsUI();
}

function showCameraStatus(message, showRetryButton) {
  cameraStatusTextEl.textContent = message;
  cameraStatusBoxEl.classList.remove('hidden');
  if (showRetryButton) {
    btnRetryCamera.classList.remove('hidden');
  } else {
    btnRetryCamera.classList.add('hidden');
  }
}

function updateCameraControlsUI() {
  if (isCameraRunning) {
    toggleCameraIcon.textContent = '⏸';
    toggleCameraLabel.textContent = 'Pozastaviť';
  } else {
    toggleCameraIcon.textContent = '📷';
    toggleCameraLabel.textContent = 'Zapnúť kameru';
  }
}

function checkTorchCapability() {
  try {
    const capabilities = html5QrCode.getRunningTrackCameraCapabilities();
    if (capabilities && capabilities.torchFeature && capabilities.torchFeature().isSupported()) {
      btnTorch.classList.remove('hidden');
    } else {
      btnTorch.classList.add('hidden');
    }
  } catch (e) {
    btnTorch.classList.add('hidden');
  }
}

async function toggleTorch() {
  if (!html5QrCode || !isCameraRunning) return;
  try {
    const capabilities = html5QrCode.getRunningTrackCameraCapabilities();
    const torch = capabilities.torchFeature();
    await torch.apply(!isTorchOn);
    isTorchOn = !isTorchOn;
    btnTorch.classList.toggle('active-torch', isTorchOn);
  } catch (e) {
    showToast('Blesk sa nepodarilo prepnúť');
  }
}

// Handle Barcode Scanned Event
function onScanSuccess(decodedText, decodedResult) {
  if (activeModalState.isOpen) return;

  const cleanCode = String(decodedText || '').trim();
  if (!cleanCode) return;

  let formatName = 'KÓD';
  if (
    decodedResult &&
    decodedResult.result &&
    decodedResult.result.format &&
    decodedResult.result.format.formatName
  ) {
    formatName = decodedResult.result.format.formatName.replace('_', '-');
  }

  playScanFeedback();
  openEntryModal({
    code: cleanCode,
    format: formatName,
    isManual: false,
    isDirectEdit: false
  });
}

// Modal Open / Close & Modes
function openEntryModal({ code = '', format = 'EAN', isManual = false, isDirectEdit = false }) {
  activeModalState = {
    isOpen: true,
    isManual,
    isDirectEdit,
    code,
    format,
    combineMode: isDirectEdit ? 'set' : 'add'
  };

  if (isManual) {
    modalTitle.textContent = 'Ručné zadanie kódu';
    manualCodeGroup.classList.remove('hidden');
    scannedCodeDisplayBox.classList.add('hidden');
    manualCodeInput.value = code;
    updateDuplicateNoticeForCode(code);
  } else {
    modalTitle.textContent = isDirectEdit ? 'Upraviť položku' : 'Naskenovaný kód';
    manualCodeGroup.classList.add('hidden');
    scannedCodeDisplayBox.classList.remove('hidden');
    scannedFormatBadge.textContent = format;
    scannedCodeText.textContent = code;
    updateDuplicateNoticeForCode(code);
  }

  const existing = findItemByCode(code);
  if (isDirectEdit && existing) {
    qtyInput.value = existing.quantity;
  } else {
    qtyInput.value = 1;
  }

  updateQtyLabel();
  entryModal.classList.remove('hidden');

  setTimeout(() => {
    if (isManual && !code) {
      manualCodeInput.focus();
    } else {
      qtyInput.focus();
      qtyInput.select();
    }
  }, 60);
}

function updateDuplicateNoticeForCode(code) {
  const clean = String(code || '').trim();
  const existing = findItemByCode(clean);

  if (existing && !activeModalState.isDirectEdit) {
    existingItemNotice.classList.remove('hidden');
    existingQtyValue.textContent = `${existing.quantity} ks`;
    setCombineMode(activeModalState.combineMode);
  } else {
    existingItemNotice.classList.add('hidden');
  }
}

function setCombineMode(mode) {
  activeModalState.combineMode = mode;
  btnModeAdd.classList.toggle('active', mode === 'add');
  btnModeSet.classList.toggle('active', mode === 'set');
  updateQtyLabel();
}

function updateQtyLabel() {
  const code = activeModalState.isManual ? manualCodeInput.value.trim() : activeModalState.code;
  const existing = findItemByCode(code);

  if (activeModalState.isDirectEdit) {
    qtyLabel.textContent = 'Nový celkový počet kusov';
  } else if (existing && activeModalState.combineMode === 'add') {
    qtyLabel.textContent = `Počet kusov na pripočítanie (k ${existing.quantity} ks)`;
  } else if (existing && activeModalState.combineMode === 'set') {
    qtyLabel.textContent = 'Nový celkový počet kusov';
  } else {
    qtyLabel.textContent = 'Počet kusov';
  }
}

function closeEntryModal() {
  activeModalState.isOpen = false;
  entryModal.classList.add('hidden');
  manualCodeInput.blur();
  qtyInput.blur();
}

function findItemByCode(code) {
  if (!code) return null;
  return items.find((item) => item.code === code) || null;
}

// Save Item from Modal
function saveModalItem() {
  const code = activeModalState.isManual
    ? manualCodeInput.value.trim()
    : String(activeModalState.code).trim();

  if (!code) {
    showToast('⚠️ Zadajte čiarový kód');
    manualCodeInput.focus();
    return;
  }

  const parsedQty = parseInt(qtyInput.value, 10);
  if (isNaN(parsedQty) || parsedQty < 0) {
    showToast('⚠️ Zadajte platný počet kusov');
    qtyInput.focus();
    return;
  }

  if (parsedQty === 0) {
    // If user sets 0, ask or remove item
    const existingIdx = items.findIndex((i) => i.code === code);
    if (existingIdx !== -1) {
      items.splice(existingIdx, 1);
      saveItemsToStorage();
      renderList();
      closeEntryModal();
      showToast(`🗑️ Položka ${code} bola odstránená`);
      return;
    } else {
      showToast('⚠️ Počet kusov musí byť aspoň 1');
      qtyInput.value = 1;
      qtyInput.focus();
      return;
    }
  }

  const nowIso = new Date().toISOString();
  const existingIndex = items.findIndex((i) => i.code === code);

  if (existingIndex !== -1) {
    const existingItem = items[existingIndex];
    const newQty =
      !activeModalState.isDirectEdit && activeModalState.combineMode === 'add'
        ? existingItem.quantity + parsedQty
        : parsedQty;

    const updatedItem = {
      ...existingItem,
      quantity: newQty,
      updatedAt: nowIso
    };

    // Move updated item to top of list so user sees it immediately
    items.splice(existingIndex, 1);
    items.unshift(updatedItem);
    showToast(`✓ Uložené: ${code} (${newQty} ks)`);
  } else {
    items.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      code,
      format: activeModalState.isManual ? detectFormatLabel(code) : activeModalState.format,
      quantity: parsedQty,
      updatedAt: nowIso
    });
    showToast(`✓ Pridané: ${code} (${parsedQty} ks)`);
  }

  saveItemsToStorage();
  renderList();
  closeEntryModal();
}

function detectFormatLabel(code) {
  if (/^\d{13}$/.test(code)) return 'EAN-13';
  if (/^\d{8}$/.test(code)) return 'EAN-8';
  if (/^\d{12}$/.test(code)) return 'UPC-A';
  return 'RUČNE';
}

// Render Scanned Items List
function renderList() {
  const totalCodes = items.length;
  const totalPieces = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

  totalItemsCountEl.textContent = totalCodes;
  totalPiecesCountEl.textContent = totalPieces;

  btnExportCsv.disabled = totalCodes === 0;
  btnClearAll.classList.toggle('hidden', totalCodes === 0);
  searchWrapper.classList.toggle('hidden', totalCodes < 2);

  const query = searchInput.value.trim().toLowerCase();
  const filtered = query
    ? items.filter((item) => item.code.toLowerCase().includes(query))
    : items;

  itemsListEl.innerHTML = '';

  if (totalCodes === 0) {
    emptyStateEl.classList.remove('hidden');
    return;
  }

  emptyStateEl.classList.add('hidden');

  if (filtered.length === 0) {
    const noMatch = document.createElement('div');
    noMatch.className = 'empty-state';
    noMatch.innerHTML = `<p class="empty-title">Žiadna zhoda pre „${escapeHtml(query)}“</p>`;
    itemsListEl.appendChild(noMatch);
    return;
  }

  filtered.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'item-card';

    const timeFormatted = formatTimestamp(item.updatedAt);

    card.innerHTML = `
      <div class="item-info">
        <div class="item-code">${escapeHtml(item.code)}</div>
        <div class="item-meta">
          <span>${escapeHtml(item.format || 'EAN')}</span>
          <span>•</span>
          <span>${timeFormatted}</span>
        </div>
      </div>
      <div class="item-right">
        <div class="item-qty-badge" data-action="edit" data-code="${escapeHtml(item.code)}" title="Kliknite pre úpravu počtu">
          ${item.quantity} ks
        </div>
        <button type="button" class="btn-item-action" data-action="edit" data-code="${escapeHtml(item.code)}" aria-label="Upraviť riadok">
          ✏️
        </button>
        <button type="button" class="btn-item-action btn-item-delete" data-action="delete" data-code="${escapeHtml(item.code)}" aria-label="Zmazať riadok">
          🗑️
        </button>
      </div>
    `;

    itemsListEl.appendChild(card);
  });
}

function formatTimestamp(isoString) {
  if (!isoString) return '';
  try {
    const date = new Date(isoString);
    return date.toLocaleTimeString('sk-SK', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch (e) {
    return '';
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Export to CSV (Excel Compatible with UTF-8 BOM and Semicolon Delimiter)
function exportToCsv() {
  if (items.length === 0) {
    showToast('Zoznam je prázdny');
    return;
  }

  // Semicolon separator for Slovak/European Excel + UTF-8 BOM
  const headers = ['Ciarovy_kod', 'Pocet_kusov', 'Typ_kodu', 'Datum_a_cas'];
  const rows = items.map((item) => {
    const dateStr = item.updatedAt
      ? new Date(item.updatedAt).toLocaleString('sk-SK')
      : '';
    const cleanCode = String(item.code).replace(/"/g, '""');
    // Prevent Excel from turning EAN-13 / EAN-8 or leading-zero codes into scientific notation (e.g. 8,58E+12)
    const excelSafeCode = /^\d{8,}$|^0\d+$/.test(cleanCode)
      ? `="${cleanCode}"`
      : `"${cleanCode}"`;
    const cleanFormat = String(item.format || '').replace(/"/g, '""');
    return `${excelSafeCode};${item.quantity};"${cleanFormat}";"${dateStr}"`;
  });

  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const fileName = `inventura_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}.csv`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2000);

  showToast(`📥 Exportované: ${fileName}`);
}

// Toast helper
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 2600);
}

// Event Listeners
function bindEvents() {
  btnRetryCamera.addEventListener('click', () => {
    startCamera();
  });

  btnToggleCamera.addEventListener('click', () => {
    if (isCameraRunning) {
      stopCamera(true);
    } else {
      startCamera();
    }
  });

  btnTorch.addEventListener('click', () => {
    toggleTorch();
  });

  btnManualAdd.addEventListener('click', () => {
    openEntryModal({ code: '', format: 'RUČNE', isManual: true, isDirectEdit: false });
  });

  btnCloseModal.addEventListener('click', () => {
    closeEntryModal();
  });

  entryModal.addEventListener('click', (e) => {
    if (e.target === entryModal) {
      closeEntryModal();
    }
  });

  manualCodeInput.addEventListener('input', () => {
    updateDuplicateNoticeForCode(manualCodeInput.value.trim());
    updateQtyLabel();
  });

  manualCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      qtyInput.focus();
      qtyInput.select();
    }
  });

  btnModeAdd.addEventListener('click', () => setCombineMode('add'));
  btnModeSet.addEventListener('click', () => setCombineMode('set'));

  // Step buttons (-1, +1)
  document.querySelectorAll('.btn-qty-step').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = parseInt(btn.getAttribute('data-delta'), 10);
      const current = parseInt(qtyInput.value, 10) || 0;
      const next = Math.max(1, current + delta);
      qtyInput.value = next;
    });
  });

  // Quick chips (+5, +10, +20, Reset)
  document.querySelectorAll('.chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.hasAttribute('data-set')) {
        qtyInput.value = parseInt(btn.getAttribute('data-set'), 10);
      } else {
        const delta = parseInt(btn.getAttribute('data-delta'), 10);
        const current = parseInt(qtyInput.value, 10) || 0;
        qtyInput.value = Math.max(1, current + delta);
      }
    });
  });

  qtyInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveModalItem();
    }
  });

  btnSaveItem.addEventListener('click', () => {
    saveModalItem();
  });

  // Delegated actions on items list (Edit / Delete)
  itemsListEl.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;

    const action = actionEl.getAttribute('data-action');
    const code = actionEl.getAttribute('data-code');
    const item = findItemByCode(code);
    if (!item) return;

    if (action === 'edit') {
      openEntryModal({
        code: item.code,
        format: item.format || 'EAN',
        isManual: false,
        isDirectEdit: true
      });
    } else if (action === 'delete') {
      if (confirm(`Naozaj chcete zmazať položku ${item.code} (${item.quantity} ks)?`)) {
        items = items.filter((i) => i.code !== code);
        saveItemsToStorage();
        renderList();
        showToast(`🗑️ Položka ${code} zmazaná`);
      }
    }
  });

  searchInput.addEventListener('input', () => {
    renderList();
  });

  btnClearAll.addEventListener('click', () => {
    if (items.length === 0) return;
    if (confirm(`Naozaj chcete vymazať celú inventúru (${items.length} položiek)? Odporúčame najprv urobiť export do CSV.`)) {
      items = [];
      saveItemsToStorage();
      searchInput.value = '';
      renderList();
      showToast('🗑️ Zoznam bol vymazaný');
    }
  });

  btnExportCsv.addEventListener('click', () => {
    exportToCsv();
  });
}
