// ========================== 智能穿搭管家 · 主逻辑 ==========================
// 本文件实现整套 Web App 的 SPA 行为和数据逻辑：
// 1）衣橱（Wardrobe）：白底 + 1:1 正方形网格 + CPW 马卡龙标签
// 2）搭配（Matching）：从衣橱中勾选 1–4 件单品，生成“穿搭卡片”
// 3）日历（Calendar）：记录每天穿了哪些单品/搭配
// 4）灵感（Inspiration）：瀑布流灵感图片
// 5）统计（Stats）：使用 Chart.js 展示衣橱价值与品类占比
//
// 另外重点说明两处“核心逻辑”：
// A. CPW（Cost Per Wear）单次穿着成本算法
//    - 字段：price（购入价格）、wearCount（穿着次数）
//    - 公式：CPW = price / (wearCount || 1)
//      解释：JS 中 (wearCount || 1) 表示当 wearCount 为 0 时临时按 1 处理，
//            避免除以 0 出错，同时代表“假设至少穿 1 次”的预期单次成本。
//    - 视觉规则：CPW < 10 元用绿色高亮（超值），CPW > 100 元用橙色提醒（需多穿）。
//
// B. 触感反馈（active 缩放）与 CSS 的关系
//    - 所有可点击元素都使用统一的类：.btn / .tab-btn / .card / .icon-btn。
//    - 在 style.css 中统一写了：
//         .btn:active, .tab-btn:active, .card:active, .icon-btn:active {
//           transform: scale(0.96);
//         }
//      浏览器在用户“按下”元素时会自动添加 :active 状态，
//      transform: scale(0.96) 会让元素缩小 4%，模拟 iOS 控件的按压效果，
//      这一切完全通过 CSS 完成，JS 只负责给元素添加对应的类。

// -------------------------- 常量与数据结构 --------------------------

// localStorage 键名
const STORAGE_ITEMS = "smart_wardrobe_items_v1";
const STORAGE_OUTFITS = "smart_wardrobe_outfits_v1";
const STORAGE_WEAR_LOG = "smart_wardrobe_wearlog_v1";
const STORAGE_PALETTES = "smart_wardrobe_palettes_v1";

// 品类配色
const COLOR_TOP = "#FFB7B2"; // 上装
const COLOR_BOTTOM = "#B2E2F2"; // 下装
const COLOR_SHOES = "#FFFACD"; // 鞋履
const COLOR_CPW_GOOD = "#A7F3D0"; // CPW 低，超值

// 二级分类（尽量穷尽常见单品）
const SECONDARY_MAP = {
  top: [
    "T恤", "衬衫", "毛衣", "卫衣", "大衣", "西装", "皮衣", "风衣", "夹克",
    "羽绒服", "马甲", "开衫", "吊带", "背心", "打底衫", "Polo衫", "雪纺衫",
    "蕾丝衫", "针织衫", "牛仔外套", "连帽卫衣", "其他上装",
  ],
  bottom: [
    "牛仔裤", "西裤", "半裙", "短裤", "阔腿裤", "打底裤", "瑜伽裤", "工装裤",
    "喇叭裤", "背带裤", "长裙", "A字裙", "包臀裙", "百褶裙", "直筒裤", "烟管裤",
    "运动裤", "休闲裤", "其他下装",
  ],
  shoes: [
    "运动鞋", "皮鞋", "靴子", "凉鞋", "拖鞋", "帆布鞋", "板鞋", "马丁靴",
    "雪地靴", "高跟鞋", "乐福鞋", "穆勒鞋", "豆豆鞋", "短靴", "长靴", "其他鞋履",
  ],
};

// 单品数据结构说明（每一个元素都是这样的对象）：
// {
//   id: number,
//   brand: string,
//   name: string,
//   primaryCategory: "top" | "bottom" | "shoes",
//   secondaryCategory: string,
//   season: "all" | "spring" | "summer" | "autumn" | "winter",
//   colorTag: string,      // 颜色文本，用于搜索和简单颜色筛选
//   price: number,         // 购入价格
//   wearCount: number,     // 穿着次数
//   purchaseDate: string,  // "YYYY-MM-DD"
//   material: string,
//   size: string,
//   imageData: string|null // 衣服图片（Base64 DataURL），用于 1:1 缩略图 + mix-blend 去背
// }
let items = [];

// 穿搭卡片结构：
// {
//   id: number,
//   itemIds: number[],  // 最多 4 个
//   scene: string,      // 场景标签：工作 / 休闲 / 约会
//   createdAt: string   // ISO 日期时间
// }
let outfits = [];

// 穿搭日历记录结构：
// {
//   [dateStr: string]: { itemIds: number[], outfitIds: number[] }
// }
let wearLog = {};

// 已保存的色卡：[ { colors: string[] /* hex */, createdAt: string } ]
let savedPalettes = [];

// UI 状态变量
let currentSeasonFilter = "all";
let currentColorFilter = null;
let currentSearchKeyword = "";
let editingItemId = null;
let currentDetailItemId = null;

// 日历当前年月
const today = new Date();
let currentMonth = today.getMonth(); // 0-11
let currentYear = today.getFullYear();

// Chart.js 图表实例
let valueUtilChart = null;
let categoryDonutChart = null;

// -------------------------- 工具函数：文本与 CPW --------------------------

function formatCurrency(value) {
  if (Number.isNaN(value)) return "¥0.00";
  return `¥${value.toFixed(2)}`;
}

// CPW 计算（见文件顶部的详细说明）
function computeCPW(item) {
  const price = Number(item.price) || 0;
  const wears = Number(item.wearCount) || 0;
  const denominator = wears || 1;
  return price / denominator;
}

function getCPWClass(cpw) {
  if (cpw < 10) return "low";
  if (cpw > 100) return "high";
  return "normal";
}

function getPrimaryLabel(primary) {
  if (primary === "top") return "上装";
  if (primary === "bottom") return "下装";
  if (primary === "shoes") return "鞋履";
  return "其他";
}

function getSeasonLabel(season) {
  switch (season) {
    case "spring":
      return "春";
    case "summer":
      return "夏";
    case "autumn":
      return "秋";
    case "winter":
      return "冬";
    default:
      return "全年";
  }
}

// -------------------------- localStorage 持久化 --------------------------

function loadFromStorage() {
  // 单品
  const rawItems = window.localStorage.getItem(STORAGE_ITEMS);
  if (!rawItems) {
    // 初始样例数据
    const iso = today.toISOString().slice(0, 10);
    items = [
      {
        id: Date.now() - 3,
        brand: "Uniqlo",
        name: "U 系列白色T恤",
        primaryCategory: "top",
        secondaryCategory: "T恤",
        season: "summer",
        colorTag: "white",
        price: 79,
        wearCount: 12,
        purchaseDate: iso,
        material: "100% 棉",
        size: "M",
        imageData: null,
      },
      {
        id: Date.now() - 2,
        brand: "Levi's",
        name: "直筒牛仔裤",
        primaryCategory: "bottom",
        secondaryCategory: "牛仔裤",
        season: "all",
        colorTag: "blue",
        price: 699,
        wearCount: 20,
        purchaseDate: iso,
        material: "牛仔布",
        size: "30",
        imageData: null,
      },
      {
        id: Date.now() - 1,
        brand: "Nike",
        name: "跑鞋",
        primaryCategory: "shoes",
        secondaryCategory: "运动鞋",
        season: "all",
        colorTag: "colorful",
        price: 899,
        wearCount: 8,
        purchaseDate: iso,
        material: "织物 / 橡胶",
        size: "42",
        imageData: null,
      },
    ];
    saveItems();
  } else {
    try {
      const parsed = JSON.parse(rawItems) || [];
      items = parsed.map((it) => ({
        id: it.id,
        brand: it.brand || "未命名品牌",
        name: it.name || "",
        primaryCategory: it.primaryCategory || "top",
        secondaryCategory: it.secondaryCategory || "",
        season: it.season || "all",
        colorTag: it.colorTag || "",
        price: Number(it.price) || 0,
        wearCount: Number(it.wearCount) || 0,
        purchaseDate: it.purchaseDate || "",
        material: it.material || "",
        size: it.size || "",
        imageData: it.imageData || null,
      }));
    } catch (e) {
      console.error("解析 items 失败：", e);
      items = [];
    }
  }

  // 穿搭
  const rawOutfits = window.localStorage.getItem(STORAGE_OUTFITS);
  if (rawOutfits) {
    try {
      outfits = JSON.parse(rawOutfits) || [];
    } catch (e) {
      outfits = [];
    }
  }

  // 日历穿搭记录
  const rawLog = window.localStorage.getItem(STORAGE_WEAR_LOG);
  if (rawLog) {
    try {
      wearLog = JSON.parse(rawLog) || {};
    } catch (e) {
      wearLog = {};
    }
  }

  // 已保存的色卡
  const rawPalettes = window.localStorage.getItem(STORAGE_PALETTES);
  if (rawPalettes) {
    try {
      savedPalettes = JSON.parse(rawPalettes) || [];
    } catch (e) {
      savedPalettes = [];
    }
  }
}

