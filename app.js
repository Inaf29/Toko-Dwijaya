/* ==========================================================================
   DwiJaya Storefront Logic (Vanilla ES6+ + Supabase Realtime DB)
   - Parallel Supabase Fetch (Store, Banners, Categories, Products)
   - Instant Search, Category & Promo Filtering
   - LocalStorage Cart & Wishlist
   - Supabase Order Logging + WhatsApp Order Formatter
   ========================================================================== */

const STORAGE_CART_KEY = 'dwijaya_cart_v1';
const STORAGE_WISHLIST_KEY = 'dwijaya_wishlist_v1';

let appData = {
  store: {
    name: 'DwiJaya',
    whatsapp: '6281332041231',
    whatsappDisplay: '+62 813-3204-1231',
    hours: 'Buka Setiap Hari 07.00 – 21.00 WIB',
    deliveryInfo: 'Gratis ongkir area sekitar Toko DwiJaya & sekitarnya',
    address: 'Jl. Raya Pasar Lama No. 45, Kec. Sukamaju',
    promoBannerTitle: 'PERLENGKAPAN RUMAH TANGGA',
    promoBannerSubtitle: 'Sabun, Deterjen & Kebersihan Diskon s/d 30%',
    promoBannerCategory: 'Sabun & Deterjen',
    promoCountdownHours: 8
  },
  banners: [],
  categories: [],
  products: []
};

let state = {
  selectedCategories: [],
  onlyPromo: false,
  searchQuery: '',
  sortBy: 'default',
  currentBannerIdx: 0,
  cart: loadFromStorage(STORAGE_CART_KEY, []),
  wishlist: loadFromStorage(STORAGE_WISHLIST_KEY, [])
};

function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveToStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('Gagal menyimpan ke localStorage:', err);
  }
}

function formatRupiah(amount) {
  const num = Number(amount) || 0;
  return 'Rp ' + num.toLocaleString('id-ID');
}

function calcDiscountPercent(price, originalPrice) {
  if (!originalPrice || originalPrice <= price) return 0;
  return Math.round(((originalPrice - price) / originalPrice) * 100);
}

function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2400);
}

function getFallbackSvgDataUri(label) {
  const safeLabel = (label || 'Produk DwiJaya').slice(0, 22);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
    <rect width="300" height="300" fill="#F4F5F0"/>
    <circle cx="150" cy="122" r="46" fill="#E8F5E9"/>
    <path d="M132 126h36l-4 22h-28l-4-22zm8-12a10 10 0 0 1 20 0" stroke="#459E63" stroke-width="4" fill="none" stroke-linecap="round"/>
    <text x="150" y="205" text-anchor="middle" fill="#2E7D32" font-family="sans-serif" font-weight="700" font-size="16">${safeLabel}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}

/* ==========================================================================
   Fetch Database dari Supabase (dengan fallback ke JSON lokal jika offline)
   ========================================================================== */
