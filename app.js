import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  updateProfile,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ===================================================
// 1. KONFIGURASI FIREBASE (GANTI DENGAN PUNYA ANDA)
// ===================================================
const firebaseConfig = {
  apiKey: "GANTI_DENGAN_API_KEY_ANDA",
  authDomain: "GANTI_DENGAN_AUTH_DOMAIN_ANDA",
  projectId: "GANTI_DENGAN_PROJECT_ID_ANDA",
  storageBucket: "GANTI_DENGAN_STORAGE_BUCKET_ANDA",
  messagingSenderId: "GANTI_DENGAN_MESSAGING_SENDER_ID_ANDA",
  appId: "GANTI_DENGAN_APP_ID_ANDA"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

// ===================================================
// 2. STATE APLIKASI & DATA DEFAULT BERSIH (SALDO Rp0)
// ===================================================
let currentUser = null;
let unsubscribeDoc = null;
let authMode = 'login';
let html5QrCode = null;
let isScanning = false;

const defaultUserData = () => ({
  listenerEnabled: true,
  wallets: [
    { id: 'gopay', name: 'GoPay', type: 'E-Wallet', balance: 0, color: 'from-sky-500 to-blue-600', enabled: true },
    { id: 'ovo', name: 'OVO', type: 'E-Wallet', balance: 0, color: 'from-purple-600 to-indigo-700', enabled: true },
    { id: 'dana', name: 'DANA', type: 'E-Wallet', balance: 0, color: 'from-blue-500 to-cyan-500', enabled: true },
    { id: 'bca', name: 'BCA Mobile', type: 'M-Banking', balance: 0, color: 'from-blue-800 to-blue-950', enabled: true },
    { id: 'mandiri', name: "Livin' Mandiri", type: 'M-Banking', balance: 0, color: 'from-amber-500 to-orange-600', enabled: true }
  ],
  transactions: []
});

let state = {
  currentTab: 'home',
  historyFilter: 'all',
  manualType: 'expense',
  ...defaultUserData()
};

function formatRupiah(num) {
  return 'Rp' + Number(num || 0).toLocaleString('id-ID');
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  document.getElementById('toast-message').innerText = msg;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 3500);
}

// ===================================================
// 3. SINKRONISASI CLOUD FIRESTORE (PER USER UID)
// ===================================================
async function saveToFirestore() {
  if (!currentUser) return;
  try {
    const userRef = doc(db, "users", currentUser.uid);
    await setDoc(userRef, {
      listenerEnabled: state.listenerEnabled,
      wallets: state.wallets,
      transactions: state.transactions
    }, { merge: true });
  } catch (err) {
    console.error("Firestore save error:", err);
    showToast(`Gagal menyimpan data (${err.code}). Cek Firestore Rules.`);
  }
}

onAuthStateChanged(auth, async (user) => {
  const authScreen = document.getElementById('auth-screen');
  const mainApp = document.getElementById('main-app');

  if (user) {
    currentUser = user;
    authScreen.classList.add('hidden');
    mainApp.classList.remove('hidden');
    document.getElementById('user-badge').innerText = user.displayName || user.email;

    const userRef = doc(db, "users", user.uid);
    if (unsubscribeDoc) unsubscribeDoc();

    unsubscribeDoc = onSnapshot(
      userRef,
      async (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          state.listenerEnabled = data.listenerEnabled ?? true;
          state.wallets = data.wallets || defaultUserData().wallets;
          state.transactions = data.transactions || [];
        } else {
          // Buat ruang data bersih (saldo Rp0) khusus untuk user baru
          const initial = defaultUserData();
          state.listenerEnabled = initial.listenerEnabled;
          state.wallets = initial.wallets;
          state.transactions = initial.transactions;
          await saveToFirestore();
        }
        render();
      },
      (err) => {
        console.error("Firestore read error:", err);
        showToast(err.code === 'permission-denied'
          ? 'Akses database ditolak! Pastikan Firestore Rules mengizinkan request.auth.uid == userId.'
          : `Error database: ${err.code}`);
      }
    );
  } else {
    currentUser = null;
    await stopQRScanner();
    if (unsubscribeDoc) { unsubscribeDoc(); unsubscribeDoc = null; }
    mainApp.classList.add('hidden');
    authScreen.classList.remove('hidden');
    lucide.createIcons();
  }
});