function saveItems() {
  window.localStorage.setItem(STORAGE_ITEMS, JSON.stringify(items));
}

function saveOutfits() {
  window.localStorage.setItem(STORAGE_OUTFITS, JSON.stringify(outfits));
}

function saveWearLog() {
  window.localStorage.setItem(STORAGE_WEAR_LOG, JSON.stringify(wearLog));
}

function savePalettes() {
  window.localStorage.setItem(STORAGE_PALETTES, JSON.stringify(savedPalettes));
}

// -------------------------- DOM 元素获取 --------------------------

const wardrobeGridEl = document.getElementById("wardrobeGrid");
const wardrobeToolbarEl = document.getElementById("wardrobeToolbar");
const searchInputEl = document.getElementById("searchInput");
const chipEls = document.querySelectorAll(".chip");

const addItemBtn = document.getElementById("addItemBtn");
const tabButtons = document.querySelectorAll(".tab-btn");

const pageWardrobeEl = document.getElementById("page-wardrobe");
const pageMatchingEl = document.getElementById("page-matching");
const pageCalendarEl = document.getElementById("page-calendar");
const pageInspirationEl = document.getElementById("page-inspiration");
const pageStatsEl = document.getElementById("page-stats");

// 详情 Sheet
const detailOverlayEl = document.getElementById("detailOverlay");
const detailBrandEl = document.getElementById("detailBrand");
const detailSubtitleEl = document.getElementById("detailSubtitle");
const detailImageEl = document.getElementById("detailImage");
const detailPriceEl = document.getElementById("detailPrice");
const detailPurchaseDateEl = document.getElementById("detailPurchaseDate");
const detailSeasonEl = document.getElementById("detailSeason");
const detailMaterialEl = document.getElementById("detailMaterial");
const detailWearCountEl = document.getElementById("detailWearCount");
const detailCpwEl = document.getElementById("detailCpw");
const detailCpwTrendTextEl = document.getElementById("detailCpwTrendText");
const closeDetailBtn = document.getElementById("closeDetailBtn");
const wearTodayBtn = document.getElementById("wearTodayBtn");
const editItemBtn = document.getElementById("editItemBtn");
const deleteItemBtn = document.getElementById("deleteItemBtn");

// 表单 Sheet
const formOverlayEl = document.getElementById("formOverlay");
const formTitleEl = document.getElementById("formTitle");
const itemFormEl = document.getElementById("itemForm");
const brandInputEl = document.getElementById("brandInput");
const nameInputEl = document.getElementById("nameInput");
const primaryCategorySelectEl = document.getElementById(
  "primaryCategorySelect",
);
const secondaryCategorySelectEl = document.getElementById(
  "secondaryCategorySelect",
);
const seasonSelectEl = document.getElementById("seasonSelect");
const colorInputEl = document.getElementById("colorInput");
const priceInputEl = document.getElementById("priceInput");
const purchaseDateInputEl = document.getElementById("purchaseDateInput");
const wearCountInputEl = document.getElementById("wearCountInput");
const sizeInputEl = document.getElementById("sizeInput");
const materialInputEl = document.getElementById("materialInput");
const smartUploadBtn = document.getElementById("smartUploadBtn");
const imageInputEl = document.getElementById("imageInput");
const cancelFormBtn = document.getElementById("cancelFormBtn");

// 智能抠图遮罩（处理中 → 预览 → 可选裁剪）
const cutoutOverlayEl = document.getElementById("cutoutOverlay");
const cutoutCanvasEl = document.getElementById("cutoutCanvas");
const cutoutScanlineEl = document.getElementById("cutoutScanline");
const cutoutStateProcessingEl = document.getElementById("cutoutStateProcessing");
const cutoutStatePreviewEl = document.getElementById("cutoutStatePreview");
const cutoutStateCropEl = document.getElementById("cutoutStateCrop");
const cutoutPreviewImgEl = document.getElementById("cutoutPreviewImg");
const cutoutCropCanvasEl = document.getElementById("cutoutCropCanvas");
let cutoutPreviewDataUrl = null; // 当前预览的抠图结果（可能经裁剪）

// 搭配页面
const outfitListEl = document.getElementById("outfitList");
const addOutfitBtn = document.getElementById("addOutfitBtn");
const outfitOverlayEl = document.getElementById("outfitOverlay");
const outfitSelectListEl = document.getElementById("outfitSelectList");
const outfitSceneInputEl = document.getElementById("outfitSceneInput");
const cancelOutfitBtn = document.getElementById("cancelOutfitBtn");
const saveOutfitBtn = document.getElementById("saveOutfitBtn");

// 日历
const calendarGridEl = document.querySelector(".calendar-grid");
const calendarMonthLabelEl = document.getElementById("calendarMonthLabel");
const prevMonthBtn = document.getElementById("prevMonthBtn");
const nextMonthBtn = document.getElementById("nextMonthBtn");
// 日历穿搭选择器（点击日期后底部弹出）
const calendarPickerOverlayEl = document.getElementById("calendarPickerOverlay");
const calendarPickerDateEl = document.getElementById("calendarPickerDate");
const calendarPickerOutfitsEl = document.getElementById("calendarPickerOutfits");
const calendarPickerItemsEl = document.getElementById("calendarPickerItems");
const calendarPickerConfirmBtn = document.getElementById("calendarPickerConfirm");
let calendarPickerDateStr = null; // 当前正在为哪一天选择穿搭

// 灵感（配色提取器）
const inspirationUploadBtn = document.getElementById("inspirationUploadBtn");
const inspirationImageInput = document.getElementById("inspirationImageInput");
const inspirationImagePreviewEl = document.getElementById("inspirationImagePreview");
const inspirationPreviewImgEl = document.getElementById("inspirationPreviewImg");
const inspirationColorResultEl = document.getElementById("inspirationColorResult");
const colorSwatchesEl = document.getElementById("colorSwatches");
const savePaletteBtn = document.getElementById("savePaletteBtn");
const savedPalettesListEl = document.getElementById("savedPalettesList");
const inspirationNoteInputEl = document.getElementById("inspirationNoteInput");
const inspirationQAInputEl = document.getElementById("inspirationQAInput");
const inspirationQASendBtn = document.getElementById("inspirationQASend");
const inspirationQAReplyEl = document.getElementById("inspirationQAReply");

// 统计
const valueUtilCanvas = document.getElementById("valueUtilChart");
const categoryDonutCanvas = document.getElementById("categoryDonutChart");
const mostWornTopEl = document.getElementById("mostWornTop");
const mostWornBottomEl = document.getElementById("mostWornBottom");
const mostWornShoesEl = document.getElementById("mostWornShoes");

// File API 临时图片（抠图后为透明 PNG DataURL）
let pendingImageData = null;

// -------------------------- 智能抠图：双重过滤法 --------------------------
/**
 * 第一步：Canvas 扫描图片，将所有 R、G、B 均大于 220（极浅色/白底）的像素强制 alpha = 0。
 * 第二步：展示时给 <img> 添加 mix-blend-mode: multiply；若整体偏暗用 CSS filter 提升约 10% 曝光。
 * @param {string} imageDataUrl - 原图 DataURL
 * @returns {Promise<string>} 透明 PNG 的 DataURL
 */
function removeBackgroundWithCanvas(imageDataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.width;
      const h = img.height;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, w, h);
      const data = imageData.data;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        if (r > 220 && g > 220 && b > 220) data[i + 3] = 0;
      }

      ctx.putImageData(imageData, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = imageDataUrl;
  });
}

// -------------------------- 过滤 & 搜索 --------------------------

