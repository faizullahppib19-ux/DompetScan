import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signInWithPopup,
  GoogleAuthProvider, updateProfile, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, setDoc, onSnapshot, enableIndexedDbPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ===================================================
// 1. KONFIGURASI FIREBASE (GANTI DENGAN PUNYA ANDA)
// ===================================================
const firebaseConfig = {
  apiKey: "AIzaSyBKE5nvQ8UNw9DRwmLYbN6Ju0obO0BIbqM",
  authDomain: "dompetscan.firebaseapp.com",
  projectId: "dompetscan",
  storageBucket: "dompetscan.firebasestorage.app",
  messagingSenderId: "82832454372",
  appId: "1:82832454372:web:ebc375bd99d9290265b2f1",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

// ===================================================
// 2. GERBANG KHUSUS APLIKASI TERINSTALL (MOBILE PWA)
// ===================================================
let deferredPrompt = null;

function isInstalledMobileApp() {
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  return isStandalone && isMobile;
}

function checkInstallGate() {
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);

  const gate = document.getElementById('install-gate');
  const wrapper = document.getElementById('app-wrapper');
  const gateTitle = document.getElementById('gate-title');
  const gateDesc = document.getElementById('gate-desc');
  const iosHint = document.getElementById('ios-hint');

  if (!gate || !wrapper) return;

  if (isInstalledMobileApp()) {
    gate.classList.add('hidden');
    wrapper.classList.remove('hidden');
    return;
  }

  gate.classList.remove('hidden');
  wrapper.classList.add('hidden');

  if (!isMobile) {
    gateTitle.innerText = 'Khusus Perangkat HP';
    gateDesc.innerText = 'DompetScan hanya tersedia sebagai aplikasi terinstall di smartphone (Android / iOS). Silakan buka tautan ini melalui browser HP Anda untuk memasangnya.';
    if (iosHint) iosHint.classList.add('hidden');
  } else if (isIOS && iosHint) {
    iosHint.classList.remove('hidden');
  }

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  const installBtn = document.getElementById('btn-install-pwa');
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (installBtn && isMobile) {
    installBtn.classList.remove('hidden');
    installBtn.onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      installBtn.classList.add('hidden');
    };
  }
});

checkInstallGate();

// ===================================================
// 3. MODE OFFLINE (INDEXEDDB + SERVICE WORKER)
// ===================================================
enableIndexedDbPersistence(db).catch((err) => {
  if (err.code === 'failed-precondition') {
    console.warn('Offline persistence gagal: terlalu banyak tab terbuka.');
  } else if (err.code === 'unimplemented') {
    console.warn('Browser ini tidak mendukung IndexedDB persistence.');
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Gagal mendaftarkan Service Worker:', err);
    });
  });
}

function updateOnlineStatus() {
  const banner = document.getElementById('offline-banner');
  if (!banner) return;
  if (navigator.onLine) banner.classList.add('hidden');
  else banner.classList.remove('hidden');
}
window.addEventListener('online', updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);
updateOnlineStatus();

// ===================================================
// 4. STATE APLIKASI & UTILITAS
// ===================================================
let currentUser = null;
let unsubscribeDoc = null;
let authMode = 'login';

const defaultUserData = () => ({ wallets: [], transactions: [], spendingLimit: 0 });
let state = { currentTab: 'home', historyFilter: 'all', manualType: 'expense', ...defaultUserData() };

function formatRupiah(num) {
  return 'Rp' + Number(num || 0).toLocaleString('id-ID');
}

function showToast(msg, isWarning = false) {
  const toast = document.getElementById('toast');
  const iconWrap = toast.querySelector('div');
  document.getElementById('toast-message').innerText = msg;
  if (isWarning) {
    toast.className = 'absolute top-4 left-4 right-4 bg-rose-600 text-white px-4 py-3 rounded-2xl shadow-xl z-50 flex items-center gap-3 text-xs';
    iconWrap.className = 'w-7 h-7 rounded-full bg-white/20 text-white flex items-center justify-center shrink-0';
  } else {
    toast.className = 'absolute top-4 left-4 right-4 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl z-50 flex items-center gap-3 text-xs';
    iconWrap.className = 'w-7 h-7 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0';
  }
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), isWarning ? 5000 : 3200);
}