// ===================================================
// 4. LOGIN / REGISTER / LOGOUT
// ===================================================
const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
const nameField = document.getElementById('name-field');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const authError = document.getElementById('auth-error');

tabLogin.onclick = () => {
  authMode = 'login';
  tabLogin.className = 'py-2 rounded-lg text-xs font-bold bg-white text-indigo-600 shadow-sm transition';
  tabRegister.className = 'py-2 rounded-lg text-xs font-bold text-slate-500 transition';
  nameField.classList.add('hidden');
  authSubmitBtn.innerText = 'Masuk ke DompetScan';
  authError.classList.add('hidden');
};

tabRegister.onclick = () => {
  authMode = 'register';
  tabRegister.className = 'py-2 rounded-lg text-xs font-bold bg-white text-indigo-600 shadow-sm transition';
  tabLogin.className = 'py-2 rounded-lg text-xs font-bold text-slate-500 transition';
  nameField.classList.remove('hidden');
  authSubmitBtn.innerText = 'Buat Akun Baru';
  authError.classList.add('hidden');
};

document.getElementById('auth-form').onsubmit = async (e) => {
  e.preventDefault();
  authError.classList.add('hidden');
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  const name = document.getElementById('auth-name').value.trim();

  try {
    if (authMode === 'login') {
      await signInWithEmailAndPassword(auth, email, password);
    } else {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name) await updateProfile(cred.user, { displayName: name });
    }
  } catch (err) {
    authError.innerText = translateAuthError(err.code);
    authError.classList.remove('hidden');
  }
};

document.getElementById('google-login-btn').onclick = async () => {
  authError.classList.add('hidden');
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    authError.innerText = translateAuthError(err.code);
    authError.classList.remove('hidden');
  }
};

document.getElementById('btn-logout').onclick = async () => {
  await stopQRScanner();
  await signOut(auth);
  showToast('Anda berhasil keluar.');
};

function translateAuthError(code) {
  const map = {
    'auth/invalid-credential': 'Email atau password salah.',
    'auth/email-already-in-use': 'Email sudah terdaftar. Silakan masuk.',
    'auth/weak-password': 'Password minimal 6 karakter.',
    'auth/invalid-email': 'Format email tidak valid.',
    'auth/unauthorized-domain': 'Domain ini belum diizinkan di Firebase Console > Authentication > Settings > Authorized domains.',
    'auth/operation-not-allowed': 'Metode login ini belum diaktifkan di Firebase Console > Authentication > Sign-in method.',
    'auth/popup-closed-by-user': 'Login Google dibatalkan.',
    'permission-denied': 'Akses Firestore ditolak. Periksa Security Rules Anda.'
  };
  return map[code] || `Terjadi kesalahan (${code}).`;
}

// ===================================================
// 5. KAMERA QRIS ASLI (HTML5-QRCODE) & PARSER EMVCo
// ===================================================
async function startQRScanner() {
  const readerEl = document.getElementById('qr-reader');
  const statusEl = document.getElementById('camera-status');
  if (!readerEl || typeof Html5Qrcode === 'undefined') return;

  await stopQRScanner();
  try {
    html5QrCode = new Html5Qrcode("qr-reader");
    isScanning = true;
    await html5QrCode.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 200, height: 200 } },
      (decodedText) => {
        // Saat QRIS berhasil terbaca kamera
        stopQRScanner();
        window.applyQRIS(decodedText);
        showToast('Kode QRIS berhasil dipindai!');
      },
      () => {} // Abaikan frame yang belum mendeteksi QR
    );
    if (statusEl) statusEl.innerText = 'Arahkan kamera ke kode QRIS';
  } catch (err) {
    isScanning = false;
    console.warn('Camera error:', err);
    if (statusEl) {
      statusEl.innerText = 'Kamera tidak dapat diakses (izinkan kamera atau gunakan HTTPS/localhost). Anda tetap bisa menempel string QRIS di bawah.';
    }
  }
}