async function initStore() {
  try {
    if (!window.sb) throw new Error('Supabase client (window.sb) belum dimuat.');

    const [storeRes, bannersRes, categoriesRes, productsRes] = await Promise.all([
      window.sb.from('pengaturan_toko').select('*').eq('id', 1).maybeSingle(),
      window.sb.from('hero_banners').select('*').eq('aktif', true).order('urutan', { ascending: true }),
      window.sb.from('kategori').select('*').order('urutan', { ascending: true }),
      window.sb.from('produk').select('*').order('created_at', { ascending: false })
    ]);

    if (storeRes.error) throw storeRes.error;
    if (bannersRes.error) throw bannersRes.error;
    if (categoriesRes.error) throw categoriesRes.error;
    if (productsRes.error) throw productsRes.error;

    if (storeRes.data) {
      const s = storeRes.data;
      appData.store = {
        name: s.name || appData.store.name,
        whatsapp: s.whatsapp || appData.store.whatsapp,
        whatsappDisplay: s.whatsapp_display || appData.store.whatsappDisplay,
        hours: s.hours || appData.store.hours,
        deliveryInfo: s.delivery_info || appData.store.deliveryInfo,
        address: s.address || appData.store.address,
        promoBannerTitle: s.promo_banner_title || appData.store.promoBannerTitle,
        promoBannerSubtitle: s.promo_banner_subtitle || appData.store.promoBannerSubtitle,
        promoBannerCategory: s.promo_banner_category || appData.store.promoBannerCategory,
        promoCountdownHours: Number(s.promo_countdown_hours) || 8
      };
    }

    if (bannersRes.data && bannersRes.data.length > 0) {
      appData.banners = bannersRes.data.map((b) => ({
        id: b.id,
        badge: b.badge,
        title: b.title,
        subtitle: b.subtitle,
        buttonText: b.button_text || 'BELANJA SEKARANG',
        targetCategory: b.target_category || 'ALL'
      }));
    }

    if (categoriesRes.data) {
      appData.categories = categoriesRes.data.map((c) => ({
        id: c.id,
        name: c.name,
        icon: c.icon || 'package'
      }));
    }

    if (productsRes.data) {
      appData.products = productsRes.data.map((p) => ({
        id: String(p.id),
        name: p.name,
        category: p.category,
        price: Number(p.price) || 0,
        originalPrice: p.original_price ? Number(p.original_price) : null,
        unit: p.unit || '',
        stock: p.stock || 'tersedia',
        rating: Number(p.rating) || 4.9,
        isTopSaver: Boolean(p.is_top_saver),
        image: p.image || ''
      }));
    }
  } catch (error) {
    console.warn('Gagal memuat dari Supabase, mencoba fallback lokal:', error);
    try {
      const response = await fetch('./data/products.json?t=' + Date.now(), { cache: 'no-store' });
      if (response.ok) {
        const json = await response.json();
        appData = { ...appData, ...json };
      }
    } catch {
      showToast('Gagal memuat data toko. Periksa koneksi internet Anda.');
    }
  }

  applyStoreMetadata();
  renderHeroBanner();
  renderCategories();
  renderPromoSection();
  renderCatalog();
  updateCartUI();
  startCountdownTimer(appData.store.promoCountdownHours || 8);
  bindEvents();

  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function applyStoreMetadata() {
  const s = appData.store;
  const waNum = (s.whatsapp || '6281332041231').replace(/\D/g, '');
  const waUrl = `https://wa.me/${waNum}`;

  const elDelivery = document.getElementById('topDeliveryInfo');
  const elWaLink = document.getElementById('topWaLink');
  const elWaDisplay = document.getElementById('topWaDisplay');
  const elHours = document.getElementById('topHours');
  const elFooterWa = document.getElementById('footerWaLink');
  const elFooterHours = document.getElementById('footerHours');
  const elFooterAddr = document.getElementById('footerAddress');
  const elMidTag = document.getElementById('midBannerTag');
  const elMidSub = document.getElementById('midBannerSubtitle');

  if (elDelivery && s.deliveryInfo) elDelivery.textContent = s.deliveryInfo;
  if (elWaLink) elWaLink.href = waUrl;
  if (elWaDisplay && s.whatsappDisplay) elWaDisplay.textContent = `WA: ${s.whatsappDisplay}`;
  if (elHours && s.hours) elHours.textContent = s.hours;
  if (elFooterWa) elFooterWa.href = waUrl;
  if (elFooterHours && s.hours) elFooterHours.textContent = s.hours;
  if (elFooterAddr && s.address) elFooterAddr.textContent = `• ${s.address}`;
  if (elMidTag && s.promoBannerTitle) elMidTag.textContent = s.promoBannerTitle;
  if (elMidSub && s.promoBannerSubtitle) elMidSub.textContent = s.promoBannerSubtitle;
}

/* ==========================================================================
   Hero Carousel
   ========================================================================== */
function renderHeroBanner() {
  const banners = appData.banners && appData.banners.length ? appData.banners : [
    {
      badge: 'KEBUTUHAN POKOK LENGKAP',
      title: 'Belanja Sembako Harian Lengkap & Harga Hemat',
      subtitle: 'Pesan beras, minyak goreng, gula, telur, hingga kebutuhan dapur langsung dari rumah.',
      buttonText: 'BELANJA SEKARANG',
      targetCategory: 'ALL'
    }
  ];

  const current = banners[state.currentBannerIdx % banners.length];
  document.getElementById('heroBadge').textContent = current.badge;
  document.getElementById('heroTitle').textContent = current.title;
  document.getElementById('heroSubtitle').textContent = current.subtitle;
  document.getElementById('heroBtnText').textContent = current.buttonText || 'BELANJA SEKARANG';

  const dotsContainer = document.getElementById('heroDots');
  dotsContainer.innerHTML = banners
    .map(
      (_, idx) =>
        `<button type="button" class="hero-dot ${idx === state.currentBannerIdx ? 'active' : ''}" data-slide="${idx}" aria-label="Slide ${idx + 1}"></button>`
    )
    .join('');

  dotsContainer.querySelectorAll('.hero-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.currentBannerIdx = Number(dot.dataset.slide);
      renderHeroBanner();
    });
  });
}