function matchesFilters(item) {
  // 季节筛选
  if (currentSeasonFilter && currentSeasonFilter !== "all") {
    if (item.season !== currentSeasonFilter && item.season !== "all") {
      return false;
    }
  }

  // 颜色筛选（非常简化：只按文本包含）
  if (currentColorFilter) {
    const color = (item.colorTag || "").toLowerCase();
    if (!color.includes(currentColorFilter)) return false;
  }

  const keyword = currentSearchKeyword.trim().toLowerCase();
  if (keyword) {
    const haystack = (
      (item.brand || "") +
      " " +
      (item.name || "") +
      " " +
      (item.colorTag || "") +
      " " +
      (item.material || "")
    )
      .toLowerCase()
      .replace(/\s+/g, " ");
    if (!haystack.includes(keyword)) return false;
  }

  return true;
}

// -------------------------- 衣橱网格渲染 --------------------------

function renderEmptyWardrobe() {
  wardrobeGridEl.innerHTML = `
    <div class="empty-state">
      <svg class="empty-illustration" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
        <path d="M16 28L32 16L48 28" fill="none" stroke="#DDDDDD" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M24 20C24 16.7 26.7 14 30 14C33.3 14 36 16.7 36 20C36 22.2 34.8 23.8 33 25" fill="none" stroke="#DDDDDD" stroke-width="2.2" stroke-linecap="round" />
        <line x1="14" y1="30" x2="50" y2="30" stroke="#E5E5E5" stroke-width="3" stroke-linecap="round" />
        <rect x="20" y="32" width="24" height="18" rx="4" fill="#F5F5F5" stroke="#E5E5E5" stroke-width="1.6"/>
      </svg>
      <p class="empty-title">衣橱空空如也</p>
      <p class="empty-subtitle">快去上传你的个人衣橱吧</p>
      <div class="empty-guide">
        <p class="empty-guide-title">上传指引</p>
        <ol class="empty-guide-steps">
          <li>点击右上角「＋ 添加单品」</li>
          <li>填写品牌、分类、季节等信息</li>
          <li>点击「选择图片」上传衣服照片，可智能抠图</li>
          <li>确认预览后点「使用此图」，再点「保存」</li>
        </ol>
      </div>
    </div>
  `;
}