async function stopQRScanner() {
  if (html5QrCode && isScanning) {
    try {
      await html5QrCode.stop();
      html5QrCode.clear();
    } catch (e) {
      // Abaikan jika sudah berhenti
    }
    isScanning = false;
  }
}

function parseEMVCo(qrString) {
  const result = { raw: qrString, merchant: 'Merchant Tidak Dikenal', city: '-', amount: 0 };
  let i = 0;
  try {
    while (i < qrString.length) {
      const tag = qrString.substring(i, i + 2);
      const len = parseInt(qrString.substring(i + 2, i + 4), 10);
      if (isNaN(len)) break;
      const val = qrString.substring(i + 4, i + 4 + len);
      if (tag === '59') result.merchant = val;
      if (tag === '60') result.city = val;
      if (tag === '54') result.amount = parseInt(val, 10) || 0;
      i += 4 + len;
    }
  } catch (e) {
    console.warn('Gagal parse EMVCo:', e);
  }
  return result;
}

const presetQRIS = [
  { label: 'Kopi Tuku (Dinamis)', qris: '0002010102125405250005909Kopi Tuku6006Malang6304ABCD' },
  { label: 'Indomaret (Dinamis)', qris: '0002010102125405625005909Indomaret6006Malang6304EFGH' },
  { label: 'Warung Bakso (Statis)', qris: '0002010102115912Warung Bakso6006Malang6304IJKL' }
];

// ===================================================
// 6. NOTIFICATION LISTENER & REGEX PARSER
// ===================================================
async function parseNotificationText(text, walletId) {
  if (!state.listenerEnabled) return showToast('Auto-Detect sedang nonaktif di tab Integrasi.');
  const wallet = state.wallets.find(w => w.id === walletId);
  if (!wallet || !wallet.enabled) return showToast(`Pemantauan untuk ${wallet ? wallet.name : 'aplikasi'} dimatikan.`);

  const amountMatch = text.match(/Rp\s?([\d.,]+)/i);
  const amount = amountMatch ? parseInt(amountMatch[1].replace(/[.,]/g, ''), 10) : 0;
  if (!amount) return showToast('Nominal tidak terdeteksi dari teks notifikasi.');

  const isIncome = /(masuk|diterima|transfer dari|top up|refund)/i.test(text);
  const merchantMatch = text.match(/(?:ke|di|dari)\s+([A-Za-z0-9\s]+?)(?:\s+berhasil|\s+sebesar|$)/i);
  const title = merchantMatch ? merchantMatch[1].trim() : (isIncome ? `Dana Masuk (${wallet.name})` : `Pembayaran ${wallet.name}`);

  await addTransaction({
    title, amount, type: isIncome ? 'income' : 'expense',
    walletId, category: isIncome ? 'Gaji / Transfer' : 'Lainnya',
    status: 'Lunas', source: 'Auto-Detect'
  });

  showToast(`Terdeteksi: ${isIncome ? '+' : '-'}${formatRupiah(amount)} • ${title}`);
}

// ===================================================
// 7. OPERASI TRANSAKSI & REVERSAL SALDO
// ===================================================
async function addTransaction({ title, amount, type, walletId, category, status = 'Lunas', source = 'Manual' }) {
  const wallet = state.wallets.find(w => w.id === walletId);
  if (wallet && status === 'Lunas') {
    wallet.balance += type === 'income' ? amount : -amount;
  }
  state.transactions.unshift({
    id: Date.now(), title, amount, type, walletId, category, status, source,
    date: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  });
  await saveToFirestore();
  render();
}