/* ==========================================================================
   Categories (Dropdown & 2x6 Grid)
   ========================================================================== */
function renderCategories() {
  const categories = appData.categories || [];
  const grid = document.getElementById('categoriesGrid');
  const dropdown = document.getElementById('categoryDropdownMenu');

  grid.innerHTML = categories
    .map((cat) => {
      const isActive = state.selectedCategories.length === 1 && state.selectedCategories[0] === cat.name;
      return `
        <button type="button" class="category-tile ${isActive ? 'active' : ''}" data-cat-name="${cat.name}">
          <div class="category-tile-icon">
            <i data-lucide="${cat.icon || 'package'}" style="width:22px;height:22px;"></i>
          </div>
          <span class="category-tile-name">${cat.name}</span>
        </button>
      `;
    })
    .join('');

  dropdown.innerHTML =
    `<button type="button" class="dropdown-cat-item ${state.selectedCategories.length === 0 && !state.onlyPromo ? 'active' : ''}" data-cat-name="ALL">
      <i data-lucide="grid" style="width:16px;height:16px;color:var(--primary)"></i>
      <span>Semua Kategori</span>
    </button>` +
    categories
      .map((cat) => {
        const isActive = state.selectedCategories.length === 1 && state.selectedCategories[0] === cat.name;
        return `
          <button type="button" class="dropdown-cat-item ${isActive ? 'active' : ''}" data-cat-name="${cat.name}">
            <i data-lucide="${cat.icon || 'package'}" style="width:16px;height:16px;color:var(--primary)"></i>
            <span>${cat.name}</span>
          </button>
        `;
      })
      .join('');

  grid.querySelectorAll('.category-tile').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectCategoryFilter([btn.dataset.catName], false, true);
    });
  });

  dropdown.querySelectorAll('.dropdown-cat-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const name = btn.dataset.catName;
      dropdown.classList.remove('open');
      if (name === 'ALL') {
        selectCategoryFilter([], false, true);
      } else {
        selectCategoryFilter([name], false, true);
      }
    });
  });

  if (window.lucide) window.lucide.createIcons();
}

function selectCategoryFilter(categoriesArray, promoOnly = false, scrollToCatalog = false) {
  state.selectedCategories = categoriesArray;
  state.onlyPromo = promoOnly;
  renderCategories();
  renderCatalog();
  if (scrollToCatalog) {
    document.getElementById('catalogSection').scrollIntoView({ behavior: 'smooth' });
  }
}