function sendBrowserNotification(title, body) {
  if ("Notification" in window && Notification.permission === "granted") {
    try { new Notification(title, { body }); } catch (e) {}
  }
}

function checkSpendingLimit() {
  const limit = Number(state.spendingLimit) || 0;
  if (limit <= 0) return;

  const totalOut = state.transactions
    .filter(t => t.type === 'expense')
    .reduce((s, t) => s + t.amount, 0);

  const pct = Math.round((totalOut / limit) * 100);

  if (totalOut >= limit) {
    const msg = `Peringatan! Pengeluaran Anda (${formatRupiah(totalOut)}) sudah mencapai batas ${formatRupiah(limit)} (${pct}%).`;
    showToast(msg, true);
    sendBrowserNotification('Ambang Batas Pengeluaran Tercapai!', msg);
  } else if (pct >= 80) {
    const msg = `Hati-hati, pengeluaran Anda sudah mencapai ${pct}% dari batas ${formatRupiah(limit)}.`;
    showToast(msg, true);
    sendBrowserNotification('Mendekati Batas Pengeluaran', msg);
  }
}

// ===================================================
// 5. SINKRONISASI CLOUD FIRESTORE (PER USER UID)
// ===================================================
async function saveToFirestore() {
  if (!currentUser) return;
  try {
    await setDoc(doc(db, "users", currentUser.uid), {
      wallets: state.wallets,
      transactions: state.transactions,
      spendingLimit: Number(state.spendingLimit) || 0
    }, { merge: true });
  } catch (err) {
    showToast(`Gagal menyimpan (${err.code}). Cek Firestore Rules.`, true);
  }
}

if (isInstalledMobileApp()) {
  onAuthStateChanged(auth, async (user) => {
    const authScreen = document.getElementById('auth-screen');
    const mainApp = document.getElementById('main-app');
    if (user) {
      currentUser = user;
      authScreen.classList.add('hidden');
      mainApp.classList.remove('hidden');
      document.getElementById('user-badge').innerText = user.displayName || user.email;

      if (unsubscribeDoc) unsubscribeDoc();
      unsubscribeDoc = onSnapshot(doc(db, "users", user.uid), async (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          state.wallets = data.wallets || [];
          state.transactions = data.transactions || [];
          state.spendingLimit = Number(data.spendingLimit) || 0;
        } else {
          state.wallets = [];
          state.transactions = [];
          state.spendingLimit = 0;
          await saveToFirestore();
        }
        render();
      }, (err) => {
        showToast(err.code === 'permission-denied' ? 'Akses ditolak. Cek Firestore Rules.' : `Error: ${err.code}`, true);
      });
    } else {
      currentUser = null;
      if (unsubscribeDoc) { unsubscribeDoc(); unsubscribeDoc = null; }
      mainApp.classList.add('hidden');
      authScreen.classList.remove('hidden');
      lucide.createIcons();
    }
  });
}

// ===================================================
// 6. LOGIN / REGISTER / LOGOUT
// ===================================================
const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
tabLogin.onclick = () => {
  authMode = 'login';
  tabLogin.className = 'py-2 rounded-lg text-xs font-bold bg-white text-indigo-600 shadow-sm transition';
  tabRegister.className = 'py-2 rounded-lg text-xs font-bold text-slate-500 transition';
  document.getElementById('name-field').classList.add('hidden');
  document.getElementById('auth-submit-btn').innerText = 'Masuk ke DompetScan';
};
tabRegister.onclick = () => {
  authMode = 'register';
  tabRegister.className = 'py-2 rounded-lg text-xs font-bold bg-white text-indigo-600 shadow-sm transition';
  tabLogin.className = 'py-2 rounded-lg text-xs font-bold text-slate-500 transition';
  document.getElementById('name-field').classList.remove('hidden');
  document.getElementById('auth-submit-btn').innerText = 'Buat Akun Baru';
};