async function confirmDraft(txId) {
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx || tx.status === 'Lunas') return;
  const wallet = state.wallets.find(w => w.id === tx.walletId);
  if (wallet) wallet.balance -= tx.amount;
  tx.status = 'Lunas';
  await saveToFirestore();
  showToast(`Draft ${tx.title} dikonfirmasi Lunas!`);
}

async function deleteTransaction(txId) {
  const idx = state.transactions.findIndex(t => t.id === txId);
  if (idx === -1) return;
  const tx = state.transactions[idx];
  if (tx.status === 'Lunas') {
    const wallet = state.wallets.find(w => w.id === tx.walletId);
    if (wallet) wallet.balance += tx.type === 'income' ? -tx.amount : tx.amount;
  }
  state.transactions.splice(idx, 1);
  await saveToFirestore();
  showToast('Transaksi dihapus & saldo dikembalikan.');
}

// ===================================================
// 8. NAVIGASI & RENDER VIEW
// ===================================================
async function switchTab(tab) {
  if (state.currentTab === 'scan' && tab !== 'scan') {
    await stopQRScanner();
  }
  state.currentTab = tab;
  const titles = { home: 'Beranda', history: 'Riwayat Transaksi', scan: 'Scan QRIS', integrations: 'Integrasi & Listener' };
  document.getElementById('header-title').innerText = titles[tab] || 'DompetScan';

  ['home', 'history', 'integrations'].forEach(t => {
    const el = document.getElementById(`nav-${t}`);
    if (!el) return;
    el.className = `nav-btn flex flex-col items-center gap-1 p-2 ${t === tab ? 'text-indigo-600' : 'text-slate-400'}`;
  });
  render();
}

function render() {
  const main = document.getElementById('main-content');
  if (state.currentTab === 'home') main.innerHTML = renderHome();
  else if (state.currentTab === 'history') main.innerHTML = renderHistory();
  else if (state.currentTab === 'scan') {
    main.innerHTML = renderScan();
    setTimeout(startQRScanner, 150);
  } else if (state.currentTab === 'integrations') main.innerHTML = renderIntegrations();
  lucide.createIcons();
}

function renderHome() {
  const totalBalance = state.wallets.reduce((sum, w) => sum + w.balance, 0);
  const recent = state.transactions.slice(0, 4);

  return `
    <div class="space-y-5">
      <div class="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-5 rounded-3xl shadow-lg">
        <p class="text-xs text-slate-300">Total Saldo Gabungan</p>
        <h2 class="text-3xl font-extrabold mt-1">${formatRupiah(totalBalance)}</h2>
        <div class="flex gap-2 mt-4">
          <button onclick="window.simNotif('Pembayaran Rp32.000 ke GoFood berhasil','gopay')" class="flex-1 bg-white/10 hover:bg-white/20 text-[11px] font-semibold py-2 rounded-xl transition">Tes GoPay Keluar</button>
          <button onclick="window.simNotif('Transfer masuk Rp500.000 dari Kantor berhasil','bca')" class="flex-1 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-[11px] font-semibold py-2 rounded-xl transition">Tes BCA Masuk</button>
        </div>
      </div>

      <div>
        <h3 class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2.5">Dompet & M-Banking</h3>
        <div class="flex gap-3 overflow-x-auto no-scrollbar pb-1">
          ${state.wallets.map(w => `
            <div class="min-w-[140px] bg-gradient-to-br ${w.color} text-white p-3.5 rounded-2xl shadow-sm shrink-0">
              <p class="text-[10px] opacity-80">${w.type}</p>
              <p class="text-xs font-bold mt-0.5">${w.name}</p>
              <p class="text-sm font-extrabold mt-3">${formatRupiah(w.balance)}</p>
            </div>
          `).join('')}
        </div>
      </div>

      <div>
        <div class="flex justify-between items-center mb-2.5">
          <h3 class="text-xs font-bold text-slate-500 uppercase tracking-wider">Transaksi Terbaru</h3>
          <button onclick="window.switchTab('history')" class="text-xs font-semibold text-indigo-600">Lihat Semua</button>
        </div>
        <div class="space-y-2.5">
          ${recent.length ? recent.map(tx => transactionItemHTML(tx)).join('') : '<p class="text-center text-xs text-slate-400 py-6 bg-white rounded-2xl border border-slate-100">Belum ada transaksi. Tambah manual (+) atau scan QRIS.</p>'}
        </div>
      </div>
    </div>
  `;
}