/* ==========================================================================
   Promo Hemat Hari Ini (Top Saver Today - 2x3 Horizontal Cards)
   ========================================================================== */
function renderPromoSection() {
  const promoGrid = document.getElementById('promoGrid');
  const promoProducts = (appData.products || [])
    .filter((p) => (p.originalPrice && p.originalPrice > p.price) || p.isTopSaver)
    .slice(0, 6);

  promoGrid.innerHTML = promoProducts
    .map((p) => {
      const discount = calcDiscountPercent(p.price, p.originalPrice);
      const isWishlisted = state.wishlist.includes(p.id);
      const isOut = p.stock === 'habis';
      const fallbackImg = getFallbackSvgDataUri(p.name);

      return `
        <article class="promo-card">
          <div class="promo-card-info">
            ${discount > 0 ? `<span class="badge-discount">HEMAT ${discount}%</span>` : `<span class="badge-discount">PILIHAN HEMAT</span>`}
            <h3 class="product-title" title="${p.name}">${p.name}</h3>
            <div class="product-unit">${p.unit || ''}</div>
            <div class="product-rating">
              <span>★</span>
              <span>${(p.rating || 4.9).toFixed(1)}</span>
            </div>
            <div class="price-row tabular">
              ${p.originalPrice ? `<span class="price-old">${formatRupiah(p.originalPrice)}</span>` : ''}
              <span class="price-current">${formatRupiah(p.price)}</span>
            </div>
            <div class="card-actions">
              <button type="button" class="btn-wishlist ${isWishlisted ? 'active' : ''}" data-wish-id="${p.id}" aria-label="Simpan ke wishlist">
                <i data-lucide="heart" style="width:15px;height:15px;"></i>
              </button>
              <button type="button" class="btn-add-cart" data-add-id="${p.id}" ${isOut ? 'disabled' : ''}>
                <i data-lucide="plus" style="width:14px;height:14px;"></i>
                <span>${isOut ? 'Stok Habis' : 'Keranjang'}</span>
              </button>
            </div>
          </div>
          <div class="promo-card-img">
            <img src="${p.image || fallbackImg}" alt="${p.name}" loading="lazy" onerror="this.onerror=null;this.src='${fallbackImg}';" />
          </div>
        </article>
      `;
    })
    .join('');
}

/* ==========================================================================
   Full Catalog Grid & Filtering
   ========================================================================== */
