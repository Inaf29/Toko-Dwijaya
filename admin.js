/* ==========================================================================
   DwiJaya Admin CRUD via GitHub Contents API (Vanilla ES6+)
   - GET data/products.json + SHA from GitHub REST API
   - PUT updated Base64 JSON with latest SHA & automatic commit message
   - Offline Export / Import JSON fallback
   ========================================================================== */

const GH_CONFIG_KEY = 'dwijaya_gh_config_v1';
const ADMIN_PIN_KEY = 'dwijaya_admin_pin_v1';
const ADMIN_AUTH_SESSION = 'dwijaya_admin_unlocked';
const FILE_PATH = 'data/products.json';

let dbData = {
  store: {},
  banners: [],
  categories: [],
  products: []
};

let currentFileSha = null;

function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2800);
}

function formatRupiah(amount) {
  return 'Rp ' + (Number(amount) || 0).toLocaleString('id-ID');
}

// UTF-8 Safe Base64 Encode & Decode
function encodeJsonToBase64(obj) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj, null, 2))));
}

function decodeBase64ToJson(b64String) {
  const clean = b64String.replace(/\s/g, '');
  return JSON.parse(decodeURIComponent(escape(atob(clean))));
}

function getGithubConfig() {
  try {
    const raw = localStorage.getItem(GH_CONFIG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveGithubConfig(cfg) {
  localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(cfg));
}

function updateConnectionStatus(connected, text) {
  const pill = document.getElementById('githubStatusPill');
  if (!pill) return;
  pill.classList.toggle('connected', connected);
  pill.textContent = text;
}

/* ==========================================================================
   PIN Lock & Unlock
   ========================================================================== */
function initPinGate() {
  const pinScreen = document.getElementById('pinScreen');
  const dashboard = document.getElementById('adminDashboard');
  const savedPin = localStorage.getItem(ADMIN_PIN_KEY) || '123456';

  if (sessionStorage.getItem(ADMIN_AUTH_SESSION) === 'true') {
    pinScreen.classList.add('hidden');
    dashboard.classList.remove('hidden');
    bootAdminPanel();
    return;
  }

  document.getElementById('pinLoginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const entered = document.getElementById('pinInput').value.trim();
    if (entered === savedPin) {
      sessionStorage.setItem(ADMIN_AUTH_SESSION, 'true');
      pinScreen.classList.add('hidden');
      dashboard.classList.remove('hidden');
      bootAdminPanel();
    } else {
      showToast('PIN salah! Default PIN adalah 123456');
      document.getElementById('pinInput').value = '';
    }
  });
}

/* ==========================================================================
   GitHub Contents API (GET & PUT)
   ========================================================================== */
async function loadDataFromGitHubOrLocal() {
  const cfg = getGithubConfig();

  if (cfg && cfg.owner && cfg.repo && cfg.token) {
    updateConnectionStatus(false, 'Memuat data dari GitHub...');
    const branch = cfg.branch || 'main';
    const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${FILE_PATH}?ref=${encodeURIComponent(branch)}&t=${Date.now()}`;

    try {
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: 'application/vnd.github+json'
        }
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || `GitHub HTTP ${res.status}`);
      }

      const payload = await res.json();
      currentFileSha = payload.sha;
      dbData = decodeBase64ToJson(payload.content);
      updateConnectionStatus(true, `Terhubung: ${cfg.owner}/${cfg.repo} (${branch})`);
      showToast('Database berhasil dimuat dari GitHub!');
      return;
    } catch (err) {
      console.error('GitHub GET error:', err);
      updateConnectionStatus(false, `Gagal koneksi GitHub: ${err.message}`);
      showToast(`Error GitHub: ${err.message}`);
    }
  }

  // Fallback: muat dari file lokal ./data/products.json
  try {
    const localRes = await fetch('./data/products.json?t=' + Date.now());
    if (localRes.ok) {
      dbData = await localRes.json();
    }
  } catch (err) {
    console.warn('Fallback lokal gagal:', err);
  }
}

async function commitToGitHub(commitMessage = 'Update katalog produk DwiJaya') {
  const cfg = getGithubConfig();
  if (!cfg || !cfg.owner || !cfg.repo || !cfg.token) {
    showToast('Perubahan disimpan di memori sesi. Isi kredensial GitHub API atau Export JSON.');
    return false;
  }

  const branch = cfg.branch || 'main';
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${FILE_PATH}`;

  try {
    // Jika belum memiliki SHA terbaru, ambil terlebih dahulu
    if (!currentFileSha) {
      const getRes = await fetch(`${url}?ref=${encodeURIComponent(branch)}&t=${Date.now()}`, {
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: 'application/vnd.github+json'
        }
      });
      if (getRes.ok) {
        const existing = await getRes.json();
        currentFileSha = existing.sha;
      }
    }

    const bodyPayload = {
      message: commitMessage,
      content: encodeJsonToBase64(dbData),
      branch: branch
    };

    if (currentFileSha) {
      bodyPayload.sha = currentFileSha;
    }

    const putRes = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(bodyPayload)
    });

    if (!putRes.ok) {
      const errData = await putRes.json().catch(() => ({}));
      throw new Error(errData.message || `HTTP ${putRes.status}`);
    }

    const result = await putRes.json();
    currentFileSha = result.content.sha;
    updateConnectionStatus(true, `Tersinkron: ${cfg.owner}/${cfg.repo} (${branch})`);
    showToast('Berhasil di-commit ke GitHub! Perubahan live dalam ~30 detik.');
    return true;
  } catch (err) {
    console.error('GitHub PUT error:', err);
    showToast(`Gagal push ke GitHub: ${err.message}`);
    return false;
  }
}