function renderHistory() {
  const filters = [
    { id: 'all', label: 'Semua' },
    { id: 'expense', label: 'Keluar' },
    { id: 'income', label: 'Masuk' },
    { id: 'draft', label: 'Draft QRIS' }
  ];
  const filtered = state.transactions.filter(tx => {
    if (state.historyFilter === 'all') return true;
    if (state.historyFilter === 'draft') return tx.status === 'Draft';
    return tx.type === state.historyFilter;
  });

  return `
    <div class="space-y-4">
      <div class="flex gap-2 overflow-x-auto no-scrollbar">
        ${filters.map(f => `
          <button onclick="window.setFilter('${f.id}')" class="px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 ${state.historyFilter === f.id ? 'bg-indigo-600 text-white' : 'bg-white text-slate-500 border border-slate-200'}">${f.label}</button>
        `).join('')}
      </div>
      <div class="space-y-2.5">
        ${filtered.length ? filtered.map(tx => transactionItemHTML(tx, true)).join('') : '<p class="text-center text-xs text-slate-400 py-8">Belum ada transaksi.</p>'}
      </div>
    </div>
  `;
}

function transactionItemHTML(tx, showActions = false) {
  const wallet = state.wallets.find(w => w.id === tx.walletId);
  const isIncome = tx.type === 'income';
  return `
    <div class="bg-white p-3.5 rounded-2xl border border-slate-100 flex items-center justify-between gap-3">
      <div class="flex items-center gap-3 min-w-0">
        <div class="w-10 h-10 rounded-xl ${isIncome ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'} flex items-center justify-center shrink-0">
          <i data-lucide="${isIncome ? 'arrow-down-left' : 'arrow-up-right'}" class="w-5 h-5"></i>
        </div>
        <div class="min-w-0">
          <p class="text-sm font-bold text-slate-800 truncate">${tx.title}</p>
          <p class="text-[11px] text-slate-400">${wallet ? wallet.name : tx.walletId} • ${tx.source} ${tx.status === 'Draft' ? '<span class="text-amber-600 font-bold">(Draft)</span>' : ''}</p>
        </div>
      </div>
      <div class="text-right shrink-0">
        <p class="text-sm font-extrabold ${isIncome ? 'text-emerald-600' : 'text-slate-800'}">${isIncome ? '+' : '-'}${formatRupiah(tx.amount)}</p>
        ${showActions ? `
          <div class="flex gap-2 justify-end mt-1">
            ${tx.status === 'Draft' ? `<button onclick="window.confirmDraft(${tx.id})" class="text-[10px] font-bold text-emerald-600">Lunas</button>` : ''}
            <button onclick="window.deleteTx(${tx.id})" class="text-[10px] font-bold text-rose-500">Hapus</button>
          </div>
        ` : `<p class="text-[10px] text-slate-400">${tx.date}</p>`}
      </div>
    </div>
  `;
}