function renderCatalog() {
  const grid = document.getElementById('catalogGrid');
  const countLabel = document.getElementById('catalogCountLabel');
  const filterStatus = document.getElementById('filterStatus');

  let list = [...(appData.products || [])];

  if (state.selectedCategories.length > 0) {
    list = list.filter((p) => state.selectedCategories.includes(p.category));
  }

  if (state.onlyPromo) {
    list = list.filter((p) => p.originalPrice && p.originalPrice > p.price);
  }

  if (state.searchQuery.trim() !== '') {
    const q = state.searchQuery.toLowerCase().trim();
    list = list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.unit && p.unit.toLowerCase().includes(q))
    );
  }

  if (state.sortBy === 'price-asc') {
    list.sort((a, b) => a.price - b.price);
  } else if (state.sortBy === 'price-desc') {
    list.sort((a, b) => b.price - a.price);
  } else if (state.sortBy === 'name-asc') {
    list.sort((a, b) => a.name.localeCompare(b.name));
  } else if (state.sortBy === 'promo') {
    list.sort(
      (a, b) => calcDiscountPercent(b.price, b.originalPrice) - calcDiscountPercent(a.price, a.originalPrice)
    );
  }

  countLabel.textContent = `(${list.length} produk)`;

  const chips = [];
  if (state.selectedCategories.length > 0) {
    chips.push(`Kategori: ${state.selectedCategories.join(', ')}`);
  }
  if (state.onlyPromo) {
    chips.push('Promo Hemat');
  }
  if (state.searchQuery.trim() !== '') {
    chips.push(`Cari: "${state.searchQuery.trim()}"`);
  }

  if (chips.length > 0) {
    filterStatus.innerHTML =
      chips.map((c) => `<span class="active-filter-chip">${c}</span>`).join('') +
      `<button type="button" class="link-view-all" id="clearAllFiltersBtn" style="font-size:0.8rem;">Reset Filter</button>`;
    document.getElementById('clearAllFiltersBtn').addEventListener('click', resetAllFilters);
  } else {
    filterStatus.innerHTML = '';
  }

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <p style="font-weight:700;margin-bottom:6px;">Produk tidak ditemukan</p>
        <p style="font-size:0.875rem;color:var(--text-muted);margin-bottom:14px;">Coba kata kunci lain atau tampilkan semua kategori sembako.</p>
        <button type="button" class="btn-primary" id="emptyResetBtn">Tampilkan Semua Produk</button>
      </div>
    `;
    document.getElementById('emptyResetBtn').addEventListener('click', resetAllFilters);
    return;
  }

  grid.innerHTML = list
    .map((p) => {
      const discount = calcDiscountPercent(p.price, p.originalPrice);
      const isWishlisted = state.wishlist.includes(p.id);
      const isOut = p.stock === 'habis';
      const fallbackImg = getFallbackSvgDataUri(p.name);

      return `
        <article class="product-card">
          <div>
            <div class="product-card-top">
              <img src="${p.image || fallbackImg}" alt="${p.name}" loading="lazy" onerror="this.onerror=null;this.src='${fallbackImg}';" />
              <div class="card-badges">
                ${discount > 0 ? `<span class="badge-discount">HEMAT ${discount}%</span>` : ''}
                ${isOut ? `<span class="badge-stock-out">Habis</span>` : ''}
              </div>
            </div>
            <div class="product-cat-label">${p.category}</div>
            <h3 class="product-title" title="${p.name}">${p.name}</h3>
            <div class="product-unit">${p.unit || ''}</div>
            <div class="product-rating">
              <span>★</span>
              <span>${(p.rating || 4.9).toFixed(1)}</span>
            </div>
          </div>

          <div>
            <div class="price-row tabular" style="margin-bottom:0;">
              ${p.originalPrice ? `<span class="price-old">${formatRupiah(p.originalPrice)}</span>` : ''}
              <span class="price-current">${formatRupiah(p.price)}</span>
            </div>
            <div class="product-card-footer">
              <button type="button" class="btn-wishlist ${isWishlisted ? 'active' : ''}" data-wish-id="${p.id}" aria-label="Wishlist">
                <i data-lucide="heart" style="width:15px;height:15px;"></i>
              </button>
              <button type="button" class="btn-add-cart" data-add-id="${p.id}" ${isOut ? 'disabled' : ''}>
                <i data-lucide="shopping-cart" style="width:14px;height:14px;"></i>
                <span>${isOut ? 'Stok Habis' : '+ Keranjang'}</span>
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  if (window.lucide) window.lucide.createIcons();
}

function resetAllFilters() {
  state.selectedCategories = [];
  state.onlyPromo = false;
  state.searchQuery = '';
  state.sortBy = 'default';
  document.getElementById('searchInput').value = '';
  document.getElementById('clearSearchBtn').classList.remove('visible');
  document.getElementById('sortSelect').value = 'default';
  renderCategories();
  renderCatalog();
}

/* ==========================================================================
   Countdown Timer
   ========================================================================== */