function renderWardrobeGrid() {
  const filtered = items.filter(matchesFilters);
  if (filtered.length === 0) {
    renderEmptyWardrobe();
    return;
  }

  const order = ["top", "bottom", "shoes"];
  const labels = { top: "上装", bottom: "下装", shoes: "鞋履" };
  const sections = order.map((primary) => {
    const list = filtered.filter((item) => item.primaryCategory === primary);
    if (list.length === 0) return "";
    const title = `${labels[primary] || primary} · ${list.length}个`;
    const cardsHtml = list
      .map((item) => {
        const cpw = computeCPW(item);
        const cpwClass = getCPWClass(cpw);
        const cpwStr = `${formatCurrency(cpw)}/次`;
        const cpwClassName =
          cpwClass === "low"
            ? "card-cpw card-cpw--low"
            : cpwClass === "high"
              ? "card-cpw card-cpw--high"
              : "card-cpw";
        return `
          <article class="card" data-id="${item.id}">
            <div class="card-image-wrapper">
              ${
                item.imageData
                  ? `<img src="${item.imageData}" alt="${item.brand}" class="card-image" />`
                  : `<svg class="card-placeholder" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
                      <rect x="14" y="16" width="36" height="32" rx="6" fill="#FFFFFF" stroke="#E5E5E5" stroke-width="2"/>
                      <path d="M20 26L26 22L32 26L38 22L44 26" fill="none" stroke="#E5E5E5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>`
              }
            </div>
            <div class="card-meta">
              <div class="card-brand" title="${item.brand}">${item.brand}</div>
              <div class="card-line">
                <span class="card-size">${item.size || "--"}</span>
                <span class="${cpwClassName}">${cpwStr}</span>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
    return `
      <section class="wardrobe-category">
        <h3 class="wardrobe-category-title">${title}</h3>
        <div class="wardrobe-grid">${cardsHtml}</div>
      </section>
    `;
  });

  wardrobeGridEl.innerHTML = sections.filter(Boolean).join("");
}

// -------------------------- 详情 Sheet 行为 --------------------------

function openDetailSheet(itemId) {
  const item = items.find((it) => it.id === itemId);
  if (!item) return;
  currentDetailItemId = itemId;

  detailBrandEl.textContent = item.brand;
  const subtitle = [
    item.name,
    getPrimaryLabel(item.primaryCategory),
    item.secondaryCategory,
    item.size,
    item.colorTag,
  ]
    .filter(Boolean)
    .join(" · ");
  detailSubtitleEl.textContent = subtitle || "未填写详情";

  if (item.imageData) {
    detailImageEl.src = item.imageData;
    detailImageEl.classList.remove("hidden");
  } else {
    detailImageEl.src = "";
    detailImageEl.classList.add("hidden");
  }

  detailPriceEl.textContent = formatCurrency(item.price);
  detailPurchaseDateEl.textContent = item.purchaseDate || "未填写";
  detailSeasonEl.textContent = getSeasonLabel(item.season);
  detailMaterialEl.textContent = item.material || "未填写";
  detailWearCountEl.textContent = `${item.wearCount || 0} 次`;

  const cpw = computeCPW(item);
  const cpwClass = getCPWClass(cpw);
  const cpwText = `${formatCurrency(cpw)}/次`;
  detailCpwEl.textContent = cpwText;
  detailCpwEl.classList.remove("meta-cpw--low", "meta-cpw--high");
  if (cpwClass === "low") {
    detailCpwEl.classList.add("meta-cpw--low");
  } else if (cpwClass === "high") {
    detailCpwEl.classList.add("meta-cpw--high");
  }

  const nextWears = (item.wearCount || 0) + 1;
  const nextCPW = item.price / (nextWears || 1);
  detailCpwTrendTextEl.textContent = `当前累计穿着 ${
    item.wearCount || 0
  } 次，单次成本约为 ${cpwText}。如果今天再穿一次（共 ${
    nextWears
  } 次），CPW 将约降至 ${formatCurrency(nextCPW)}/次。`;

  detailOverlayEl.classList.remove("hidden");
}

function closeDetailSheet() {
  currentDetailItemId = null;
  detailOverlayEl.classList.add("hidden");
}

// 将当前单品记录到今日穿搭日志中，并进行 CPW +1 更新
function logWearForToday(itemId) {
  const dateStr = today.toISOString().slice(0, 10);
  if (!wearLog[dateStr]) {
    wearLog[dateStr] = { itemIds: [], outfitIds: [] };
  }
  if (!wearLog[dateStr].itemIds.includes(itemId)) {
    wearLog[dateStr].itemIds.push(itemId);
    saveWearLog();
  }
}

// -------------------------- 表单 Sheet 行为 --------------------------

function resetForm() {
  itemFormEl.reset();
  editingItemId = null;
  pendingImageData = null;
  secondaryCategorySelectEl.innerHTML =
    '<option value="" disabled selected>先选择一级分类</option>';
}

function openFormForNew() {
  resetForm();
  formTitleEl.textContent = "添加单品";
  formOverlayEl.classList.remove("hidden");
}

function openFormForEdit(itemId) {
  const item = items.find((it) => it.id === itemId);
  if (!item) return;
  resetForm();
  editingItemId = itemId;
  formTitleEl.textContent = "编辑单品";

  brandInputEl.value = item.brand || "";
  nameInputEl.value = item.name || "";
  primaryCategorySelectEl.value = item.primaryCategory || "";
  fillSecondaryOptions(item.primaryCategory);
  secondaryCategorySelectEl.value = item.secondaryCategory || "";
  seasonSelectEl.value = item.season || "all";
  colorInputEl.value = item.colorTag || "";
  priceInputEl.value = item.price || "";
  purchaseDateInputEl.value = item.purchaseDate || "";
  wearCountInputEl.value = item.wearCount || 0;
  sizeInputEl.value = item.size || "";
  materialInputEl.value = item.material || "";

  formOverlayEl.classList.remove("hidden");
}

function closeFormSheet() {
  formOverlayEl.classList.add("hidden");
  editingItemId = null;
  pendingImageData = null;
}

function fillSecondaryOptions(primary) {
  const list = SECONDARY_MAP[primary] || [];
  if (!list.length) {
    secondaryCategorySelectEl.innerHTML =
      '<option value="" disabled selected>该分类暂无子类</option>';
    return;
  }
  const options = list
    .map((name) => `<option value="${name}">${name}</option>`)
    .join("");
  secondaryCategorySelectEl.innerHTML =
    '<option value="" disabled selected>选择二级分类</option>' + options;
}

// -------------------------- Chart.js 统计图 --------------------------

function ensureCharts() {
  const ctx1 = valueUtilCanvas.getContext("2d");
  const ctx2 = categoryDonutCanvas.getContext("2d");

  if (!valueUtilChart) {
    valueUtilChart = new Chart(ctx1, {
      type: "bar",
      data: {
        labels: ["衣橱总价值", "平均利用率"],
        datasets: [
          {
            label: "资产分析",
            data: [0, 0],
            backgroundColor: ["#111827", "#B2E2F2"],
          },
        ],
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: {
          y: { beginAtZero: true },
        },
      },
    });
  }

  if (!categoryDonutChart) {
    categoryDonutChart = new Chart(ctx2, {
      type: "doughnut",
      data: {
        labels: ["上装", "下装", "鞋履"],
        datasets: [
          {
            data: [0, 0, 0],
            backgroundColor: [COLOR_TOP, COLOR_BOTTOM, COLOR_SHOES],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        plugins: {
          legend: {
            position: "bottom",
            labels: { boxWidth: 14, boxHeight: 14 },
          },
        },
        cutout: "60%",
      },
    });
  }
}

function updateCharts() {
  ensureCharts();

  const totalValue = items.reduce(
    (sum, it) => sum + (Number(it.price) || 0),
    0,
  );
  const totalWear = items.reduce(
    (sum, it) => sum + (Number(it.wearCount) || 0),
    0,
  );
  const count = items.length || 1;
  const avgWear = totalWear / count;
  const utilPercent = Math.min(100, (avgWear / 10) * 100);

  valueUtilChart.data.datasets[0].data = [
    Number(totalValue.toFixed(2)),
    Number(utilPercent.toFixed(1)),
  ];
  valueUtilChart.update();

  const countTop = items.filter((it) => it.primaryCategory === "top").length;
  const countBottom = items.filter(
    (it) => it.primaryCategory === "bottom",
  ).length;
  const countShoes = items.filter(
    (it) => it.primaryCategory === "shoes",
  ).length;

  categoryDonutChart.data.datasets[0].data = [
    countTop,
    countBottom,
    countShoes,
  ];
  categoryDonutChart.update();

  renderMostWorn();
}

/** 按穿着次数取各品类最常穿的一件，渲染到统计页三块区域 */
function renderMostWorn() {
  const slots = [
    { el: mostWornTopEl, primary: "top", label: "上装" },
    { el: mostWornBottomEl, primary: "bottom", label: "下装" },
    { el: mostWornShoesEl, primary: "shoes", label: "鞋履" },
  ];
  slots.forEach(({ el, primary }) => {
    if (!el) return;
    const list = items
      .filter((it) => it.primaryCategory === primary)
      .sort((a, b) => (b.wearCount || 0) - (a.wearCount || 0));
    const item = list[0] || null;
    if (!item) {
      el.innerHTML = '<p class="most-worn-empty">暂无数据</p>';
      return;
    }
    const wears = item.wearCount || 0;
    const thumb = item.imageData
      ? `<img src="${item.imageData}" alt="" class="most-worn-thumb" />`
      : '<div class="most-worn-placeholder"></div>';
    el.innerHTML = `
      <div class="most-worn-card">
        <div class="most-worn-thumb-wrap">${thumb}</div>
        <div class="most-worn-info">
          <span class="most-worn-brand">${escapeHtml(item.brand)}</span>
          <span class="most-worn-name">${escapeHtml(item.name || "")}</span>
          <span class="most-worn-count">穿着 ${wears} 次</span>
        </div>
      </div>
    `;
  });
}

// -------------------------- 搭配页面：渲染与创建 --------------------------

function renderOutfitList() {
  if (!outfits.length) {
    outfitListEl.innerHTML = `
      <p class="page-description">还没有穿搭方案，点击右上角「＋」从衣橱中创建一套搭配吧。</p>
    `;
    return;
  }

  const html = outfits
    .map((o) => {
      const outfitItems = o.itemIds
        .map((id) => items.find((it) => it.id === id))
        .filter(Boolean);
      const count = outfitItems.length;

      const thumbsHtml = outfitItems
        .map(
          (it) => `
          <div class="outfit-thumb-wrapper">
            ${
              it.imageData
                ? `<img src="${it.imageData}" alt="${it.brand}" class="outfit-thumb" />`
                : `<div style="width:60%;height:60%;border-radius:10px;background:#F3F4F6;"></div>`
            }
          </div>`,
        )
        .join("");

      return `
        <article class="outfit-card card" data-outfit-id="${o.id}">
          <div class="outfit-images">
            ${thumbsHtml}
          </div>
          <div class="outfit-meta">
            <span class="outfit-scene">${o.scene || "未命名场景"}</span>
            <span class="outfit-count">${count} 件单品</span>
          </div>
          <button type="button" class="outfit-delete-btn" data-outfit-id="${o.id}" aria-label="删除该搭配" title="删除">×</button>
        </article>
      `;
    })
    .join("");

  outfitListEl.innerHTML = html;
}

function openOutfitOverlay() {
  outfitSceneInputEl.value = "";
  outfitSelectListEl.innerHTML = "";

  // 生成选择列表：Checkbox + 缩略图 + 品牌 + CPW
  const html = items
    .map((item) => {
      const cpw = computeCPW(item);
      return `
        <label class="outfit-select-item">
          <input type="checkbox" class="outfit-checkbox" value="${item.id}" />
          <div class="outfit-select-thumb-wrapper">
            ${
              item.imageData
                ? `<img src="${item.imageData}" alt="${item.brand}" class="outfit-select-thumb" />`
                : `<div style="width:60%;height:60%;border-radius:8px;background:#F3F4F6;"></div>`
            }
          </div>
          <div class="outfit-select-meta">
            <span class="outfit-select-brand">${item.brand}</span>
            <span class="outfit-select-cpw">${formatCurrency(
              cpw,
            )}/次 · ${getPrimaryLabel(item.primaryCategory)}</span>
          </div>
        </label>
      `;
    })
    .join("");

  outfitSelectListEl.innerHTML = html;
  outfitOverlayEl.classList.remove("hidden");
}

function closeOutfitOverlay() {
  outfitOverlayEl.classList.add("hidden");
}

function handleSaveOutfit() {
  const checked = Array.from(
    outfitSelectListEl.querySelectorAll(".outfit-checkbox"),
  )
    .filter((input) => input.checked)
    .map((input) => Number(input.value));

  if (checked.length === 0 || checked.length > 4) {
    alert("请从衣橱中勾选 1–4 件单品。");
    return;
  }

  const scene = outfitSceneInputEl.value.trim() || "未命名场景";
  const outfit = {
    id: Date.now(),
    itemIds: checked,
    scene,
    createdAt: new Date().toISOString(),
  };
  outfits.push(outfit);
  saveOutfits();
  closeOutfitOverlay();
  renderOutfitList();
}

// -------------------------- 日历渲染 --------------------------

function renderCalendar() {
  const firstDay = new Date(currentYear, currentMonth, 1);
  const startWeekday = firstDay.getDay(); // 0-6
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const monthLabel = `${currentYear} 年 ${currentMonth + 1} 月`;
  calendarMonthLabelEl.textContent = monthLabel;

  const cells = [];
  for (let i = 0; i < startWeekday; i += 1) {
    cells.push({ empty: true });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({ empty: false, day: d });
  }

  const html = cells
    .map((cell) => {
      if (cell.empty) {
        return `<div class="calendar-cell calendar-cell--empty"></div>`;
      }
      const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}-${String(cell.day).padStart(2, "0")}`;
      const log = wearLog[dateStr];
      let thumbsHtml = "";
      if (log) {
        const thumbUrls = [];
        log.itemIds.forEach((id) => {
          const item = items.find((it) => it.id === id);
          if (item && item.imageData) thumbUrls.push(item.imageData);
        });
        log.outfitIds.forEach((oid) => {
          const outfit = outfits.find((o) => o.id === oid);
          if (outfit) {
            const ref = items.find((it) => it.id === outfit.itemIds[0]);
            if (ref && ref.imageData) thumbUrls.push(ref.imageData);
          }
        });
        thumbUrls.slice(0, 4).forEach((src) => {
          thumbsHtml += `<div class="calendar-thumb"><img src="${src}" alt="" /></div>`;
        });
      }

      return `
        <div class="calendar-cell" data-date="${dateStr}" role="button" tabindex="0">
          <span class="calendar-date">${cell.day}</span>
          <div class="calendar-thumbs">
            ${thumbsHtml}
          </div>
        </div>
      `;
    })
    .join("");

  calendarGridEl.innerHTML = html;
}

// 把今天的穿搭（单品或穿搭卡）记入 wearLog
function logOutfitForToday(outfitId) {
  const dateStr = today.toISOString().slice(0, 10);
  if (!wearLog[dateStr]) {
    wearLog[dateStr] = { itemIds: [], outfitIds: [] };
  }
  if (!wearLog[dateStr].outfitIds.includes(outfitId)) {
    wearLog[dateStr].outfitIds.push(outfitId);
    saveWearLog();
  }
}

// -------------------------- 日历 · 穿搭选择器（底部 Sheet） --------------------------
// 点击日历某日期后打开，从穿搭手册或衣橱单品中勾选，确认后写入 wearLog[dateStr]

function openCalendarPicker(dateStr) {
  calendarPickerDateStr = dateStr;
  const d = new Date(dateStr);
  calendarPickerDateEl.textContent = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  renderCalendarPickerContent();
  calendarPickerOverlayEl.classList.remove("hidden");
}

function closeCalendarPicker() {
  calendarPickerDateStr = null;
  calendarPickerOverlayEl.classList.add("hidden");
}

function renderCalendarPickerContent() {
  if (!calendarPickerDateStr) return;
  const log = wearLog[calendarPickerDateStr] || { itemIds: [], outfitIds: [] };

  // 穿搭手册：多选
  const outfitsHtml = outfits
    .map((o) => {
      const checked = log.outfitIds.includes(o.id) ? " checked" : "";
      const first = items.find((it) => it.id === o.itemIds[0]);
      const thumb = first && first.imageData
        ? `<img src="${first.imageData}" alt="" />`
        : "";
      return `
        <label class="calendar-picker-option card">
          <input type="checkbox" name="outfit" value="${o.id}"${checked} />
          <span class="calendar-picker-thumb">${thumb}</span>
          <span class="calendar-picker-label">${o.scene || "搭配"} · ${o.itemIds.length} 件</span>
        </label>
      `;
    })
    .join("");
  calendarPickerOutfitsEl.innerHTML = outfitsHtml || "<p class=\"muted\">暂无穿搭，请先在「搭配」页创建。</p>";

  // 衣橱单品：多选
  const itemsHtml = items
    .map((it) => {
      const checked = log.itemIds.includes(it.id) ? " checked" : "";
      const thumb = it.imageData
        ? `<img src="${it.imageData}" alt="" />`
        : "";
      const cpw = computeCPW(it);
      const cpwClass = getCPWClass(cpw);
      return `
        <label class="calendar-picker-option card">
          <input type="checkbox" name="item" value="${it.id}"${checked} />
          <span class="calendar-picker-thumb">${thumb}</span>
          <span class="calendar-picker-label">${it.brand} ${it.name || ""} · <span class="cpw-tag cpw-tag--${cpwClass}">¥${cpw.toFixed(1)}/次</span></span>
        </label>
      `;
    })
    .join("");
  calendarPickerItemsEl.innerHTML = itemsHtml || "<p class=\"muted\">暂无单品。</p>";
}

function handleCalendarPickerConfirm() {
  if (!calendarPickerDateStr) return;
  const outfitCheckboxes = calendarPickerOverlayEl.querySelectorAll('input[name="outfit"]:checked');
  const itemCheckboxes = calendarPickerOverlayEl.querySelectorAll('input[name="item"]:checked');
  const outfitIds = Array.from(outfitCheckboxes).map((el) => Number(el.value));
  const itemIds = Array.from(itemCheckboxes).map((el) => Number(el.value));

  wearLog[calendarPickerDateStr] = { itemIds, outfitIds };
  saveWearLog();
  closeCalendarPicker();
  renderCalendar();
}

// -------------------------- 灵感页：上传 + 色卡提取 + 保存 --------------------------
// 从图片中提取 3–5 个主色（Canvas 取像素 + 量化统计）

let currentExtractedPalette = []; // 当前一次提取的色值 [hex, ...]
let currentInspirationImageDataUrl = null; // 当前灵感图（保存时一并存入卡片）

/** 将 r,g,b 转为 #rrggbb */
function rgbToHex(r, g, b) {
  return (
    "#" +
    [r, g, b]
      .map((x) => {
        const h = Math.max(0, Math.min(255, Math.round(x))).toString(16);
        return h.length === 1 ? "0" + h : h;
      })
      .join("")
  );
}

/**
 * 从图片（img 元素或 dataURL）中提取主色调
 * 缩小绘制到 canvas，采样像素，按色相量化后统计出现次数，取前 5 个
 */
function extractMainColorsFromImage(source, maxColors = 5) {
  return new Promise((resolve, reject) => {
    const img = typeof source === "string" ? new Image() : source;
    if (typeof source === "string") {
      img.crossOrigin = "anonymous";
      img.onload = () => run();
      img.onerror = () => reject(new Error("图片加载失败"));
      img.src = source;
    } else {
      run();
    }

    function run() {
      const w = 80;
      const h = 80;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;

      const bucket = {};
      const step = 32; // 量化步长，减少色数
      for (let i = 0; i < data.length; i += 4) {
        const r = (data[i] / step) | 0;
        const g = (data[i + 1] / step) | 0;
        const b = (data[i + 2] / step) | 0;
        const a = data[i + 3];
        if (a < 128) continue;
        const key = `${r},${g},${b}`;
        bucket[key] = (bucket[key] || 0) + 1;
      }

      const sorted = Object.entries(bucket)
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxColors * 2);

      const colors = sorted.map(([key]) => {
        const [r, g, b] = key.split(",").map(Number);
        return rgbToHex((r + 0.5) * step, (g + 0.5) * step, (b + 0.5) * step);
      });

      resolve(colors.slice(0, maxColors));
    }
  });
}

function renderColorSwatches(hexList) {
  if (!colorSwatchesEl) return;
  colorSwatchesEl.innerHTML = hexList
    .map(
      (hex) => `
    <div class="color-swatch" style="background-color:${hex}" title="${hex}">
      <span class="color-swatch-hex">${hex}</span>
    </div>
  `,
    )
    .join("");
}

function renderSavedPalettes() {
  if (!savedPalettesListEl) return;
  if (!savedPalettes.length) {
    savedPalettesListEl.innerHTML = '<p class="muted">暂无已保存灵感，上传灵感图、提取色卡后可保存为「灵感卡片」方便搭配时参考。</p>';
    return;
  }
  savedPalettesListEl.innerHTML = savedPalettes
    .map((palette, index) => {
      const colors = palette.colors || [];
      const img = palette.imageDataUrl
        ? `<img src="${palette.imageDataUrl}" alt="" class="saved-inspiration-img" />`
        : '<div class="saved-inspiration-placeholder">无图</div>';
      const note = palette.note ? `<p class="saved-inspiration-note">${escapeHtml(palette.note)}</p>` : "";
      return `
    <div class="saved-inspiration-card" data-palette-index="${index}">
      <button type="button" class="saved-inspiration-delete" data-palette-index="${index}" aria-label="删除">×</button>
      <div class="saved-inspiration-image">${img}</div>
      ${note}
      <div class="saved-palette-swatches">${colors.map((hex) => `<span class="saved-palette-swatch" style="background-color:${hex}" title="${escapeHtml(hex)}"></span>`).join("")}</div>
      <p class="saved-palette-hexes">${colors.join(" ")}</p>
    </div>
  `;
    })
    .join("");
}

savedPalettesListEl?.addEventListener("click", (e) => {
  const btn = e.target.closest(".saved-inspiration-delete");
  if (!btn) return;
  const index = parseInt(btn.getAttribute("data-palette-index"), 10);
  if (Number.isNaN(index) || index < 0 || index >= savedPalettes.length) return;
  if (!window.confirm("确定删除这张灵感卡片？")) return;
  savedPalettes.splice(index, 1);
  savePalettes();
  renderSavedPalettes();
});

function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

function renderInspiration() {
  renderSavedPalettes();
}

// -------------------------- 事件绑定：顶部导航 / Tab 切换 --------------------------

searchInputEl.addEventListener("input", () => {
  currentSearchKeyword = searchInputEl.value || "";
  renderWardrobeGrid();
});

chipEls.forEach((chip) => {
  chip.addEventListener("click", () => {
    const season = chip.getAttribute("data-season");
    const color = chip.getAttribute("data-color");

    if (season) {
      chipEls.forEach((c) => {
        if (c.hasAttribute("data-season")) c.classList.remove("chip--active");
      });
      chip.classList.add("chip--active");
      currentSeasonFilter = season;
    }

    if (color) {
      if (currentColorFilter === color) {
        currentColorFilter = null;
        chip.classList.remove("chip--active");
      } else {
        currentColorFilter = color;
        chipEls.forEach((c) => {
          if (c.hasAttribute("data-color")) c.classList.remove("chip--active");
        });
        chip.classList.add("chip--active");
      }
    }

    renderWardrobeGrid();
  });
});

tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabButtons.forEach((b) => b.classList.remove("tab-btn--active"));
    btn.classList.add("tab-btn--active");

    const targetId = btn.getAttribute("data-target");
    const pages = [
      pageWardrobeEl,
      pageMatchingEl,
      pageCalendarEl,
      pageInspirationEl,
      pageStatsEl,
    ];
    pages.forEach((p) => p.classList.remove("page--active"));

    document.getElementById(targetId).classList.add("page--active");

    // 仅在衣橱页显示顶部搜索和筛选
    wardrobeToolbarEl.style.display =
      targetId === "page-wardrobe" ? "block" : "none";

    if (targetId === "page-stats") {
      updateCharts();
    } else if (targetId === "page-calendar") {
      renderCalendar();
    }
  });
});

// -------------------------- 事件绑定：衣橱卡片点击 -> 打开详情 --------------------------

wardrobeGridEl.addEventListener("click", (event) => {
  const cardEl = event.target.closest(".card");
  if (!cardEl) return;
  const id = Number(cardEl.getAttribute("data-id"));
  if (!id) return;
  openDetailSheet(id);
});

closeDetailBtn.addEventListener("click", () => {
  closeDetailSheet();
});

detailOverlayEl.addEventListener("click", (event) => {
  if (event.target === detailOverlayEl) {
    closeDetailSheet();
  }
});

wearTodayBtn.addEventListener("click", () => {
  if (!currentDetailItemId) return;
  const item = items.find((it) => it.id === currentDetailItemId);
  if (!item) return;
  item.wearCount = (item.wearCount || 0) + 1;
  saveItems();
  logWearForToday(item.id);
  renderWardrobeGrid();
  updateCharts();
  openDetailSheet(item.id);
});

editItemBtn.addEventListener("click", () => {
  if (!currentDetailItemId) return;
  const id = currentDetailItemId;
  closeDetailSheet();
  openFormForEdit(id);
});

deleteItemBtn.addEventListener("click", () => {
  if (!currentDetailItemId) return;
  const item = items.find((it) => it.id === currentDetailItemId);
  const name = item ? `${item.brand} ${item.name || ""}` : "";
  const ok = window.confirm(`确定要删除该单品吗？\n${name}`);
  if (!ok) return;
  items = items.filter((it) => it.id !== currentDetailItemId);
  saveItems();
  closeDetailSheet();
  renderWardrobeGrid();
  updateCharts();
});

// -------------------------- 添加 / 编辑 单品表单事件 --------------------------

addItemBtn.addEventListener("click", () => {
  openFormForNew();
});

cancelFormBtn.addEventListener("click", () => {
  closeFormSheet();
});

formOverlayEl.addEventListener("click", (event) => {
  if (event.target === formOverlayEl) {
    closeFormSheet();
  }
});

primaryCategorySelectEl.addEventListener("change", () => {
  const primary = primaryCategorySelectEl.value;
  fillSecondaryOptions(primary);
});

// 智能抠图上传入口：按钮点击 -> 触发隐藏的文件选择
smartUploadBtn.addEventListener("click", () => {
  imageInputEl.click();
});

function showCutoutState(stateId) {
  [cutoutStateProcessingEl, cutoutStatePreviewEl, cutoutStateCropEl].forEach((el) => {
    if (!el) return;
    el.classList.toggle("cutout-state--hidden", el.id !== stateId);
  });
}

function closeCutoutOverlay() {
  cutoutOverlayEl.classList.add("hidden");
  cutoutPreviewDataUrl = null;
  if (cutoutScanlineEl) cutoutScanlineEl.classList.add("cutout-scanline--paused");
  showCutoutState("cutoutStateProcessing");
}

// 智能抠图上传：抠图完成后进入预览，可「使用此图」「重新抠图」或「裁剪编辑」
imageInputEl.addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) {
    pendingImageData = null;
    return;
  }
  if (!file.type.startsWith("image/")) {
    alert("请选择图片文件。");
    imageInputEl.value = "";
    pendingImageData = null;
    return;
  }

  cutoutOverlayEl.classList.remove("hidden");
  showCutoutState("cutoutStateProcessing");
  if (cutoutScanlineEl) cutoutScanlineEl.classList.remove("cutout-scanline--paused");

  const reader = new FileReader();
  reader.onload = () => {
    const rawDataUrl = reader.result;
    if (typeof rawDataUrl !== "string") {
      closeCutoutOverlay();
      return;
    }
    removeBackgroundWithCanvas(rawDataUrl)
      .then((pngDataUrl) => {
        cutoutPreviewDataUrl = pngDataUrl;
        if (cutoutCanvasEl) {
          const img = new Image();
          img.onload = () => {
            const maxW = 280;
            const maxH = 200;
            let dw = img.width;
            let dh = img.height;
            if (dw > maxW || dh > maxH) {
              const scale = Math.min(maxW / dw, maxH / dh);
              dw = Math.round(dw * scale);
              dh = Math.round(dh * scale);
            }
            cutoutCanvasEl.width = dw;
            cutoutCanvasEl.height = dh;
            const ctx = cutoutCanvasEl.getContext("2d");
            ctx.clearRect(0, 0, dw, dh);
            ctx.drawImage(img, 0, 0, dw, dh);
          };
          img.src = pngDataUrl;
        }
        showCutoutState("cutoutStatePreview");
        if (cutoutPreviewImgEl) {
          cutoutPreviewImgEl.src = pngDataUrl;
          cutoutPreviewImgEl.style.filter = "brightness(1.1)";
          cutoutPreviewImgEl.style.mixBlendMode = "multiply";
        }
      })
      .catch((err) => {
        console.error("抠图失败", err);
        cutoutPreviewDataUrl = null;
        alert("背景移除失败，请重试或换一张图。");
        closeCutoutOverlay();
      });
  };
  reader.onerror = () => {
    pendingImageData = null;
    closeCutoutOverlay();
  };
  reader.readAsDataURL(file);
  imageInputEl.value = "";
});

document.getElementById("cutoutUseBtn")?.addEventListener("click", () => {
  pendingImageData = cutoutPreviewDataUrl || null;
  closeCutoutOverlay();
});

document.getElementById("cutoutRecropBtn")?.addEventListener("click", () => {
  cutoutPreviewDataUrl = null;
  closeCutoutOverlay();
  imageInputEl.click();
});

// 裁剪编辑：1:1 可拖拽选区
let cutoutCropImageData = null;
let cropRect = { x: 0, y: 0, size: 100 };
const CROP_CANVAS_SIZE = 280;

const CROP_HANDLE_R = 12;
const CROP_MIN_SIZE = 40;

function drawCropCanvas(img, rect) {
  if (!cutoutCropCanvasEl) return;
  const w = img.width;
  const h = img.height;
  const scale = Math.min(CROP_CANVAS_SIZE / w, CROP_CANVAS_SIZE / h);
  const dw = w * scale;
  const dh = h * scale;
  const ox = (CROP_CANVAS_SIZE - dw) / 2;
  const oy = (CROP_CANVAS_SIZE - dh) / 2;
  cutoutCropCanvasEl.width = CROP_CANVAS_SIZE;
  cutoutCropCanvasEl.height = CROP_CANVAS_SIZE;
  const ctx = cutoutCropCanvasEl.getContext("2d");
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(0, 0, CROP_CANVAS_SIZE, CROP_CANVAS_SIZE);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.drawImage(img, 0, 0, w, h, 0, 0, dw, dh);
  ctx.restore();
  const sx = ox + rect.x * scale;
  const sy = oy + rect.y * scale;
  const s = rect.size * scale;
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(sx, sy, s, s);
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.fillRect(0, 0, CROP_CANVAS_SIZE, sy);
  ctx.fillRect(0, sy, sx, s);
  ctx.fillRect(sx + s, sy, CROP_CANVAS_SIZE - (sx + s), s);
  ctx.fillRect(0, sy + s, CROP_CANVAS_SIZE, CROP_CANVAS_SIZE - (sy + s));
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 2;
  [[sx, sy], [sx + s, sy], [sx + s, sy + s], [sx, sy + s]].forEach(([cx, cy]) => {
    ctx.beginPath();
    ctx.arc(cx, cy, CROP_HANDLE_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
}

function getCanvasCoords(e) {
  const rect = cutoutCropCanvasEl.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    x: (clientX - rect.left) * (CROP_CANVAS_SIZE / rect.width),
    y: (clientY - rect.top) * (CROP_CANVAS_SIZE / rect.height),
  };
}

function hitCorner(canvasX, canvasY, sx, sy, s) {
  const corners = [[sx, sy], [sx + s, sy], [sx + s, sy + s], [sx, sy + s]];
  for (let i = 0; i < 4; i++) {
    const dx = canvasX - corners[i][0];
    const dy = canvasY - corners[i][1];
    if (dx * dx + dy * dy <= CROP_HANDLE_R * CROP_HANDLE_R) return i;
  }
  return -1;
}

document.getElementById("cutoutCropBtn")?.addEventListener("click", () => {
  if (!cutoutPreviewDataUrl) return;
  cutoutCropImageData = cutoutPreviewDataUrl;
  showCutoutState("cutoutStateCrop");
  const img = new Image();
  img.onload = () => {
    const w = img.width;
    const h = img.height;
    const size = Math.min(w, h);
    cropRect = { x: Math.max(0, (w - size) / 2), y: Math.max(0, (h - size) / 2), size };
    const scale = Math.min(CROP_CANVAS_SIZE / w, CROP_CANVAS_SIZE / h);
    const ox = (CROP_CANVAS_SIZE - w * scale) / 2;
    const oy = (CROP_CANVAS_SIZE - h * scale) / 2;
    drawCropCanvas(img, cropRect);
    let dragMode = null;
    let startCanvasX = 0;
    let startCanvasY = 0;
    let startRect = { x: 0, y: 0, size: 0 };
    let corner = -1;

    const onDown = (e) => {
      e.preventDefault();
      const { x: canvasX, y: canvasY } = getCanvasCoords(e);
      const sx = ox + cropRect.x * scale;
      const sy = oy + cropRect.y * scale;
      const s = cropRect.size * scale;
      corner = hitCorner(canvasX, canvasY, sx, sy, s);
      if (corner >= 0) {
        dragMode = "resize";
      } else if (canvasX >= sx && canvasX <= sx + s && canvasY >= sy && canvasY <= sy + s) {
        dragMode = "move";
      } else return;
      startCanvasX = canvasX;
      startCanvasY = canvasY;
      startRect = { x: cropRect.x, y: cropRect.y, size: cropRect.size };
    };

    const onMove = (e) => {
      if (!dragMode) return;
      e.preventDefault();
      const { x: canvasX, y: canvasY } = getCanvasCoords(e);
      const dx = (canvasX - startCanvasX) / scale;
      const dy = (canvasY - startCanvasY) / scale;
      if (dragMode === "move") {
        cropRect.x = Math.max(0, Math.min(w - cropRect.size, startRect.x + dx));
        cropRect.y = Math.max(0, Math.min(h - cropRect.size, startRect.y + dy));
      } else {
        const fx = corner === 0 || corner === 3 ? startRect.x + startRect.size : startRect.x;
        const fy = corner === 0 || corner === 1 ? startRect.y + startRect.size : startRect.y;
        let newSize;
        if (corner === 0) {
          newSize = Math.min(fx - (startRect.x + dx), fy - (startRect.y + dy));
        } else if (corner === 1) {
          newSize = Math.min((startRect.x + startRect.size + dx) - fx, fy - (startRect.y + dy));
        } else if (corner === 2) {
          newSize = Math.min((startRect.x + startRect.size + dx) - fx, (startRect.y + startRect.size + dy) - fy);
        } else {
          newSize = Math.min(fx - (startRect.x + dx), (startRect.y + startRect.size + dy) - fy);
        }
        newSize = Math.max(CROP_MIN_SIZE, Math.min(newSize, Math.min(w, h)));
        if (corner === 0) {
          cropRect.x = fx - newSize;
          cropRect.y = fy - newSize;
        } else if (corner === 1) {
          cropRect.x = fx;
          cropRect.y = fy - newSize;
        } else if (corner === 2) {
          cropRect.x = fx;
          cropRect.y = fy;
        } else {
          cropRect.x = fx - newSize;
          cropRect.y = fy;
        }
        cropRect.size = newSize;
      }
      drawCropCanvas(img, cropRect);
    };

    const onUp = () => {
      dragMode = null;
      corner = -1;
    };

    cutoutCropCanvasEl.addEventListener("mousedown", onDown);
    cutoutCropCanvasEl.addEventListener("mousemove", onMove);
    cutoutCropCanvasEl.addEventListener("mouseup", onUp);
    cutoutCropCanvasEl.addEventListener("mouseleave", onUp);
    cutoutCropCanvasEl.addEventListener("touchstart", onDown, { passive: false });
    cutoutCropCanvasEl.addEventListener("touchmove", onMove, { passive: false });
    cutoutCropCanvasEl.addEventListener("touchend", onUp);
  };
  img.src = cutoutPreviewDataUrl;
});

document.getElementById("cutoutCropConfirmBtn")?.addEventListener("click", () => {
  if (!cutoutCropImageData) return;
  const img = new Image();
  img.onload = () => {
    const { x, y, size } = cropRect;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, x, y, size, size, 0, 0, size, size);
    cutoutPreviewDataUrl = canvas.toDataURL("image/png");
    if (cutoutPreviewImgEl) cutoutPreviewImgEl.src = cutoutPreviewDataUrl;
    showCutoutState("cutoutStatePreview");
  };
  img.src = cutoutCropImageData;
});

document.getElementById("cutoutCropCancelBtn")?.addEventListener("click", () => {
  showCutoutState("cutoutStatePreview");
});

itemFormEl.addEventListener("submit", (event) => {
  event.preventDefault();

  const brand = brandInputEl.value.trim() || "未命名品牌";
  const name = nameInputEl.value.trim();
  let primaryCategory = primaryCategorySelectEl.value;
  let secondaryCategory = secondaryCategorySelectEl.value;
  const season = seasonSelectEl.value || "all";
  const colorTag = colorInputEl.value.trim().toLowerCase();
  const price = Number(priceInputEl.value) || 0;
  const purchaseDate = purchaseDateInputEl.value || "";
  const wearCount = Number(wearCountInputEl.value) || 0;
  const size = sizeInputEl.value.trim();
  const material = materialInputEl.value.trim();

  if (!primaryCategory) {
    alert("请至少选择一级分类。");
    return;
  }
  if (!secondaryCategory) {
    const options = SECONDARY_MAP[primaryCategory];
    secondaryCategory = options && options.length ? options[0] : "其他";
  }

  const base = {
    brand,
    name,
    primaryCategory,
    secondaryCategory,
    season,
    colorTag,
    price,
    purchaseDate,
    wearCount,
    size,
    material,
  };

  if (editingItemId) {
    const index = items.findIndex((it) => it.id === editingItemId);
    if (index !== -1) {
      items[index] = {
        ...items[index],
        ...base,
        imageData: pendingImageData || items[index].imageData || null,
      };
    }
  } else {
    const newItem = {
      id: Date.now(),
      ...base,
      imageData: pendingImageData || null,
    };
    items.push(newItem);
  }

  saveItems();
  closeFormSheet();
  renderWardrobeGrid();
  updateCharts();
});

// -------------------------- 搭配页事件绑定 --------------------------

addOutfitBtn.addEventListener("click", () => {
  if (!items.length) {
    alert("请先在「衣橱」中添加一些单品。");
    return;
  }
  openOutfitOverlay();
});

cancelOutfitBtn.addEventListener("click", () => {
  closeOutfitOverlay();
});

outfitOverlayEl.addEventListener("click", (event) => {
  if (event.target === outfitOverlayEl) {
    closeOutfitOverlay();
  }
});

saveOutfitBtn.addEventListener("click", () => {
  handleSaveOutfit();
});

// 点击穿搭卡片：将该搭配记为“今日穿搭”；点击「删除」则删除该搭配
outfitListEl.addEventListener("click", (event) => {
  const deleteBtn = event.target.closest(".outfit-delete-btn");
  if (deleteBtn) {
    event.preventDefault();
    event.stopPropagation();
    const id = Number(deleteBtn.getAttribute("data-outfit-id"));
    if (!id) return;
    const ok = window.confirm("确定要删除这套搭配吗？");
    if (!ok) return;
    outfits = outfits.filter((o) => o.id !== id);
    saveOutfits();
    renderOutfitList();
    renderCalendar();
    return;
  }
  const cardEl = event.target.closest(".outfit-card");
  if (!cardEl) return;
  const id = Number(cardEl.getAttribute("data-outfit-id"));
  if (!id) return;
  logOutfitForToday(id);
  saveWearLog();
  renderCalendar();
});

// -------------------------- 日历翻页事件 --------------------------

prevMonthBtn.addEventListener("click", () => {
  if (currentMonth === 0) {
    currentMonth = 11;
    currentYear -= 1;
  } else {
    currentMonth -= 1;
  }
  renderCalendar();
});

nextMonthBtn.addEventListener("click", () => {
  if (currentMonth === 11) {
    currentMonth = 0;
    currentYear += 1;
  } else {
    currentMonth += 1;
  }
  renderCalendar();
});

// 点击日历格子：打开穿搭选择器（底部 Sheet），确认后该日期的缩略图实时渲染在格子里
calendarGridEl.addEventListener("click", (event) => {
  const cell = event.target.closest(".calendar-cell[data-date]");
  if (!cell) return;
  const dateStr = cell.getAttribute("data-date");
  if (dateStr) openCalendarPicker(dateStr);
});

calendarPickerConfirmBtn.addEventListener("click", handleCalendarPickerConfirm);

calendarPickerOverlayEl.addEventListener("click", (event) => {
  if (event.target === calendarPickerOverlayEl) closeCalendarPicker();
});

// -------------------------- 灵感页：上传 · 提取色卡 · 保存 --------------------------

if (inspirationUploadBtn && inspirationImageInput) {
  inspirationUploadBtn.addEventListener("click", () => {
    inspirationImageInput.click();
  });
}

if (inspirationImageInput) {
  inspirationImageInput.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file || !file.type.startsWith("image/")) {
      if (file) alert("请选择图片文件。");
      inspirationImageInput.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      if (typeof dataUrl !== "string") return;
      if (inspirationPreviewImgEl) {
        inspirationPreviewImgEl.src = dataUrl;
        inspirationPreviewImgEl.onload = () => {
          extractMainColorsFromImage(dataUrl, 5)
            .then((colors) => {
              currentExtractedPalette = colors;
              currentInspirationImageDataUrl = dataUrl;
              renderColorSwatches(colors);
              if (inspirationImagePreviewEl) inspirationImagePreviewEl.classList.remove("hidden");
              if (inspirationColorResultEl) inspirationColorResultEl.classList.remove("hidden");
              if (inspirationNoteInputEl) inspirationNoteInputEl.value = "";
            })
            .catch((err) => {
              console.error(err);
              alert("色卡提取失败，请换一张图片重试。");
            });
        };
      }
    };
    reader.readAsDataURL(file);
    inspirationImageInput.value = "";
  });
}

if (savePaletteBtn) {
  savePaletteBtn.addEventListener("click", () => {
    if (!currentExtractedPalette.length) {
      alert("请先上传灵感图并完成色卡提取。");
      return;
    }
    const note = inspirationNoteInputEl?.value?.trim() || "";
    let imageDataUrl = currentInspirationImageDataUrl || null;
    const payload = {
      colors: currentExtractedPalette.slice(),
      imageDataUrl,
      note,
      createdAt: new Date().toISOString(),
    };
    try {
      savedPalettes.push(payload);
      savePalettes();
      renderSavedPalettes();
      currentExtractedPalette = [];
      currentInspirationImageDataUrl = null;
      if (inspirationImagePreviewEl) inspirationImagePreviewEl.classList.add("hidden");
      if (inspirationColorResultEl) inspirationColorResultEl.classList.add("hidden");
      if (inspirationPreviewImgEl) inspirationPreviewImgEl.src = "";
      if (inspirationNoteInputEl) inspirationNoteInputEl.value = "";
      alert("已保存灵感卡片。");
    } catch (err) {
      if (err && err.name === "QuotaExceededError") {
        savedPalettes.pop();
        payload.imageDataUrl = null;
        savedPalettes.push(payload);
        try {
          savePalettes();
          renderSavedPalettes();
          currentExtractedPalette = [];
          currentInspirationImageDataUrl = null;
          if (inspirationImagePreviewEl) inspirationImagePreviewEl.classList.add("hidden");
          if (inspirationColorResultEl) inspirationColorResultEl.classList.add("hidden");
          if (inspirationPreviewImgEl) inspirationPreviewImgEl.src = "";
          if (inspirationNoteInputEl) inspirationNoteInputEl.value = "";
          alert("已保存色卡与备注，图片因存储空间不足未保存。");
        } catch (e2) {
          savedPalettes.pop();
          alert("保存失败，请稍后重试。");
        }
      } else {
        savedPalettes.pop();
        alert("保存失败，请稍后重试。");
      }
    }
  });
}

document.getElementById("cancelPaletteBtn")?.addEventListener("click", () => {
  currentExtractedPalette = [];
  currentInspirationImageDataUrl = null;
  if (inspirationImagePreviewEl) inspirationImagePreviewEl.classList.add("hidden");
  if (inspirationColorResultEl) inspirationColorResultEl.classList.add("hidden");
  if (inspirationPreviewImgEl) inspirationPreviewImgEl.src = "";
});

// 灵感智能问答：根据关键词返回简短搭配/配色建议（可后续接入真实 API）
function getInspirationReply(question) {
  const q = (question || "").trim().toLowerCase();
  if (!q) return "请输入您的问题，例如：这几种颜色怎么搭？";
  if (/颜色|色卡|配色|怎么搭|如何搭|搭配/.test(q)) {
    return savedPalettes.length
      ? "根据您保存的色卡，建议：选一个主色做上装或外套，其余作为下装或配饰；同色系更稳，对比色更出挑。"
      : "先上传灵感图提取色卡并保存，即可获得更贴合您色卡的建议。通用建议：同色系显高级，邻近色和谐，小面积撞色可点睛。";
  }
  if (/秋冬|冬天|冷/.test(q)) {
    return "秋冬搭配建议：深色为主（黑、灰、棕、藏青），用围巾、内搭或配饰做亮色点缀；材质上针织、毛呢、羽绒叠穿更有层次。";
  }
  if (/春夏|夏天|热/.test(q)) {
    return "春夏搭配建议：浅色、马卡龙色更清爽；棉麻、薄衬衫、T恤叠穿；注意透气与防晒，配饰选草帽、帆布包等。";
  }
  if (/上班|通勤|正式/.test(q)) {
    return "通勤建议：上装选衬衫、西装、针织；下装西裤、直筒裤、A字裙；颜色以中性色为主，鞋履选皮鞋、乐福鞋或简约运动鞋。";
  }
  if (/休闲|日常|出门/.test(q)) {
    return "休闲搭配：T恤/卫衣 + 牛仔裤/阔腿裤/短裤；色系统一即可，可加帽子、帆布包；鞋选运动鞋、帆布鞋、板鞋。";
  }
  return "可以从「颜色搭配」「秋冬/春夏」「通勤/休闲」等方向提问，我会给简短建议。也可先保存色卡，再问「这几种颜色怎么搭」。";
}

if (inspirationQASendBtn && inspirationQAInputEl && inspirationQAReplyEl) {
  inspirationQASendBtn.addEventListener("click", () => {
    const question = inspirationQAInputEl.value.trim();
    const reply = getInspirationReply(question);
    inspirationQAReplyEl.innerHTML = `<p class="inspiration-qa-answer">${reply}</p>`;
    inspirationQAReplyEl.classList.remove("hidden");
  });
}

// -------------------------- 初始化入口 --------------------------

window.addEventListener("DOMContentLoaded", () => {
  loadFromStorage();
  renderWardrobeGrid();
  renderOutfitList();
  renderInspiration();
  ensureCharts();
  updateCharts();
  renderCalendar();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
});