document.getElementById('auth-form').onsubmit = async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('auth-error');
  errEl.classList.add('hidden');
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  const name = document.getElementById('auth-name').value.trim();
  try {
    if (authMode === 'login') await signInWithEmailAndPassword(auth, email, password);
    else {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name) await updateProfile(cred.user, { displayName: name });
    }
  } catch (err) {
    errEl.innerText = `Gagal (${err.code}). Periksa email, password, atau konfigurasi Firebase.`;
    errEl.classList.remove('hidden');
  }
};

document.getElementById('google-login-btn').onclick = async () => {
  const errEl = document.getElementById('auth-error');
  errEl.classList.add('hidden');
  try { await signInWithPopup(auth, googleProvider); }
  catch (err) {
    errEl.innerText = err.code === 'auth/unauthorized-domain'
      ? 'Domain belum diizinkan di Firebase Console > Authentication > Settings > Authorized domains.'
      : `Login Google gagal (${err.code}).`;
    errEl.classList.remove('hidden');
  }
};

// ===================================================
// 7. OPERASI TRANSAKSI & REVERSAL SALDO
// ===================================================
async function deleteTransaction(txId) {
  const idx = state.transactions.findIndex(t => t.id === txId);
  if (idx === -1) return;
  const tx = state.transactions[idx];
  const src = state.wallets.find(w => w.id === tx.walletId);
  if (tx.type === 'transfer') {
    const dst = state.wallets.find(w => w.id === tx.targetWalletId);
    if (src) src.balance += tx.amount;
    if (dst) dst.balance -= tx.amount;
  } else if (src) {
    src.balance += tx.type === 'income' ? -tx.amount : tx.amount;
  }
  state.transactions.splice(idx, 1);
  await saveToFirestore();
  showToast('Transaksi dihapus & saldo dikembalikan.');
}

// ===================================================
// 8. NAVIGASI & RENDER VIEW
// ===================================================
function switchTab(tab) {
  state.currentTab = tab;
  const titles = { home: 'Beranda', history: 'Riwayat', wallets: 'Dompet & Rekening', settings: 'Akun' };
  document.getElementById('header-title').innerText = titles[tab] || 'DompetScan';
  ['home', 'history', 'wallets', 'settings'].forEach(t => {
    const el = document.getElementById(`nav-${t}`);
    if (el) el.className = `nav-btn flex flex-col items-center gap-1 p-2 ${t === tab ? 'text-indigo-600' : 'text-slate-400'}`;
  });
  render();
}

function render() {
  const main = document.getElementById('main-content');
  if (state.currentTab === 'home') main.innerHTML = renderHome();
  else if (state.currentTab === 'history') main.innerHTML = renderHistory();
  else if (state.currentTab === 'wallets') main.innerHTML = renderWallets();
  else if (state.currentTab === 'settings') main.innerHTML = renderSettings();
  lucide.createIcons();
}