function startCountdownTimer(hoursDuration) {
  const storageKey = 'dwijaya_promo_end_ts';
  let endTime = Number(localStorage.getItem(storageKey));
  if (!endTime || endTime <= Date.now()) {
    endTime = Date.now() + hoursDuration * 3600 * 1000;
    localStorage.setItem(storageKey, String(endTime));
  }

  function tick() {
    let diff = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
    if (diff === 0) {
      endTime = Date.now() + hoursDuration * 3600 * 1000;
      localStorage.setItem(storageKey, String(endTime));
      diff = hoursDuration * 3600;
    }
    const h = String(Math.floor(diff / 3600)).padStart(2, '0');
    const m = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
    const s = String(diff % 60).padStart(2, '0');

    document.getElementById('cdHours').textContent = h;
    document.getElementById('cdMinutes').textContent = m;
    document.getElementById('cdSeconds').textContent = s;
  }

  tick();
  setInterval(tick, 1000);
}

/* ==========================================================================
   Cart & Wishlist Actions
   ========================================================================== */
function addToCart(productId) {
  const product = appData.products.find((p) => p.id === productId);
  if (!product || product.stock === 'habis') return;

  const existing = state.cart.find((item) => item.id === productId);
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({ id: productId, qty: 1 });
  }

  saveToStorage(STORAGE_CART_KEY, state.cart);
  updateCartUI();
  showToast(`"${product.name}" ditambahkan ke keranjang`);
}

function updateCartQty(productId, delta) {
  const idx = state.cart.findIndex((item) => item.id === productId);
  if (idx === -1) return;

  state.cart[idx].qty += delta;
  if (state.cart[idx].qty <= 0) {
    state.cart.splice(idx, 1);
  }

  saveToStorage(STORAGE_CART_KEY, state.cart);
  updateCartUI();
}

function toggleWishlist(productId) {
  const idx = state.wishlist.indexOf(productId);
  if (idx === -1) {
    state.wishlist.push(productId);
    showToast('Disimpan ke daftar favorit');
  } else {
    state.wishlist.splice(idx, 1);
    showToast('Dihapus dari daftar favorit');
  }
  saveToStorage(STORAGE_WISHLIST_KEY, state.wishlist);
  renderPromoSection();
  renderCatalog();
  if (window.lucide) window.lucide.createIcons();
}

function updateCartUI() {
  const container = document.getElementById('cartItemsContainer');
  const headerBadge = document.getElementById('headerCartCount');
  const drawerCount = document.getElementById('drawerItemCount');
  const drawerSubtotal = document.getElementById('drawerSubtotal');

  let totalItems = 0;
  let subtotal = 0;

  const validItems = [];
  state.cart.forEach((cartEntry) => {
    const product = appData.products.find((p) => p.id === cartEntry.id);
    if (product) {
      validItems.push({ product, qty: cartEntry.qty });
      totalItems += cartEntry.qty;
      subtotal += product.price * cartEntry.qty;
    }
  });

  headerBadge.textContent = totalItems;
  drawerCount.textContent = totalItems;
  drawerSubtotal.textContent = formatRupiah(subtotal);

  if (validItems.length === 0) {
    container.innerHTML = `
      <div style="text-align:center;padding:36px 12px;color:var(--text-muted);">
        <p style="font-weight:700;color:var(--text-main);margin-bottom:4px;">Keranjang belanja masih kosong</p>
        <p style="font-size:0.85rem;">Pilih produk sembako yang Anda butuhkan dari katalog.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = validItems
    .map(({ product, qty }) => {
      const fallbackImg = getFallbackSvgDataUri(product.name);
      return `
        <div class="cart-item">
          <img class="cart-item-img" src="${product.image || fallbackImg}" alt="${product.name}" onerror="this.onerror=null;this.src='${fallbackImg}';" />
          <div class="cart-item-details">
            <div class="cart-item-title">${product.name}</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">${product.unit || ''}</div>
            <div class="cart-item-price tabular">${formatRupiah(product.price)} × ${qty} = ${formatRupiah(product.price * qty)}</div>
            <div class="qty-control">
              <button type="button" class="qty-btn" data-qty-id="${product.id}" data-delta="-1" aria-label="Kurangi">-</button>
              <span class="qty-value tabular">${qty}</span>
              <button type="button" class="qty-btn" data-qty-id="${product.id}" data-delta="1" aria-label="Tambah">+</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.qty-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateCartQty(btn.dataset.qtyId, Number(btn.dataset.delta));
    });
  });
}