function renderScan() {
  return `
    <div class="space-y-4">
      <!-- Area Kamera Asli -->
      <div class="bg-slate-900 rounded-3xl overflow-hidden p-2 space-y-2">
        <div id="qr-reader" class="w-full rounded-2xl overflow-hidden"></div>
        <p id="camera-status" class="text-[11px] text-slate-300 text-center pb-1">Memulai kamera...</p>
      </div>

      <button onclick="window.restartCamera()" class="w-full py-2 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100">
        Nyalakan Ulang Kamera
      </button>

      <div class="space-y-2">
        <p class="text-xs font-bold text-slate-500">Atau Pilih Simulasi QRIS:</p>
        <div class="flex flex-wrap gap-2">
          ${presetQRIS.map(p => `
            <button onclick="window.applyQRIS('${p.qris}')" class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:border-indigo-500">${p.label}</button>
          `).join('')}
        </div>
      </div>

      <div class="bg-white p-4 rounded-2xl border border-slate-100 space-y-3">
        <label class="text-xs font-bold text-slate-600">String QRIS (EMVCo TLV)</label>
        <input id="qris-raw" type="text" placeholder="000201010212..." class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
        <button onclick="window.applyQRIS(document.getElementById('qris-raw').value)" class="w-full py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200">Parse String QRIS</button>
      </div>

      <div id="qris-result" class="hidden bg-indigo-50 border border-indigo-100 p-4 rounded-2xl space-y-3"></div>
    </div>
  `;
}

function renderIntegrations() {
  return `
    <div class="space-y-4">
      <div class="bg-white p-4 rounded-2xl border border-slate-100 flex justify-between items-center">
        <div>
          <p class="text-sm font-bold text-slate-800">Notification Listener</p>
          <p class="text-xs text-slate-400">Auto-detect mutasi masuk & keluar</p>
        </div>
        <button onclick="window.toggleListener()" class="px-3 py-1.5 rounded-full text-xs font-bold ${state.listenerEnabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}">
          ${state.listenerEnabled ? 'Aktif' : 'Nonaktif'}
        </button>
      </div>

      <div class="bg-white p-4 rounded-2xl border border-slate-100 space-y-3">
        <p class="text-xs font-bold text-slate-500 uppercase">Aplikasi Dipantau</p>
        ${state.wallets.map(w => `
          <div class="flex justify-between items-center py-1">
            <span class="text-sm font-semibold text-slate-700">${w.name}</span>
            <button onclick="window.toggleWallet('${w.id}')" class="w-11 h-6 rounded-full p-0.5 transition ${w.enabled ? 'bg-indigo-600' : 'bg-slate-200'}">
              <div class="w-5 h-5 rounded-full bg-white shadow transform transition ${w.enabled ? 'translate-x-5' : 'translate-x-0'}"></div>
            </button>
          </div>
        `).join('')}
      </div>

      <div class="bg-white p-4 rounded-2xl border border-slate-100 space-y-2.5">
        <p class="text-xs font-bold text-slate-500 uppercase">Tes Parser Notifikasi Kustom</p>
        <input id="custom-notif-text" type="text" placeholder="Contoh: Pembayaran Rp35.000 ke Indomaret berhasil" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
        <button onclick="window.simNotif(document.getElementById('custom-notif-text').value, 'gopay')" class="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold">Uji Deteksi Notifikasi</button>
      </div>
    </div>
  `;
}

// ===================================================
// 9. MODAL MANUAL & EXPOSE FUNGSI KE GLOBAL WINDOW
// ===================================================
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

document.getElementById('btn-quick-notif').onclick = () => {
  const samples = [
    { wallet: 'gopay', text: 'Pembayaran Rp24.000 ke Janji Jiwa berhasil' },
    { wallet: 'bca', text: 'Dana masuk sebesar Rp250.000 dari Budi berhasil' },
    { wallet: 'dana', text: 'Pembayaran Rp18.500 di Parkir & Tol berhasil' }
  ];
  const pick = samples[Math.floor(Math.random() * samples.length)];
  parseNotificationText(pick.text, pick.wallet);
};

document.getElementById('btn-open-manual').onclick = () => {
  document.getElementById('manual-wallet').innerHTML = state.wallets.map(w => `<option value="${w.id}">${w.name}</option>`).join('');
  document.getElementById('manual-modal').classList.remove('hidden');
};
document.getElementById('btn-close-manual').onclick = () => document.getElementById('manual-modal').classList.add('hidden');