/* ==========================================================================
   Render Admin UI
   ========================================================================== */
async function bootAdminPanel() {
  fillGithubConfigForm();
  await loadDataFromGitHubOrLocal();
  populateCategorySelect();
  populateStoreSettingsForm();
  renderAdminProductsTable();
  bindAdminEvents();

  if (window.lucide) window.lucide.createIcons();
}

function fillGithubConfigForm() {
  const cfg = getGithubConfig();
  if (!cfg) return;
  document.getElementById('ghOwner').value = cfg.owner || '';
  document.getElementById('ghRepo').value = cfg.repo || '';
  document.getElementById('ghBranch').value = cfg.branch || 'main';
  document.getElementById('ghToken').value = cfg.token || '';
}

function populateCategorySelect() {
  const select = document.getElementById('prodCategory');
  const categories = dbData.categories || [];
  select.innerHTML = categories
    .map((c) => `<option value="${c.name}">${c.name}</option>`)
    .join('');
}

function populateStoreSettingsForm() {
  const s = dbData.store || {};
  document.getElementById('setStoreName').value = s.name || 'DwiJaya';
  document.getElementById('setWhatsapp').value = s.whatsapp || '';
  document.getElementById('setWhatsappDisplay').value = s.whatsappDisplay || '';
  document.getElementById('setHours').value = s.hours || '';
  document.getElementById('setDeliveryInfo').value = s.deliveryInfo || '';
  document.getElementById('setAddress').value = s.address || '';
  document.getElementById('setMidBannerTitle').value = s.promoBannerTitle || '';
  document.getElementById('setMidBannerSub').value = s.promoBannerSubtitle || '';
  document.getElementById('setCountdownHours').value = s.promoCountdownHours || 8;
}