/* ==========================================================================
   WhatsApp Checkout Formatter + Simpan Riwayat ke Supabase
   ========================================================================== */
async function handleWhatsappCheckout() {
  if (state.cart.length === 0) {
    showToast('Keranjang masih kosong. Tambahkan produk terlebih dahulu.');
    return;
  }

  const custName = document.getElementById('custName').value.trim();
  const custAddress = document.getElementById('custAddress').value.trim();
  const custPayment = document.getElementById('custPayment').value;
  const custNotes = document.getElementById('custNotes').value.trim();

  if (!custName || !custAddress) {
    showToast('Mohon lengkapi Nama Pemesan dan Alamat Pengiriman.');
    if (!custName) document.getElementById('custName').focus();
    else document.getElementById('custAddress').focus();
    return;
  }

  let subtotal = 0;
  const lines = [];
  const orderItemsPayload = [];

  state.cart.forEach((entry, index) => {
    const product = appData.products.find((p) => p.id === entry.id);
    if (!product) return;
    const itemTotal = product.price * entry.qty;
    subtotal += itemTotal;
    lines.push(
      `${index + 1}. *${product.name}* (${product.unit || 'pcs'})\n   ${entry.qty} x ${formatRupiah(product.price)} = *${formatRupiah(itemTotal)}*`
    );
    orderItemsPayload.push({
      id: product.id,
      name: product.name,
      unit: product.unit || 'pcs',
      qty: entry.qty,
      price: product.price,
      subtotal: itemTotal
    });
  });

  // Catat pesanan ke tabel Supabase (non-blocking jika gagal)
  if (window.sb && orderItemsPayload.length > 0) {
    try {
      await window.sb.from('pesanan').insert([{
        nama_pemesan: custName,
        alamat: custAddress,
        metode_pembayaran: custPayment,
        catatan: custNotes || null,
        items: orderItemsPayload,
        total: subtotal
      }]);
    } catch (err) {
      console.warn('Gagal mencatat pesanan ke Supabase:', err);
    }
  }

  const message = [
    `Halo *Toko Sembako ${appData.store.name || 'DwiJaya'}*, saya ingin memesan sembako berikut:`,
    '',
    '*DAFTAR PESANAN:*',
    ...lines,
    '',
    `*Subtotal Belanja:* ${formatRupiah(subtotal)}`,
    '----------------------------------',
    `*Nama Pemesan:* ${custName}`,
    `*Alamat Kirim:* ${custAddress}`,
    `*Metode Bayar:* ${custPayment}`,
    custNotes ? `*Catatan:* ${custNotes}` : null,
    '',
    'Mohon konfirmasi ketersediaan stok & total ongkirnya ya. Terima kasih!'
  ]
    .filter((line) => line !== null)
    .join('\n');

  const waNumber = (appData.store.whatsapp || '6281332041231').replace(/\D/g, '');
  const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;
  window.open(waUrl, '_blank', 'noopener');
}

/* ==========================================================================
   Event Listeners
   ========================================================================== */