document.getElementById('btn-type-expense').onclick = () => setManualType('expense');
document.getElementById('btn-type-income').onclick = () => setManualType('income');

function setManualType(type) {
  state.manualType = type;
  document.getElementById('btn-type-expense').className = `py-2 rounded-xl text-xs font-bold border ${type === 'expense' ? 'bg-rose-50 text-rose-600 border-rose-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`;
  document.getElementById('btn-type-income').className = `py-2 rounded-xl text-xs font-bold border ${type === 'income' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`;
}

document.getElementById('btn-save-manual').onclick = async () => {
  const title = document.getElementById('manual-title').value.trim();
  const amount = parseInt(document.getElementById('manual-amount').value, 10) || 0;
  const walletId = document.getElementById('manual-wallet').value;
  const category = document.getElementById('manual-category').value;
  if (!title || !amount) return showToast('Lengkapi nama transaksi dan nominal.');
  await addTransaction({ title, amount, type: state.manualType, walletId, category, status: 'Lunas', source: 'Manual' });
  document.getElementById('manual-modal').classList.add('hidden');
  showToast('Transaksi manual berhasil disimpan.');
};

window.switchTab = switchTab;
window.restartCamera = startQRScanner;
window.simNotif = parseNotificationText;
window.confirmDraft = confirmDraft;
window.deleteTx = deleteTransaction;
window.setFilter = (f) => { state.historyFilter = f; render(); };
window.toggleListener = async () => { state.listenerEnabled = !state.listenerEnabled; await saveToFirestore(); };
window.toggleWallet = async (id) => {
  const w = state.wallets.find(x => x.id === id);
  if (w) { w.enabled = !w.enabled; await saveToFirestore(); }
};
window.applyQRIS = (raw) => {
  if (!raw) return;
  document.getElementById('qris-raw').value = raw;
  const parsed = parseEMVCo(raw);
  const resDiv = document.getElementById('qris-result');
  resDiv.classList.remove('hidden');
  resDiv.innerHTML = `
    <div class="text-xs space-y-1">
      <p><span class="text-slate-500">Merchant (Tag 59):</span> <strong class="text-slate-800">${parsed.merchant}</strong></p>
      <p><span class="text-slate-500">Kota (Tag 60):</span> <strong class="text-slate-800">${parsed.city}</strong></p>
      <p><span class="text-slate-500">Nominal (Tag 54):</span> <strong class="text-indigo-700">${parsed.amount ? formatRupiah(parsed.amount) : 'QRIS Statis (Isi Manual)'}</strong></p>
    </div>
    <input id="qris-amount-input" type="number" value="${parsed.amount || ''}" placeholder="Masukkan nominal (Rp)" class="w-full px-3 py-2 rounded-xl border border-indigo-200 text-xs bg-white" />
    <select id="qris-wallet-select" class="w-full px-3 py-2 rounded-xl border border-indigo-200 text-xs bg-white">
      ${state.wallets.map(w => `<option value="${w.id}">Arahkan ke ${w.name}</option>`).join('')}
    </select>
    <button onclick="window.saveQRISDraft('${parsed.merchant}')" class="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700">Simpan Draft & Buka E-Wallet</button>
  `;
};
window.saveQRISDraft = async (merchant) => {
  const amount = parseInt(document.getElementById('qris-amount-input').value, 10) || 0;
  const walletId = document.getElementById('qris-wallet-select').value;
  if (!amount) return showToast('Masukkan nominal pembayaran terlebih dahulu.');
  await addTransaction({ title: merchant, amount, type: 'expense', walletId, category: 'Belanja', status: 'Draft', source: 'QRIS Scan' });
  showToast(`Draft disimpan! Membuka ${walletId.toUpperCase()}...`);
  switchTab('history');
};