function renderHome() {
  const totalBalance = state.wallets.reduce((s, w) => s + w.balance, 0);
  const totalIn = state.transactions.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalOut = state.transactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

  const limit = Number(state.spendingLimit) || 0;
  const limitPct = limit > 0 ? Math.min(100, Math.round((totalOut / limit) * 100)) : 0;
  const isOver = limit > 0 && totalOut >= limit;
  const isNear = limit > 0 && !isOver && limitPct >= 80;
  const barColor = isOver ? 'bg-rose-600' : (isNear ? 'bg-amber-500' : 'bg-emerald-500');

  const byCat = {};
  state.transactions.filter(t => t.type === 'expense').forEach(t => {
    byCat[t.category] = (byCat[t.category] || 0) + t.amount;
  });
  const catList = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

  return `
    <div class="space-y-5">
      <div class="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-5 rounded-3xl shadow-lg">
        <p class="text-xs text-slate-300">Total Kekayaan / Saldo</p>
        <h2 class="text-3xl font-extrabold mt-1">${formatRupiah(totalBalance)}</h2>
        <div class="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-white/10">
          <div>
            <p class="text-[10px] text-emerald-300">Total Pemasukan</p>
            <p class="text-sm font-bold">${formatRupiah(totalIn)}</p>
          </div>
          <div>
            <p class="text-[10px] text-rose-300">Total Pengeluaran</p>
            <p class="text-sm font-bold">${formatRupiah(totalOut)}</p>
          </div>
        </div>
      </div>

      <div class="bg-white p-4 rounded-2xl border ${isOver ? 'border-rose-200 bg-rose-50/40' : 'border-slate-100'} space-y-2.5">
        <div class="flex justify-between items-center">
          <h3 class="text-xs font-bold ${isOver ? 'text-rose-600' : 'text-slate-600'} uppercase tracking-wider">Ambang Batas Pengeluaran</h3>
          <button onclick="window.switchTab('settings')" class="text-[11px] font-semibold text-indigo-600">${limit > 0 ? 'Ubah' : 'Atur'}</button>
        </div>
        ${limit > 0 ? `
          <div class="flex justify-between text-xs">
            <span class="font-bold text-slate-800">${formatRupiah(totalOut)}</span>
            <span class="text-slate-500">dari ${formatRupiah(limit)} (${Math.round((totalOut / limit) * 100)}%)</span>
          </div>
          <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div class="h-full ${barColor} rounded-full transition-all" style="width: ${limitPct}%"></div>
          </div>
          ${isOver
            ? `<p class="text-[11px] font-bold text-rose-600">⚠ Pengeluaran Anda telah mencapai ambang batas!</p>`
            : isNear
              ? `<p class="text-[11px] font-semibold text-amber-600">⚠ Mendekati ambang batas pengeluaran.</p>`
              : `<p class="text-[11px] text-slate-400">Sisa batas aman: ${formatRupiah(limit - totalOut)}</p>`
          }
        ` : `<p class="text-xs text-slate-400">Belum diatur. Tetapkan batas agar Anda mendapat notifikasi saat pengeluaran berlebih.</p>`}
      </div>

      <div>
        <div class="flex justify-between items-center mb-2">
          <h3 class="text-xs font-bold text-slate-500 uppercase tracking-wider">Sumber Keuangan (${state.wallets.length})</h3>
          <button onclick="window.switchTab('wallets')" class="text-xs font-semibold text-indigo-600">Kelola</button>
        </div>
        ${state.wallets.length ? `
          <div class="flex gap-3 overflow-x-auto no-scrollbar pb-1">
            ${state.wallets.map(w => `
              <div class="min-w-[140px] bg-gradient-to-br ${w.color} text-white p-3.5 rounded-2xl shrink-0">
                <p class="text-[10px] opacity-80">${w.type}</p>
                <p class="text-xs font-bold mt-0.5">${w.name}</p>
                <p class="text-sm font-extrabold mt-3">${formatRupiah(w.balance)}</p>
              </div>
            `).join('')}
          </div>
        ` : `<div class="bg-white border border-dashed border-slate-300 rounded-2xl p-4 text-center space-y-2">
          <p class="text-xs text-slate-500">Belum ada sumber keuangan yang didaftarkan.</p>
          <button onclick="window.switchTab('wallets')" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">+ Tambah Dompet / Bank</button>
        </div>`}
      </div>

      ${catList.length ? `
      <div class="bg-white p-4 rounded-2xl border border-slate-100 space-y-2.5">
        <h3 class="text-xs font-bold text-slate-500 uppercase tracking-wider">Pengeluaran per Kategori</h3>
        ${catList.map(([cat, amt]) => {
          const pct = totalOut ? Math.round((amt / totalOut) * 100) : 0;
          return `
            <div>
              <div class="flex justify-between text-xs mb-1">
                <span class="font-semibold text-slate-700">${cat}</span>
                <span class="text-slate-500">${formatRupiah(amt)} (${pct}%)</span>
              </div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full bg-indigo-600 rounded-full" style="width: ${pct}%"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>` : ''}
    </div>
  `;
}

function renderHistory() {
  const filters = [
    { id: 'all', label: 'Semua' }, { id: 'expense', label: 'Keluar' },
    { id: 'income', label: 'Masuk' }, { id: 'transfer', label: 'Transfer' }
  ];
  const list = state.transactions.filter(t => state.historyFilter === 'all' || t.type === state.historyFilter);
  return `
    <div class="space-y-4">
      <div class="flex gap-2 overflow-x-auto no-scrollbar">
        ${filters.map(f => `<button onclick="window.setFilter('${f.id}')" class="px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 ${state.historyFilter === f.id ? 'bg-indigo-600 text-white' : 'bg-white text-slate-500 border border-slate-200'}">${f.label}</button>`).join('')}
      </div>
      <div class="space-y-2.5">
        ${list.length ? list.map(tx => {
          const src = state.wallets.find(w => w.id === tx.walletId);
          const dst = state.wallets.find(w => w.id === tx.targetWalletId);
          const isIn = tx.type === 'income';
          const isTrf = tx.type === 'transfer';
          return `
            <div class="bg-white p-3.5 rounded-2xl border border-slate-100 flex items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-sm font-bold text-slate-800 truncate">${tx.title}</p>
                <p class="text-[11px] text-slate-400">${isTrf ? `${src?.name || '?'} → ${dst?.name || '?'}` : `${src?.name || '?'} • ${tx.category}`} • ${tx.date}</p>
              </div>
              <div class="text-right shrink-0">
                <p class="text-sm font-extrabold ${isTrf ? 'text-indigo-600' : (isIn ? 'text-emerald-600' : 'text-slate-800')}">${isTrf ? '' : (isIn ? '+' : '-')}${formatRupiah(tx.amount)}</p>
                <button onclick="window.deleteTx(${tx.id})" class="text-[10px] font-bold text-rose-500 mt-0.5">Hapus</button>
              </div>
            </div>
          `;
        }).join('') : '<p class="text-center text-xs text-slate-400 py-8">Belum ada riwayat transaksi.</p>'}
      </div>
    </div>
  `;
}

function renderWallets() {
  return `
    <div class="space-y-4">
      <div class="bg-white p-4 rounded-2xl border border-slate-100 space-y-2.5">
        <p class="text-xs font-bold text-slate-500 uppercase">Tambah Sumber Keuangan</p>
        <input id="new-wallet-name" type="text" placeholder="Nama (misal: BCA, GoPay, Tunai, SeaBank)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs" />
        <div class="grid grid-cols-2 gap-2">
          <select id="new-wallet-type" class="px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white">
            <option value="M-Banking">M-Banking</option>
            <option value="E-Wallet">E-Wallet</option>
            <option value="Bank Digital">Bank Digital</option>
            <option value="Tunai">Tunai</option>
          </select>
          <input id="new-wallet-balance" type="number" placeholder="Saldo saat ini (Rp)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs" />
        </div>
        <button onclick="window.addUserWallet()" class="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold">+ Tambah Sumber Keuangan</button>
      </div>
      <div class="bg-white p-4 rounded-2xl border border-slate-100 space-y-2.5">
        <p class="text-xs font-bold text-slate-500 uppercase">Daftar Terhubung (${state.wallets.length})</p>
        ${state.wallets.length ? state.wallets.map(w => `
          <div class="flex justify-between items-center py-2 border-b border-slate-50 last:border-0">
            <div>
              <p class="text-sm font-semibold text-slate-700">${w.name}</p>
              <p class="text-[11px] text-slate-400">${w.type} • ${formatRupiah(w.balance)}</p>
            </div>
            <button onclick="window.removeUserWallet('${w.id}')" class="text-[11px] font-bold text-rose-500">Hapus</button>
          </div>
        `).join('') : '<p class="text-xs text-slate-400 text-center py-2">Belum ada sumber keuangan.</p>'}
      </div>
    </div>
  `;
}

function renderSettings() {
  const name = currentUser?.displayName || 'Pengguna';
  const notifSupported = "Notification" in window;
  const notifStatus = notifSupported ? Notification.permission : 'unsupported';

  return `
    <div class="space-y-4">
      <div class="bg-white p-5 rounded-2xl border border-slate-100 flex items-center gap-3.5">
        <div class="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center font-extrabold text-lg">${name.charAt(0).toUpperCase()}</div>
        <div class="min-w-0">
          <p class="text-sm font-bold text-slate-800 truncate">${name}</p>
          <p class="text-xs text-slate-400 truncate">${currentUser?.email || '-'}</p>
        </div>
      </div>

      <div class="bg-white p-4 rounded-2xl border border-slate-100 space-y-3">
        <div>
          <p class="text-xs font-bold text-slate-600 uppercase tracking-wider">Ambang Batas Pengeluaran</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Isi 0 untuk menonaktifkan batas. Notifikasi muncul saat mencapai 80% & 100%.</p>
        </div>
        <input id="spending-limit-input" type="number" min="0" value="${state.spendingLimit || ''}" placeholder="Contoh: 2000000" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-indigo-500" />
        <button onclick="window.saveSpendingLimit()" class="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition">Simpan Ambang Batas</button>
        ${notifSupported && notifStatus !== 'granted' ? `
          <button onclick="window.requestNotifPermission()" class="w-full py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200">
            Aktifkan Notifikasi HP
          </button>
        ` : notifStatus === 'granted' ? `
          <p class="text-[11px] text-emerald-600 font-semibold text-center">✓ Notifikasi HP Aktif</p>
        ` : ''}
      </div>

      <button onclick="window.logoutUser()" class="w-full py-3 rounded-xl bg-rose-50 text-rose-600 font-bold text-xs border border-rose-100">Keluar dari Akun</button>
    </div>
  `;
}

// ===================================================
// 9. MODAL TRANSAKSI & EXPOSE KE WINDOW
// ===================================================
function setManualType(type) {
  state.manualType = type;
  ['expense', 'income', 'transfer'].forEach(t => {
    const active = t === type;
    const style = t === 'expense' ? 'bg-rose-50 text-rose-600 border-rose-200'
      : t === 'income' ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
      : 'bg-indigo-50 text-indigo-600 border-indigo-200';
    document.getElementById(`btn-type-${t}`).className = `py-2 rounded-xl text-xs font-bold border ${active ? style : 'bg-slate-50 text-slate-500 border-slate-200'}`;
  });
  document.getElementById('manual-category').classList.toggle('hidden', type === 'transfer');
  document.getElementById('manual-target-wallet').classList.toggle('hidden', type !== 'transfer');
}

document.getElementById('btn-type-expense').onclick = () => setManualType('expense');
document.getElementById('btn-type-income').onclick = () => setManualType('income');
document.getElementById('btn-type-transfer').onclick = () => setManualType('transfer');

document.getElementById('btn-open-manual').onclick = () => {
  if (!state.wallets.length) {
    showToast('Tambahkan dompet dulu di menu Dompet.');
    return switchTab('wallets');
  }
  const opts = state.wallets.map(w => `<option value="${w.id}">${w.name}</option>`).join('');
  document.getElementById('manual-wallet').innerHTML = opts;
  document.getElementById('manual-target-wallet').innerHTML = opts;
  document.getElementById('manual-modal').classList.remove('hidden');
};
document.getElementById('btn-close-manual').onclick = () => document.getElementById('manual-modal').classList.add('hidden');

document.getElementById('btn-save-manual').onclick = async () => {
  const title = document.getElementById('manual-title').value.trim();
  const amount = parseInt(document.getElementById('manual-amount').value, 10) || 0;
  const walletId = document.getElementById('manual-wallet').value;
  const targetWalletId = document.getElementById('manual-target-wallet').value;
  const category = document.getElementById('manual-category').value;

  if (!title || !amount) return showToast('Lengkapi keterangan dan nominal.');
  const src = state.wallets.find(w => w.id === walletId);
  if (state.manualType === 'transfer') {
    if (walletId === targetWalletId) return showToast('Dompet asal dan tujuan tidak boleh sama.');
    const dst = state.wallets.find(w => w.id === targetWalletId);
    if (src) src.balance -= amount;
    if (dst) dst.balance += amount;
  } else if (src) {
    src.balance += state.manualType === 'income' ? amount : -amount;
  }

  state.transactions.unshift({
    id: Date.now(), title, amount, type: state.manualType, walletId, targetWalletId,
    category: state.manualType === 'transfer' ? 'Transfer' : category,
    date: new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })
  });
  await saveToFirestore();
  document.getElementById('manual-modal').classList.add('hidden');
  document.getElementById('manual-title').value = '';
  document.getElementById('manual-amount').value = '';

  if (state.manualType === 'expense') {
    const prevTotal = state.transactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0) - amount;
    const limit = Number(state.spendingLimit) || 0;
    if (limit > 0 && (prevTotal + amount >= limit || Math.round(((prevTotal + amount) / limit) * 100) >= 80)) {
      checkSpendingLimit();
    } else {
      showToast('Transaksi disimpan!');
    }
  } else {
    showToast('Transaksi disimpan!');
  }
};

document.querySelectorAll('.nav-btn').forEach(btn => btn.onclick = () => switchTab(btn.dataset.tab));
window.switchTab = switchTab;
window.deleteTx = deleteTransaction;
window.setFilter = (f) => { state.historyFilter = f; render(); };
window.logoutUser = async () => { await signOut(auth); };
window.saveSpendingLimit = async () => {
  const val = parseInt(document.getElementById('spending-limit-input').value, 10) || 0;
  state.spendingLimit = Math.max(0, val);
  await saveToFirestore();
  if (state.spendingLimit > 0) {
    showToast(`Ambang batas diatur ke ${formatRupiah(state.spendingLimit)}.`);
    checkSpendingLimit();
  } else {
    showToast('Ambang batas pengeluaran dinonaktifkan.');
  }
};
window.requestNotifPermission = async () => {
  if (!("Notification" in window)) return showToast('Browser tidak mendukung notifikasi.');
  const res = await Notification.requestPermission();
  if (res === 'granted') {
    showToast('Notifikasi HP berhasil diaktifkan!');
    render();
  } else {
    showToast('Izin notifikasi ditolak.', true);
  }
};
window.addUserWallet = async () => {
  const name = document.getElementById('new-wallet-name').value.trim();
  const type = document.getElementById('new-wallet-type').value;
  const balance = parseInt(document.getElementById('new-wallet-balance').value, 10) || 0;
  if (!name) return showToast('Masukkan nama sumber keuangan.');
  const colorMap = {
    'M-Banking': 'from-blue-800 to-slate-900',
    'E-Wallet': 'from-sky-500 to-indigo-600',
    'Bank Digital': 'from-emerald-600 to-teal-700',
    'Tunai': 'from-amber-500 to-orange-600'
  };
  state.wallets.push({ id: name.toLowerCase().replace(/[^a-z0-9]/g, '') + '_' + Date.now(), name, type, balance, color: colorMap[type] });
  await saveToFirestore();
  showToast(`${name} ditambahkan!`);
};
window.removeUserWallet = async (id) => {
  state.wallets = state.wallets.filter(w => w.id !== id);
  await saveToFirestore();
  showToast('Sumber keuangan dihapus.');
};