function bindEvents() {
  document.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-add-id]');
    if (addBtn) {
      addToCart(addBtn.dataset.addId);
      return;
    }

    const wishBtn = e.target.closest('[data-wish-id]');
    if (wishBtn) {
      toggleWishlist(wishBtn.dataset.wishId);
      return;
    }

    const dropdown = document.getElementById('categoryDropdownMenu');
    const toggleBtn = document.getElementById('btnAllCategories');
    if (dropdown && !dropdown.contains(e.target) && !toggleBtn.contains(e.target)) {
      dropdown.classList.remove('open');
    }
  });

  document.getElementById('btnAllCategories').addEventListener('click', () => {
    document.getElementById('categoryDropdownMenu').classList.toggle('open');
  });

  const searchInput = document.getElementById('searchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');

  searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    clearSearchBtn.classList.toggle('visible', state.searchQuery.length > 0);
    renderCatalog();
  });

  clearSearchBtn.addEventListener('click', () => {
    state.searchQuery = '';
    searchInput.value = '';
    clearSearchBtn.classList.remove('visible');
    renderCatalog();
    searchInput.focus();
  });

  document.getElementById('sortSelect').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderCatalog();
  });

  document.getElementById('heroPrevBtn').addEventListener('click', () => {
    const len = appData.banners.length || 1;
    state.currentBannerIdx = (state.currentBannerIdx - 1 + len) % len;
    renderHeroBanner();
  });

  document.getElementById('heroNextBtn').addEventListener('click', () => {
    const len = appData.banners.length || 1;
    state.currentBannerIdx = (state.currentBannerIdx + 1) % len;
    renderHeroBanner();
  });

  document.getElementById('heroCtaBtn').addEventListener('click', () => {
    const current = appData.banners[state.currentBannerIdx] || {};
    if (current.targetCategory === 'PROMO') {
      selectCategoryFilter([], true, true);
    } else {
      document.getElementById('catalogSection').scrollIntoView({ behavior: 'smooth' });
    }
  });

  document.getElementById('btnViewAllPromo').addEventListener('click', () => {
    selectCategoryFilter([], true, true);
  });

  document.getElementById('btnMidBannerPromo').addEventListener('click', () => {
    const targetCat = appData.store.promoBannerCategory || 'Sabun & Deterjen';
    selectCategoryFilter([targetCat], false, true);
  });

  document.getElementById('btnResetCategory').addEventListener('click', () => {
    selectCategoryFilter([], false, true);
  });

  document.querySelectorAll('.pastel-card').forEach((card) => {
    card.addEventListener('click', () => {
      const group = card.dataset.filterGroup;
      if (group === 'beras') {
        selectCategoryFilter(['Beras & Tepung'], false, true);
      } else if (group === 'bumbu') {
        selectCategoryFilter(['Bumbu Dapur & Kecap', 'Minyak & Mentega'], false, true);
      } else if (group === 'jajanan') {
        selectCategoryFilter(['Snack & Biskuit', 'Minuman Kemasan'], false, true);
      }
    });
  });

  document.querySelectorAll('[data-footer-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectCategoryFilter([btn.dataset.footerCat], false, true);
    });
  });

  // Subscribe Promo Form -> Simpan ke tabel pelanggan_promo Supabase
  document.getElementById('promoSubscribeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('promoContactInput');
    const kontak = input.value.trim();
    if (!kontak) return;

    if (window.sb) {
      const { error } = await window.sb
        .from('pelanggan_promo')
        .upsert([{ kontak }], { onConflict: 'kontak' });

      if (error) {
        console.error('Gagal daftar promo:', error);
        showToast('Gagal mendaftar promo. Coba beberapa saat lagi.');
        return;
      }
    }

    showToast('Terima kasih! Nomor/Email Anda terdaftar untuk info promo DwiJaya.');
    input.value = '';
  });

  const cartDrawer = document.getElementById('cartDrawer');
  const cartBackdrop = document.getElementById('cartBackdrop');

  function openCart() {
    cartDrawer.classList.add('open');
    cartBackdrop.classList.add('open');
  }

  function closeCart() {
    cartDrawer.classList.remove('open');
    cartBackdrop.classList.remove('open');
  }

  document.getElementById('openCartBtn').addEventListener('click', openCart);
  document.getElementById('closeCartBtn').addEventListener('click', closeCart);
  cartBackdrop.addEventListener('click', closeCart);

  document.getElementById('btnWhatsappCheckout').addEventListener('click', handleWhatsappCheckout);
}

document.addEventListener('DOMContentLoaded', initStore);