function renderAdminProductsTable() {
  const tbody = document.getElementById('adminProductsBody');
  const countEl = document.getElementById('adminProductCount');
  const query = (document.getElementById('adminSearchProduct').value || '').toLowerCase().trim();

  let list = dbData.products || [];
  if (query) {
    list = list.filter(
      (p) => p.name.toLowerCase().includes(query) || p.category.toLowerCase().includes(query)
    );
  }

  countEl.textContent = list.length;

  tbody.innerHTML = list
    .map((p) => {
      const isAvail = p.stock !== 'habis';
      const hasPromo = p.originalPrice && p.originalPrice > p.price;
      return `
        <tr>
          <td>
            <div style="font-weight:700;">${p.name}</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">${p.unit || '-'}</div>
          </td>
          <td>${p.category}</td>
          <td class="tabular">
            <div style="font-weight:700;color:var(--primary-dark);">${formatRupiah(p.price)}</div>
            ${hasPromo ? `<div style="font-size:0.75rem;text-decoration:line-through;color:var(--text-muted);">${formatRupiah(p.originalPrice)}</div>` : ''}
          </td>
          <td>
            <button type="button" class="btn-sm ${isAvail ? 'success' : 'danger'}" data-toggle-stock="${p.id}">
              ${isAvail ? 'Tersedia' : 'Habis'}
            </button>
          </td>
          <td>${hasPromo || p.isTopSaver ? '<span class="badge-discount">Promo</span>' : '-'}</td>
          <td>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn-sm" data-edit-id="${p.id}">Edit</button>
              <button type="button" class="btn-sm danger" data-delete-id="${p.id}">Hapus</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function resetProductForm() {
  document.getElementById('productForm').reset();
  document.getElementById('prodId').value = '';
  document.getElementById('productFormTitle').textContent = 'Tambah Produk Baru';
  document.getElementById('btnCancelEdit').classList.add('hidden');
}

/* ==========================================================================
   Event Handlers
   ========================================================================== */
function bindAdminEvents() {
  // Tab Navigation
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');

      const targetId = btn.dataset.tab;
      ['tabProducts', 'tabStoreSettings', 'tabGithubConfig'].forEach((id) => {
        document.getElementById(id).classList.toggle('hidden', id !== targetId);
      });
    });
  });

  // Kunci Admin
  document.getElementById('btnLockAdmin').addEventListener('click', () => {
    sessionStorage.removeItem(ADMIN_AUTH_SESSION);
    location.reload();
  });

  // Search Produk di Tabel
  document.getElementById('adminSearchProduct').addEventListener('input', renderAdminProductsTable);

  // Create / Update Produk
  document.getElementById('productForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('prodId').value;
    const name = document.getElementById('prodName').value.trim();
    const category = document.getElementById('prodCategory').value;
    const unit = document.getElementById('prodUnit').value.trim();
    const price = Number(document.getElementById('prodPrice').value);
    const origRaw = document.getElementById('prodOriginalPrice').value;
    const originalPrice = origRaw && Number(origRaw) > price ? Number(origRaw) : null;
    const stock = document.getElementById('prodStock').value;
    const image =
      document.getElementById('prodImage').value.trim() ||
      `https://placehold.co/320x320/F4F5F0/2E7D32?text=${encodeURIComponent(name.slice(0, 18))}`;
    const isTopSaver = document.getElementById('prodTopSaver').checked;

    if (id) {
      const idx = dbData.products.findIndex((p) => p.id === id);
      if (idx !== -1) {
        dbData.products[idx] = {
          ...dbData.products[idx],
          name,
          category,
          unit,
          price,
          originalPrice,
          stock,
          image,
          isTopSaver
        };
      }
      resetProductForm();
      renderAdminProductsTable();
      await commitToGitHub(`Update produk: ${name}`);
    } else {
      const newProd = {
        id: 'prod-' + Date.now(),
        name,
        category,
        unit,
        price,
        originalPrice,
        rating: 4.9,
        stock,
        isTopSaver,
        image
      };
      dbData.products.unshift(newProd);
      resetProductForm();
      renderAdminProductsTable();
      await commitToGitHub(`Tambah produk baru: ${name}`);
    }
  });

  document.getElementById('btnCancelEdit').addEventListener('click', resetProductForm);

  // Edit, Delete, Toggle Stock di Tabel
  document.getElementById('adminProductsBody').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit-id]');
    if (editBtn) {
      const prod = dbData.products.find((p) => p.id === editBtn.dataset.editId);
      if (!prod) return;
      document.getElementById('prodId').value = prod.id;
      document.getElementById('prodName').value = prod.name;
      document.getElementById('prodCategory').value = prod.category;
      document.getElementById('prodUnit').value = prod.unit || '';
      document.getElementById('prodPrice').value = prod.price;
      document.getElementById('prodOriginalPrice').value = prod.originalPrice || '';
      document.getElementById('prodStock').value = prod.stock || 'tersedia';
      document.getElementById('prodImage').value = prod.image || '';
      document.getElementById('prodTopSaver').checked = Boolean(prod.isTopSaver);

      document.getElementById('productFormTitle').textContent = `Edit Produk: ${prod.name}`;
      document.getElementById('btnCancelEdit').classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const delBtn = e.target.closest('[data-delete-id]');
    if (delBtn) {
      const prod = dbData.products.find((p) => p.id === delBtn.dataset.deleteId);
      if (!prod) return;
      if (!confirm(`Hapus produk "${prod.name}" dari katalog?`)) return;
      dbData.products = dbData.products.filter((p) => p.id !== prod.id);
      renderAdminProductsTable();
      await commitToGitHub(`Hapus produk: ${prod.name}`);
      return;
    }

    const stockBtn = e.target.closest('[data-toggle-stock]');
    if (stockBtn) {
      const prod = dbData.products.find((p) => p.id === stockBtn.dataset.toggleStock);
      if (!prod) return;
      prod.stock = prod.stock === 'habis' ? 'tersedia' : 'habis';
      renderAdminProductsTable();
      await commitToGitHub(`Ubah stok ${prod.name} menjadi ${prod.stock}`);
    }
  });

  // Simpan Pengaturan Toko
  document.getElementById('storeSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    dbData.store = {
      ...dbData.store,
      name: document.getElementById('setStoreName').value.trim(),
      whatsapp: document.getElementById('setWhatsapp').value.replace(/\D/g, ''),
      whatsappDisplay: document.getElementById('setWhatsappDisplay').value.trim(),
      hours: document.getElementById('setHours').value.trim(),
      deliveryInfo: document.getElementById('setDeliveryInfo').value.trim(),
      address: document.getElementById('setAddress').value.trim(),
      promoBannerTitle: document.getElementById('setMidBannerTitle').value.trim(),
      promoBannerSubtitle: document.getElementById('setMidBannerSub').value.trim(),
      promoCountdownHours: Number(document.getElementById('setCountdownHours').value) || 8
    };
    await commitToGitHub('Update pengaturan toko & banner promo DwiJaya');
  });

  // Simpan Konfigurasi GitHub API
  document.getElementById('githubConfigForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cfg = {
      owner: document.getElementById('ghOwner').value.trim(),
      repo: document.getElementById('ghRepo').value.trim(),
      branch: document.getElementById('ghBranch').value.trim() || 'main',
      token: document.getElementById('ghToken').value.trim()
    };
    saveGithubConfig(cfg);
    await loadDataFromGitHubOrLocal();
    populateCategorySelect();
    populateStoreSettingsForm();
    renderAdminProductsTable();
  });

  document.getElementById('btnClearGithubConfig').addEventListener('click', () => {
    localStorage.removeItem(GH_CONFIG_KEY);
    currentFileSha = null;
    document.getElementById('githubConfigForm').reset();
    document.getElementById('ghBranch').value = 'main';
    updateConnectionStatus(false, 'Kredensial dihapus dari browser');
    showToast('Kredensial GitHub dihapus dari localStorage.');
  });

  // Export JSON
  document.getElementById('btnExportJson').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(dbData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'products.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('File products.json berhasil diunduh!');
  });

  // Import JSON
  document.getElementById('inputImportJson').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!parsed.products || !Array.isArray(parsed.products)) {
          throw new Error('Format JSON tidak valid (array products tidak ditemukan).');
        }
        dbData = parsed;
        populateCategorySelect();
        populateStoreSettingsForm();
        renderAdminProductsTable();
        showToast('Data JSON berhasil diimpor! Klik "Push Perubahan ke GitHub" untuk menyimpan online.');
      } catch (err) {
        showToast('Gagal membaca file JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
  });

  // Force Push ke GitHub
  document.getElementById('btnForcePushGithub').addEventListener('click', () => {
    commitToGitHub('Sinkronisasi penuh database DwiJaya');
  });

  // Ubah PIN Admin
  document.getElementById('changePinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const newPin = document.getElementById('newPinInput').value.trim();
    if (newPin.length >= 4) {
      localStorage.setItem(ADMIN_PIN_KEY, newPin);
      document.getElementById('newPinInput').value = '';
      showToast('PIN Admin berhasil diperbarui di browser ini!');
    }
  });
}

document.addEventListener('DOMContentLoaded', initPinGate);