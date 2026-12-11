/* ==========================================================================
   DwiJaya Admin Panel Logic (Supabase Auth + Realtime Database CRUD)
   ========================================================================== */

let adminState = {
  categories: [],
  products: [],
  store: null,
  orders: [],
  subscribers: [],
  searchQuery: ''
};

function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2600);
}

function formatRupiah(amount) {
  const num = Number(amount) || 0;
  return 'Rp ' + num.toLocaleString('id-ID');
}

function formatDateID(isoString) {
  if (!isoString) return '-';
  return new Date(isoString).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/* ==========================================================================
   Autentikasi Supabase
   ========================================================================== */
async function initAdmin() {
  if (!window.sb) {
    showToast('Supabase client gagal dimuat.');
    return;
  }

  bindAdminEvents();

  const { data: { session } } = await window.sb.auth.getSession();
  if (session) {
    showDashboard(session.user);
  } else {
    showLogin();
  }

  if (window.lucide) window.lucide.createIcons();
}

function showLogin() {
  document.getElementById('authScreen').classList.remove('hidden');
  document.getElementById('adminDashboard').classList.add('hidden');
}

async function showDashboard(user) {
  document.getElementById('authScreen').classList.add('hidden');
  document.getElementById('adminDashboard').classList.remove('hidden');
  document.getElementById('adminUserEmail').textContent = user?.email || '';
  await loadAllAdminData();
  if (window.lucide) window.lucide.createIcons();
}

/* ==========================================================================
   Memuat Seluruh Data dari Supabase
   ========================================================================== */
async function loadAllAdminData() {
  const pill = document.getElementById('dbStatusPill');
  try {
    const [catRes, prodRes, storeRes, orderRes, subRes] = await Promise.all([
      window.sb.from('kategori').select('*').order('urutan', { ascending: true }),
      window.sb.from('produk').select('*').order('created_at', { ascending: false }),
      window.sb.from('pengaturan_toko').select('*').eq('id', 1).maybeSingle(),
      window.sb.from('pesanan').select('*').order('created_at', { ascending: false }).limit(50),
      window.sb.from('pelanggan_promo').select('*').order('created_at', { ascending: false })
    ]);

    if (catRes.error) throw catRes.error;
    if (prodRes.error) throw prodRes.error;
    if (storeRes.error) throw storeRes.error;

    adminState.categories = catRes.data || [];
    adminState.products = prodRes.data || [];
    adminState.store = storeRes.data || null;
    adminState.orders = orderRes.data || [];
    adminState.subscribers = subRes.data || [];

    pill.textContent = 'Terhubung ke Supabase';
    pill.classList.add('connected');

    renderCategoryOptions();
    renderProductsTable();
    populateStoreSettingsForm();
    renderOrdersTable();
    renderSubscribersTable();
  } catch (err) {
    console.error('Error memuat data admin:', err);
    pill.textContent = 'Gagal Koneksi Supabase';
    pill.classList.remove('connected');
    showToast('Gagal memuat data dari Supabase: ' + err.message);
  }
}

/* ==========================================================================
   Tab 1: Kelola Produk
   ========================================================================== */
function renderCategoryOptions() {
  const select = document.getElementById('prodCategory');
  select.innerHTML = adminState.categories
    .map((c) => `<option value="${c.name}">${c.name}</option>`)
    .join('');
}

function renderProductsTable() {
  const tbody = document.getElementById('adminProductsBody');
  const countEl = document.getElementById('adminProductCount');
  const q = adminState.searchQuery.toLowerCase().trim();

  const filtered = adminState.products.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      (p.unit && p.unit.toLowerCase().includes(q))
  );

  countEl.textContent = filtered.length;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Tidak ada produk ditemukan.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((p) => {
      const isOut = p.stock === 'habis';
      return `
        <tr>
          <td>
            <div style="font-weight:700;color:var(--text-main);">${p.name}</div>
            <div style="font-size:0.78rem;color:var(--text-muted);">${p.unit || '-'}</div>
          </td>
          <td>${p.category}</td>
          <td class="tabular">
            <div style="font-weight:700;color:var(--primary-dark);">${formatRupiah(p.price)}</div>
            ${p.original_price ? `<div style="font-size:0.75rem;text-decoration:line-through;color:var(--text-muted);">${formatRupiah(p.original_price)}</div>` : ''}
          </td>
          <td>
            <span class="status-pill ${isOut ? '' : 'connected'}" style="${isOut ? 'background:var(--coral-soft);color:var(--coral);' : ''}">
              ${isOut ? 'Habis' : 'Tersedia'}
            </span>
          </td>
          <td>${p.is_top_saver ? '★ Promo Utama' : '-'}</td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn-sm" data-edit-prod="${p.id}">Edit</button>
              <button type="button" class="btn-sm danger" data-del-prod="${p.id}">Hapus</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function startEditProduct(id) {
  const prod = adminState.products.find((p) => p.id === id);
  if (!prod) return;

  document.getElementById('productFormTitle').textContent = `Edit Produk: ${prod.name}`;
  document.getElementById('prodId').value = prod.id;
  document.getElementById('prodName').value = prod.name;
  document.getElementById('prodCategory').value = prod.category;
  document.getElementById('prodUnit').value = prod.unit || '';
  document.getElementById('prodPrice').value = prod.price;
  document.getElementById('prodOriginalPrice').value = prod.original_price || '';
  document.getElementById('prodStock').value = prod.stock || 'tersedia';
  document.getElementById('prodImage').value = prod.image || '';
  document.getElementById('prodTopSaver').checked = Boolean(prod.is_top_saver);

  document.getElementById('btnCancelEdit').classList.remove('hidden');
  document.getElementById('productForm').scrollIntoView({ behavior: 'smooth' });
}

function resetProductForm() {
  document.getElementById('productFormTitle').textContent = 'Tambah Produk Baru';
  document.getElementById('productForm').reset();
  document.getElementById('prodId').value = '';
  document.getElementById('btnCancelEdit').classList.add('hidden');
}

async function handleSaveProduct(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveProduct');
  btn.disabled = true;

  const existingId = document.getElementById('prodId').value.trim();
  const origRaw = document.getElementById('prodOriginalPrice').value;
  const originalPrice = origRaw && Number(origRaw) > 0 ? Number(origRaw) : null;

  const payload = {
    name: document.getElementById('prodName').value.trim(),
    category: document.getElementById('prodCategory').value,
    unit: document.getElementById('prodUnit').value.trim(),
    price: Number(document.getElementById('prodPrice').value),
    original_price: originalPrice,
    stock: document.getElementById('prodStock').value,
    image: document.getElementById('prodImage').value.trim() || null,
    is_top_saver: document.getElementById('prodTopSaver').checked
  };

  try {
    if (existingId) {
      const { error } = await window.sb.from('produk').update(payload).eq('id', existingId);
      if (error) throw error;
      showToast('Produk berhasil diperbarui!');
    } else {
      payload.id = 'prod-' + Date.now();
      payload.rating = 4.9;
      const { error } = await window.sb.from('produk').insert([payload]);
      if (error) throw error;
      showToast('Produk baru berhasil ditambahkan!');
    }

    resetProductForm();
    await loadAllAdminData();
  } catch (err) {
    console.error('Gagal menyimpan produk:', err);
    showToast('Gagal menyimpan produk: ' + err.message);
  } finally {
    btn.disabled = false;
  }
}

async function handleDeleteProduct(id) {
  const prod = adminState.products.find((p) => p.id === id);
  if (!prod) return;
  if (!confirm(`Hapus produk "${prod.name}" dari katalog?`)) return;

  const { error } = await window.sb.from('produk').delete().eq('id', id);
  if (error) {
    showToast('Gagal menghapus produk: ' + error.message);
    return;
  }

  showToast('Produk dihapus.');
  await loadAllAdminData();
}

/* ==========================================================================
   Tab 2: Pengaturan Toko
   ========================================================================== */
function populateStoreSettingsForm() {
  const s = adminState.store;
  if (!s) return;

  document.getElementById('setStoreName').value = s.name || '';
  document.getElementById('setWhatsapp').value = s.whatsapp || '';
  document.getElementById('setWhatsappDisplay').value = s.whatsapp_display || '';
  document.getElementById('setHours').value = s.hours || '';
  document.getElementById('setDeliveryInfo').value = s.delivery_info || '';
  document.getElementById('setAddress').value = s.address || '';
  document.getElementById('setMidBannerTitle').value = s.promo_banner_title || '';
  document.getElementById('setMidBannerSub').value = s.promo_banner_subtitle || '';
  document.getElementById('setCountdownHours').value = s.promo_countdown_hours || 8;
}

async function handleSaveStoreSettings(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveSettings');
  btn.disabled = true;

  const payload = {
    name: document.getElementById('setStoreName').value.trim(),
    whatsapp: document.getElementById('setWhatsapp').value.replace(/\D/g, ''),
    whatsapp_display: document.getElementById('setWhatsappDisplay').value.trim(),
    hours: document.getElementById('setHours').value.trim(),
    delivery_info: document.getElementById('setDeliveryInfo').value.trim(),
    address: document.getElementById('setAddress').value.trim(),
    promo_banner_title: document.getElementById('setMidBannerTitle').value.trim(),
    promo_banner_subtitle: document.getElementById('setMidBannerSub').value.trim(),
    promo_countdown_hours: Number(document.getElementById('setCountdownHours').value) || 8,
    updated_at: new Date().toISOString()
  };

  try {
    const { error } = await window.sb.from('pengaturan_toko').update(payload).eq('id', 1);
    if (error) throw error;
    showToast('Pengaturan toko berhasil disimpan!');
    await loadAllAdminData();
  } catch (err) {
    showToast('Gagal menyimpan pengaturan: ' + err.message);
  } finally {
    btn.disabled = false;
  }
}

/* ==========================================================================
   Tab 3: Pesanan Checkout & Pelanggan Promo
   ========================================================================== */
function renderOrdersTable() {
  const tbody = document.getElementById('adminOrdersBody');
  document.getElementById('orderCount').textContent = adminState.orders.length;

  if (adminState.orders.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:24px;">Belum ada pesanan masuk dari website.</td></tr>`;
    return;
  }

  const statuses = ['Menunggu Konfirmasi', 'Diproses', 'Dikirim', 'Selesai', 'Dibatalkan'];

  tbody.innerHTML = adminState.orders
    .map((o) => {
      const itemsList = Array.isArray(o.items)
        ? o.items.map((it) => `${it.name} (${it.qty}x)`).join(', ')
        : '-';

      return `
        <tr>
          <td style="white-space:nowrap;font-size:0.8rem;">${formatDateID(o.created_at)}</td>
          <td>
            <div style="font-weight:700;">${o.nama_pemesan}</div>
            <div style="font-size:0.78rem;color:var(--text-secondary);">${o.alamat}</div>
            <div style="font-size:0.75rem;color:var(--primary-dark);font-weight:600;">${o.metode_pembayaran}</div>
            ${o.catatan ? `<div style="font-size:0.75rem;color:var(--text-muted);">Catatan: ${o.catatan}</div>` : ''}
          </td>
          <td style="font-size:0.82rem;max-width:260px;">${itemsList}</td>
          <td class="tabular" style="font-weight:700;white-space:nowrap;">${formatRupiah(o.total)}</td>
          <td>
            <select class="btn-sm" data-order-status="${o.id}">
              ${statuses.map((st) => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderSubscribersTable() {
  const tbody = document.getElementById('adminSubscribersBody');
  document.getElementById('subscriberCount').textContent = adminState.subscribers.length;

  if (adminState.subscribers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align:center;color:var(--text-muted);padding:24px;">Belum ada pelanggan yang mendaftar info promo.</td></tr>`;
    return;
  }

  tbody.innerHTML = adminState.subscribers
    .map(
      (sub) => `
      <tr>
        <td style="font-weight:700;">${sub.kontak}</td>
        <td>${formatDateID(sub.created_at)}</td>
        <td>
          <button type="button" class="btn-sm danger" data-del-sub="${sub.id}">Hapus</button>
        </td>
      </tr>
    `
    )
    .join('');
}

function handleExportBackup() {
  const backupData = {
    exportedAt: new Date().toISOString(),
    store: adminState.store,
    categories: adminState.categories,
    products: adminState.products
  };
  const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `backup-dwijaya-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('File backup JSON berhasil diunduh.');
}

/* ==========================================================================
   Event Listeners
   ========================================================================== */
function bindAdminEvents() {
  // Login Admin
  document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnLoginSubmit');
    const email = document.getElementById('adminEmail').value.trim();
    const password = document.getElementById('adminPassword').value;

    btn.disabled = true;
    btn.textContent = 'MEMERIKSA AKUN...';

    const { data, error } = await window.sb.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    btn.textContent = 'MASUK PANEL ADMIN';

    if (error) {
      showToast('Login gagal: ' + error.message);
      return;
    }

    showToast('Berhasil masuk sebagai Admin!');
    showDashboard(data.user);
  });

  // Logout Admin
  document.getElementById('btnLogoutAdmin').addEventListener('click', async () => {
    await window.sb.auth.signOut();
    showToast('Anda telah keluar dari panel admin.');
    showLogin();
  });

  // Tab Navigation
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');

      const targetId = btn.dataset.tab;
      ['tabProducts', 'tabStoreSettings', 'tabOrders'].forEach((id) => {
        document.getElementById(id).classList.toggle('hidden', id !== targetId);
      });
    });
  });

  // Form Produk
  document.getElementById('productForm').addEventListener('submit', handleSaveProduct);
  document.getElementById('btnCancelEdit').addEventListener('click', resetProductForm);

  // Pencarian Produk Admin
  document.getElementById('adminSearchProduct').addEventListener('input', (e) => {
    adminState.searchQuery = e.target.value;
    renderProductsTable();
  });

  // Delegasi klik tabel produk & subscriber
  document.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit-prod]');
    if (editBtn) {
      startEditProduct(editBtn.dataset.editProd);
      return;
    }

    const delProdBtn = e.target.closest('[data-del-prod]');
    if (delProdBtn) {
      handleDeleteProduct(delProdBtn.dataset.delProd);
      return;
    }

    const delSubBtn = e.target.closest('[data-del-sub]');
    if (delSubBtn) {
      const id = Number(delSubBtn.dataset.delSub);
      const { error } = await window.sb.from('pelanggan_promo').delete().eq('id', id);
      if (!error) {
        showToast('Kontak promo dihapus.');
        await loadAllAdminData();
      }
    }
  });

  // Perubahan status pesanan
  document.addEventListener('change', async (e) => {
    const statusSelect = e.target.closest('[data-order-status]');
    if (statusSelect) {
      const orderId = Number(statusSelect.dataset.orderStatus);
      const newStatus = statusSelect.value;
      const { error } = await window.sb.from('pesanan').update({ status: newStatus }).eq('id', orderId);
      if (error) {
        showToast('Gagal mengubah status: ' + error.message);
      } else {
        showToast(`Status pesanan #${orderId} diubah menjadi "${newStatus}"`);
      }
    }
  });

  // Form Pengaturan Toko
  document.getElementById('storeSettingsForm').addEventListener('submit', handleSaveStoreSettings);

  // Export Backup JSON
  document.getElementById('btnExportJson').addEventListener('click', handleExportBackup);
}

document.addEventListener('DOMContentLoaded', initAdmin);