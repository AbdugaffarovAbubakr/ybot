require('dotenv').config();

const MONGO_URL = process.env.MONGO_URL;
if (!MONGO_URL) {
  console.error('MONGO_URL is missing. Set it in .env');
  process.exit(1);
}

const { Telegraf, Markup, session } = require('telegraf');
const dataStore = require('./dataStore');
const adminStore = require('./adminStore');

const http = require('http');

const PORT = process.env.PORT || 3001;

http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Bot is running');
}).listen(PORT, () => {
  console.log(`HTTP server running on port ${PORT}`);
});

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error('BOT_TOKEN is missing. Set it in .env');
  process.exit(1);
}

const PAGE_SIZE = 20;
const BACK_LABEL = '\u{1F519} Orqaga';
const PREV_LABEL = '\u2B05\uFE0F Oldingi';
const NEXT_LABEL = 'Keyingi \u27A1\uFE0F';
const ADMIN_PANEL_LABEL = '\u{1F451} Admin panel';
const ROLE_MAHALLA = 'Mahalla raisi';
const ROLE_YOSHLAR = 'Yoshlar yetakchisi';
const ROLE_BY_KEY = {
  mahalla_rais: ROLE_MAHALLA,
  yoshlar_yetakchisi: ROLE_YOSHLAR,
};

const bot = new Telegraf(BOT_TOKEN);
bot.use(
  session({
    defaultSession: () => ({}),
  })
);

function normalizeId(id) {
  return String(id || '').trim();
}

async function resolveUserLabel(ctx, userId) {
  const id = normalizeId(userId);
  if (!id) return '';
  try {
    const chat = await ctx.telegram.getChat(id);
    if (chat && chat.username) return `@${chat.username}`;
    const name = [chat && chat.first_name, chat && chat.last_name].filter(Boolean).join(' ');
    return name || id;
  } catch (err) {
    return id;
  }
}

function formatIdLabel(id, label) {
  if (!label || label === id) return id;
  return `${label} (${id})`;
}

const ADMIN_WELCOME = `👑 XUSH KELIBSIZ, ADMINISTRATOR! 👑

🛡 Boshqaruv paneliga muvaffaqiyatli kirdingiz

━━━━━━━━━━━━━━━━━━━━━━━
🇺🇿 YOSHLAR ISHLARI AGENTLIGI
🗂 Hududiy boshqaruv

💻 Mahalladagi yoshlar yetakchilari faoliyatini muvofiqlashtirish 
va metodologik ta’minlash bo‘limi

━━━━━━━━━━━━━━━━━━━━━━━
👤 Bo‘lim boshlig‘i:
▫️ Sultonov Ulug‘bek Olimovich
📞 +998914078000

👤 Bosh mutaxassislar:
▫️ Shodiyev Nuriddin Ro'ziqulovich
📞 +998994763221

▫️ Ishchanov Umrbek Qurbonboy o‘g‘li
📞 +998998987773

▫️ Qayumov Shahzod Erkin o‘g‘li
📞 +998952207090

▫️Davronbek Meliqo'ziyev Qurbonboyevich
📞 +998999445777

💼 Yordamchi xodim
▫️ Abdug'apparov Abubakir Abduqahhor o'g'li
📞 +998913553122

⚙️ Admin huquqlari faol`;

const USER_WELCOME = `👤 XUSH KELIBSIZ, FOYDALANUVCHI! 👤

━━━━━━━━━━━━━━━━━━━━━━━
🇺🇿 YOSHLAR ISHLARI AGENTLIGI

💻 Mahalladagi yoshlar yetakchilari faoliyatini muvofiqlashtirish 
va metodologik ta’minlash bo‘limi.

━━━━━━━━━━━━━━━━━━━━━━━
👤 Bo‘lim boshlig‘i:
▫️ Sultonov Ulug‘bek Olimovich
📞 +998914078000

👤 Bosh mutaxassislar:
▫️ Shodiyev Nuriddin Ro'ziqulovich
📞 +998994763221

▫️ Ishchanov Umrbek Qurbonboy o‘g‘li
📞 +998998987773

▫️ Qayumov Shahzod Erkin o‘g‘li
📞 +998952207090

▫️Davronbek Meliqo'ziyev Qurbonboyevich
📞 +998999445777

💼 Yordamchi xodim
▫️ Abdug'apparov Abubakir Abduqahhor o'g'li
📞 +998913553122

⚙️ Foydalanuvchi huquqlari faol`;

function isSkip(text) {
  const t = String(text || '').trim().toLowerCase();
  return t == '-' || t == 'skip';
}

function truncate(text, max) {
  const t = String(text || '');
  if (!max || t.length <= max) return t;
  if (max <= 3) return t.slice(0, max);
  return t.slice(0, max - 3) + '...';
}

async function answerCb(ctx) {
  if (ctx.answerCbQuery) {
    try {
      await ctx.answerCbQuery();
    } catch (err) {
      // ignore
    }
  }
}

async function safeEditOrReply(ctx, text, extra) {
  if (ctx.updateType === 'callback_query') {
    try {
      return await ctx.editMessageText(text, extra);
    } catch (err) {
      // ignore and fallback
    }
  }
  return ctx.reply(text, extra);
}

function buildListKeyboard(items, itemPrefix, backCb, extraRows) {
  const rows = items.map((label, i) => [Markup.button.callback(label, `${itemPrefix}:${i}`)]);
  if (extraRows && extraRows.length) rows.push(...extraRows);
  if (backCb) rows.push([Markup.button.callback(BACK_LABEL, backCb)]);
  return Markup.inlineKeyboard(rows);
}

function buildPagedKeyboard(items, options) {
  const page = options.page || 0;
  const pageSize = options.pageSize || PAGE_SIZE;
  const itemPrefix = options.itemPrefix;
  const pagePrefix = options.pagePrefix;
  const backCb = options.backCb;
  const extraRows = options.extraRows || [];

  const start = page * pageSize;
  const pageItems = items.slice(start, start + pageSize);
  const rows = pageItems.map((label, i) => [
    Markup.button.callback(label, `${itemPrefix}:${start + i}`),
  ]);

  const nav = [];
  if (page > 0) nav.push(Markup.button.callback(PREV_LABEL, `${pagePrefix}:${page - 1}`));
  if (start + pageSize < items.length) nav.push(Markup.button.callback(NEXT_LABEL, `${pagePrefix}:${page + 1}`));
  if (nav.length) rows.push(nav);

  if (extraRows.length) rows.push(...extraRows);
  if (backCb) rows.push([Markup.button.callback(BACK_LABEL, backCb)]);

  return Markup.inlineKeyboard(rows);
}

function buildPagedTwoColumnKeyboard(items, options) {
  const page = options.page || 0;
  const pageSize = options.pageSize || PAGE_SIZE;
  const itemPrefix = options.itemPrefix;
  const pagePrefix = options.pagePrefix;
  const backCb = options.backCb;
  const extraRows = options.extraRows || [];

  const start = page * pageSize;
  const pageItems = items.slice(start, start + pageSize);

  const rows = [];
  for (let i = 0; i < pageItems.length; i += 2) {
    const leftIndex = start + i;
    const row = [Markup.button.callback(pageItems[i], `${itemPrefix}:${leftIndex}`)];
    if (pageItems[i + 1]) {
      const rightIndex = start + i + 1;
      row.push(Markup.button.callback(pageItems[i + 1], `${itemPrefix}:${rightIndex}`));
    }
    rows.push(row);
  }

  const nav = [];
  if (page > 0) nav.push(Markup.button.callback(PREV_LABEL, `${pagePrefix}:${page - 1}`));
  if (start + pageSize < items.length) nav.push(Markup.button.callback(NEXT_LABEL, `${pagePrefix}:${page + 1}`));
  if (nav.length) rows.push(nav);

  if (extraRows.length) rows.push(...extraRows);
  if (backCb) rows.push([Markup.button.callback(BACK_LABEL, backCb)]);

  return Markup.inlineKeyboard(rows);
}

function buildTwoColumnKeyboard(labels, cbPrefix, backCb, extraRows) {
  const rows = [];
  for (let i = 0; i < labels.length; i += 2) {
    const row = [Markup.button.callback(labels[i].label, `${cbPrefix}:${labels[i].value}`)];
    if (labels[i + 1]) {
      row.push(Markup.button.callback(labels[i + 1].label, `${cbPrefix}:${labels[i + 1].value}`));
    }
    rows.push(row);
  }
  if (extraRows && extraRows.length) rows.push(...extraRows);
  if (backCb) rows.push([Markup.button.callback(BACK_LABEL, backCb)]);
  return Markup.inlineKeyboard(rows);
}

function buildRoleKeyboard(includeSkip) {
  const rows = [
    [Markup.button.callback(ROLE_MAHALLA, 'emp:role:mahalla_rais')],
    [Markup.button.callback(ROLE_YOSHLAR, 'emp:role:yoshlar_yetakchisi')],
  ];
  if (includeSkip) {
    rows.push([Markup.button.callback('O\'zgarmasin', 'emp:role:skip')]);
  }
  return Markup.inlineKeyboard(rows);
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function normalizeText(value, fallback) {
  const t = String(value || '').trim();
  return t ? t : fallback;
}

function normalizePhone(value) {
  const t = String(value || '').trim();
  return t ? t : '+998';
}

function ensureMfy(name) {
  const t = normalizeText(name, 'Nomalum');
  if (t === 'Nomalum') return t;
  if (/mfy/i.test(t)) return t;
  return `${t} MFY`;
}

function dmsToDecimal(deg, min, sec, negative) {
  const d = Math.abs(parseFloat(deg));
  const m = Math.abs(parseFloat(min));
  const s = Math.abs(parseFloat(sec));
  if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(s)) return null;
  let val = d + m / 60 + s / 3600;
  if (negative) val = -val;
  return val;
}

function parseDmsLocation(raw) {
  const s = String(raw || '');
  const nums = s.match(/[-+]?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 6) return null;
  const negLat = /[Ss]/.test(s) || parseFloat(nums[0]) < 0;
  const negLon = /[Ww]/.test(s) || parseFloat(nums[3]) < 0;
  const lat = dmsToDecimal(nums[0], nums[1], nums[2], negLat);
  const lon = dmsToDecimal(nums[3], nums[4], nums[5], negLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

function parseLatLon(raw) {
  if (!raw) return null;
  const s = String(raw || '').trim();
  if (!s) return null;

  const dms = parseDmsLocation(s);
  if (dms) return dms;

  const nums = s.match(/[-+]?\d+(?:[.,]\d+)?/g);
  if (!nums || nums.length < 2) return null;

  const lat = parseFloat(nums[0].replace(',', '.'));
  const lon = parseFloat(nums[1].replace(',', '.'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

function toDms(value, isLat) {
  if (!Number.isFinite(value)) return null;
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFull = (abs - deg) * 60;
  const min = Math.floor(minFull);
  const sec = (minFull - min) * 60;
  const dir = isLat ? (value >= 0 ? 'N' : 'S') : (value >= 0 ? 'E' : 'W');
  return `${deg}°${String(min).padStart(2, '0')}'${sec.toFixed(1)}"${dir}`;
}

function buildMapsLink(lat, lon) {
  const latStr = Number.isFinite(lat) ? lat.toFixed(6) : '';
  const lonStr = Number.isFinite(lon) ? lon.toFixed(6) : '';
  if (!latStr || !lonStr) return '';
  return `https://www.google.com/maps?q=${latStr},${lonStr}`;
}

function formatEmployee(emp, index) {
  const lines = [];
  if (index != null) lines.push(`${index}.`);
  lines.push(`FIO: ${emp.fio || '-'}`);
  lines.push(`Phone: ${emp.phone || '-'}`);
  lines.push(`Location: ${emp.location || '-'}`);
  lines.push(`ID: ${emp.id || '-'}`);
  return lines.join('\n');
}

function formatEmployeeCard(emp) {
  const lavozimi = escapeHtml(normalizeText(emp.lavozimi, ROLE_YOSHLAR));
  const fio = escapeHtml(normalizeText(emp.fio, 'Nomalum'));
  const phone = escapeHtml(normalizePhone(emp.phone));

  const lines = [
    `🏢 Lavozimi: ${lavozimi}`,
    `👤 FIO: ${fio}`,
    `📞 Tel: ${phone}`,
  ];

  return lines.join('\n');
}

function formatNeighborhoodLocation(neighborhood, employees) {
  const rawNeighborhood = normalizeText(neighborhood && neighborhood.location, '');

  const formatRaw = (raw) => {
    const location = parseLatLon(raw);
    if (location) {
      const mapsLink = buildMapsLink(location.lat, location.lon);
      if (mapsLink) {
        return `📍 Mahalla joylashuvi: <a href="${mapsLink}">Lokatsiya</a>`;
      }
    }
    return `📍 Mahalla joylashuvi: ${escapeHtml(raw)}`;
  };

  if (rawNeighborhood) {
    return formatRaw(rawNeighborhood);
  }

  if (!Array.isArray(employees) || !employees.length) return '';

  let fallbackRaw = '';
  for (const emp of employees) {
    const raw = normalizeText(emp && emp.location, '');
    if (!raw) continue;
    const location = parseLatLon(raw);
    if (location) {
      const mapsLink = buildMapsLink(location.lat, location.lon);
      if (mapsLink) {
        return `📍 Mahalla joylashuvi: <a href="${mapsLink}">Lokatsiya</a>`;
      }
    }
    if (!fallbackRaw) fallbackRaw = raw;
  }

  return fallbackRaw ? formatRaw(fallbackRaw) : '';
}

function generateId() {
  const now = Date.now().toString();
  const rand = Math.floor(Math.random() * 1000000).toString().padStart(6, '0');
  return now + rand;
}

async function canManageRegion(ctx, regionKey) {
  const userId = normalizeId(ctx.from && ctx.from.id);
  if (!userId) return false;
  if (await adminStore.isSuperAdmin(userId)) return true;
  const adminRegion = await adminStore.getAdminRegion(userId);
  return adminRegion === regionKey;
}

async function loadEmployeesFromSession(ctx) {
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;
  const neighborhoodName = ctx.session.neighborhoodName;
  if (!regionKey || !districtName || !neighborhoodName) return null;

  const region = await dataStore.readRegion(regionKey);
  const districtData = region.districts && region.districts[districtName];
  const neighborhoodData = districtData && districtData.neighborhoods && districtData.neighborhoods[neighborhoodName];
  const employees = neighborhoodData && Array.isArray(neighborhoodData.employees) ? neighborhoodData.employees : [];

  return {
    regionKey,
    districtName,
    neighborhoodName,
    region,
    district: districtData,
    neighborhood: neighborhoodData,
    employees,
  };
}

async function showRegions(ctx) {
  const regions = await dataStore.listRegions();
  const labels = regions.map((r) => ({
    label: `${r.name} (${r.districtCount})`,
    value: r.key,
  }));
  const userId = normalizeId(ctx.from && ctx.from.id);
  const isSuper = await adminStore.isSuperAdmin(userId);
  const extraRows = isSuper ? [[Markup.button.callback(ADMIN_PANEL_LABEL, 'admin:panel')]] : [];
  const text = 'Hududni tanlang:';
  return safeEditOrReply(ctx, text, buildTwoColumnKeyboard(labels, 'r', null, extraRows));
}

async function showDistricts(ctx, regionKey) {
  const region = await dataStore.readRegion(regionKey);
  const districtNames = Object.keys(region.districts || {});

  ctx.session.regionKey = regionKey;
  ctx.session.regionName = region.name || regionKey;
  ctx.session.districtName = null;
  ctx.session.neighborhoodName = null;
  const canManage = await canManageRegion(ctx, regionKey);

  if (!districtNames.length) {
    const kb = Markup.inlineKeyboard([[Markup.button.callback(BACK_LABEL, 'back:regions')]]);
    return safeEditOrReply(ctx, 'Tuman/shahar topilmadi.', kb);
  }

  const text = `${region.name}
Tuman/shaharni tanlang:`;
  const labels = districtNames.map((name, i) => {
    const district = region.districts && region.districts[name];
    const count = district && district.neighborhoods ? Object.keys(district.neighborhoods).length : 0;
    return { label: `${name} (${count})`, value: i };
  });
  const actionRow = canManage
    ? [
        Markup.button.callback(BACK_LABEL, 'back:regions'),
        Markup.button.callback('Tuman nomi', 'district:rename_menu'),
      ]
    : [Markup.button.callback(BACK_LABEL, 'back:regions')];
  const keyboard = buildTwoColumnKeyboard(labels, 'd', null, [actionRow]);
  return safeEditOrReply(ctx, text, keyboard);
}

async function showNeighborhoods(ctx, page) {
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;

  if (!regionKey || !districtName) {
    return showRegions(ctx);
  }

  const region = await dataStore.readRegion(regionKey);
  const district = region.districts && region.districts[districtName];
  if (!district) {
    return showDistricts(ctx, regionKey);
  }

  const neighborhoodNames = Object.keys(district.neighborhoods || {});
  ctx.session.neighborhoodName = null;

  if (!neighborhoodNames.length) {
    const kb = Markup.inlineKeyboard([[Markup.button.callback(BACK_LABEL, 'back:districts')]]);
    return safeEditOrReply(ctx, 'Mahalla topilmadi.', kb);
  }

  const text = `${region.name}
${districtName}
Mahallani tanlang (${neighborhoodNames.length} ta):`;
  const canManage = await canManageRegion(ctx, regionKey);
  const isSuper = await adminStore.isSuperAdmin(normalizeId(ctx.from && ctx.from.id));
  const actionRow = canManage
    ? [
        Markup.button.callback(BACK_LABEL, 'back:districts'),
        Markup.button.callback('Mahalla nomi', 'neigh:rename_menu'),
      ]
    : [Markup.button.callback(BACK_LABEL, 'back:districts')];
  const extraRows = [];
  if (isSuper) {
    extraRows.push([
      Markup.button.callback('Mahalla qo\'shish', 'neigh:add'),
      Markup.button.callback('Mahalla o\'chirish', 'neigh:delete_menu'),
    ]);
  }
  extraRows.push(actionRow);
  const keyboard = buildPagedTwoColumnKeyboard(neighborhoodNames, {
    page: page || 0,
    pageSize: PAGE_SIZE,
    itemPrefix: 'n',
    pagePrefix: 'npage',
    extraRows,
  });

  return safeEditOrReply(ctx, text, keyboard);
}

async function showNeighborhoodRenameList(ctx, page) {
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;

  if (!regionKey || !districtName) {
    return showRegions(ctx);
  }

  if (!(await canManageRegion(ctx, regionKey))) {
    return ctx.reply('Sizda ruxsat yoq.');
  }

  const region = await dataStore.readRegion(regionKey);
  const district = region.districts && region.districts[districtName];
  if (!district) {
    return showDistricts(ctx, regionKey);
  }

  const neighborhoodNames = Object.keys(district.neighborhoods || {});
  if (!neighborhoodNames.length) {
    const kb = Markup.inlineKeyboard([[Markup.button.callback(BACK_LABEL, 'back:neighborhoods')]]);
    return safeEditOrReply(ctx, 'Mahalla topilmadi.', kb);
  }

  const keyboard = buildPagedTwoColumnKeyboard(neighborhoodNames, {
    page: page || 0,
    pageSize: PAGE_SIZE,
    itemPrefix: 'nrename',
    pagePrefix: 'nrename_page',
    extraRows: [[Markup.button.callback(BACK_LABEL, 'back:neighborhoods')]],
  });

  return safeEditOrReply(ctx, 'Qaysi mahalla nomini o\'zgartirasiz?', keyboard);
}

async function showNeighborhoodDeleteList(ctx, page) {
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;

  if (!regionKey || !districtName) {
    return showRegions(ctx);
  }

  if (!(await adminStore.isSuperAdmin(normalizeId(ctx.from && ctx.from.id)))) {
    return ctx.reply('Sizda ruxsat yoq.');
  }

  const region = await dataStore.readRegion(regionKey);
  const district = region.districts && region.districts[districtName];
  if (!district) {
    return showDistricts(ctx, regionKey);
  }

  const neighborhoodNames = Object.keys(district.neighborhoods || {});
  if (!neighborhoodNames.length) {
    const kb = Markup.inlineKeyboard([[Markup.button.callback(BACK_LABEL, 'back:neighborhoods')]]);
    return safeEditOrReply(ctx, 'Mahalla topilmadi.', kb);
  }

  const keyboard = buildPagedTwoColumnKeyboard(neighborhoodNames, {
    page: page || 0,
    pageSize: PAGE_SIZE,
    itemPrefix: 'ndel',
    pagePrefix: 'ndel_page',
    extraRows: [[Markup.button.callback(BACK_LABEL, 'back:neighborhoods')]],
  });

  return safeEditOrReply(ctx, 'O\'chirish uchun mahallani tanlang:', keyboard);
}

async function showEmployees(ctx, regionKey, districtName, neighborhoodName) {
  const region = await dataStore.readRegion(regionKey);
  const district = region.districts && region.districts[districtName];
  const neighborhoodData = district && district.neighborhoods && district.neighborhoods[neighborhoodName];
  const employees = neighborhoodData && Array.isArray(neighborhoodData.employees) ? neighborhoodData.employees : [];

  ctx.session.neighborhoodName = neighborhoodName;

  const province = escapeHtml(normalizeText(region.name, 'Nomalum'));
  const districtLabel = escapeHtml(normalizeText(districtName, 'Nomalum'));
  const neighborhoodRaw = escapeHtml(normalizeText(neighborhoodName, 'Nomalum'));
  const neighborhoodLabel = escapeHtml(ensureMfy(normalizeText(neighborhoodName, 'Nomalum')));
  const header = `${province} > ${districtLabel} > ${neighborhoodRaw}`;
  const locationLines = [
    `🏢 Viloyat: ${province}`,
    `🏛 Tuman/Shahar: ${districtLabel}`,
    `🏘 Mahalla: ${neighborhoodLabel}`,
  ];

  const neighborhoodLocation = formatNeighborhoodLocation(neighborhoodData, employees);
  if (neighborhoodLocation) {
    locationLines.push(neighborhoodLocation);
  }

  let text = `${header}\n${locationLines.join('\n')}\n\n`;
  const canManage = await canManageRegion(ctx, regionKey);

  if (!employees.length) {
    text += 'Xodim topilmadi.';
  } else {
    const limit = 10;
    const blocks = employees.slice(0, limit).map((emp) => formatEmployeeCard(emp));
    text += blocks.join('\n\n');
    if (employees.length > limit) {
      text += `\n\nYana ${employees.length - limit} ta xodim bor.`;
    }
  }

  const rows = [];
  if (canManage) {
    rows.push([Markup.button.callback('➕ Qoshish', 'emp:add')]);
    if (employees.length === 1) {
      rows.push([
        Markup.button.callback('✏️ Tahrirlash', `emp:edit:${employees[0].id}`),
        Markup.button.callback('🗑️ Ochirish', `emp:del:${employees[0].id}`),
      ]);
    } else if (employees.length > 1) {
      rows.push([
        Markup.button.callback('✏️ Tahrirlash', 'emp:edit_list'),
        Markup.button.callback('🗑️ Ochirish', 'emp:del_list'),
      ]);
    }
  }
  rows.push([Markup.button.callback(BACK_LABEL, 'back:neighborhoods')]);

  const keyboard = Markup.inlineKeyboard(rows);
  return safeEditOrReply(ctx, text, { ...keyboard, parse_mode: 'HTML', disable_web_page_preview: true });
}

function buildEmployeeSelectKeyboard(employees, actionPrefix, backCb) {
  const rows = employees.map((emp) => {
    const label = truncate(emp.fio || emp.id || 'Xodim', 40);
    const id = emp.id || '';
    return [Markup.button.callback(label, `${actionPrefix}:${id}`)];
  });
  if (backCb) rows.push([Markup.button.callback(BACK_LABEL, backCb)]);
  return Markup.inlineKeyboard(rows);
}

async function showAdminPanel(ctx) {
  const userId = normalizeId(ctx.from && ctx.from.id);
  const isRoot = await adminStore.isRootSuperAdmin(userId);
  const isSuper = await adminStore.isSuperAdmin(userId);
  const adminRegion = await adminStore.getAdminRegion(userId);

  if (!isSuper && !adminRegion) {
    return ctx.reply('Siz admin emassiz.');
  }

  if (isSuper) {
    const rows = [
      [Markup.button.callback('Admin tayinlash', 'admin:set')],
      [Markup.button.callback('Admin olib tashlash', 'admin:remove')],
      [Markup.button.callback('Adminlar royxati', 'admin:list')],
    ];
    if (isRoot) {
      rows.unshift([Markup.button.callback('Super admin qo\'shish', 'superadmin:set')]);
      rows.unshift([Markup.button.callback('Super admin olib tashlash', 'superadmin:remove')]);
    }
    rows.push([Markup.button.callback(BACK_LABEL, 'back:regions')]);
    return safeEditOrReply(ctx, 'Admin panel:', Markup.inlineKeyboard(rows));
  }

  const region = await dataStore.readRegion(adminRegion);
  const rows = [[Markup.button.callback(BACK_LABEL, 'back:regions')]];
  return safeEditOrReply(ctx, `Siz admin: ${region.name}`, Markup.inlineKeyboard(rows));
}

bot.start(async (ctx) => {
  ctx.session = {};
  const userId = normalizeId(ctx.from && ctx.from.id);
  const isSuper = await adminStore.isSuperAdmin(userId);
  const adminRegion = await adminStore.getAdminRegion(userId);
  const isAdmin = isSuper || !!adminRegion;

  await ctx.reply(isAdmin ? ADMIN_WELCOME : USER_WELCOME);
  return showRegions(ctx);
});

bot.command('menu', async (ctx) => showRegions(ctx));

bot.command('cancel', async (ctx) => {
  ctx.session.flow = null;
  return ctx.reply('Bekor qilindi.');
});

bot.command('admin', async (ctx) => {
  return showAdminPanel(ctx);
});

bot.action(/^r:(.+)$/, async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.match[1];
  return showDistricts(ctx, regionKey);
});

bot.action('admin:panel', async (ctx) => {
  await answerCb(ctx);
  return showAdminPanel(ctx);
});

bot.action(/^d:(\d+)$/, async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  if (!regionKey) return showRegions(ctx);

  const region = await dataStore.readRegion(regionKey);
  const districtNames = Object.keys(region.districts || {});
  const index = parseInt(ctx.match[1], 10);
  const districtName = districtNames[index];
  if (!districtName) return showDistricts(ctx, regionKey);

  ctx.session.districtName = districtName;
  ctx.session.neighborhoodName = null;

  return showNeighborhoods(ctx, 0);
});

bot.action(/^n:(\d+)$/, async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;
  if (!regionKey || !districtName) return showRegions(ctx);

  const region = await dataStore.readRegion(regionKey);
  const district = region.districts && region.districts[districtName];
  if (!district) return showDistricts(ctx, regionKey);

  const neighborhoodNames = Object.keys(district.neighborhoods || {});
  const index = parseInt(ctx.match[1], 10);
  const neighborhoodName = neighborhoodNames[index];
  if (!neighborhoodName) return showNeighborhoods(ctx, 0);

  ctx.session.neighborhoodName = neighborhoodName;
  return showEmployees(ctx, regionKey, districtName, neighborhoodName);
});

bot.action(/^npage:(\d+)$/, async (ctx) => {
  await answerCb(ctx);
  const page = parseInt(ctx.match[1], 10);
  return showNeighborhoods(ctx, page);
});

bot.action('back:regions', async (ctx) => {
  await answerCb(ctx);
  return showRegions(ctx);
});

bot.action('back:districts', async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  if (!regionKey) return showRegions(ctx);
  return showDistricts(ctx, regionKey);
});

bot.action('back:neighborhoods', async (ctx) => {
  await answerCb(ctx);
  return showNeighborhoods(ctx, 0);
});

bot.action('district:rename_menu', async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  if (!regionKey) return showRegions(ctx);
  if (!(await canManageRegion(ctx, regionKey))) return ctx.reply('Sizda ruxsat yoq.');

  const region = await dataStore.readRegion(regionKey);
  const districtNames = Object.keys(region.districts || {});
  if (!districtNames.length) {
    return ctx.reply('Tuman/shahar topilmadi.');
  }

  const labels = districtNames.map((name, i) => ({ label: name, value: i }));
  const keyboard = buildTwoColumnKeyboard(labels, 'drename', null, [
    [Markup.button.callback(BACK_LABEL, 'back:districts')],
  ]);
  return safeEditOrReply(ctx, 'Qaysi tuman nomini o\'zgartirasiz?', keyboard);
});

bot.action(/^drename:(\d+)$/, async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  if (!regionKey) return showRegions(ctx);
  if (!(await canManageRegion(ctx, regionKey))) return ctx.reply('Sizda ruxsat yoq.');

  const region = await dataStore.readRegion(regionKey);
  const districtNames = Object.keys(region.districts || {});
  const index = parseInt(ctx.match[1], 10);
  const oldName = districtNames[index];
  if (!oldName) return ctx.reply('Tuman topilmadi.');

  ctx.session.flow = {
    type: 'rename_district',
    step: 'name',
    regionKey,
    oldName,
  };
  return ctx.reply(`Yangi tuman/shahar nomini yuboring:`);
});

bot.action('neigh:rename_menu', async (ctx) => {
  await answerCb(ctx);
  return showNeighborhoodRenameList(ctx, 0);
});

bot.action('neigh:add', async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;
  if (!regionKey || !districtName) return showRegions(ctx);
  if (!(await adminStore.isSuperAdmin(normalizeId(ctx.from && ctx.from.id)))) return ctx.reply('Sizda ruxsat yoq.');

  ctx.session.flow = {
    type: 'add_neighborhood',
    step: 'name',
    regionKey,
    districtName,
  };
  return ctx.reply('Yangi mahalla nomini yuboring:');
});

bot.action('neigh:delete_menu', async (ctx) => {
  await answerCb(ctx);
  return showNeighborhoodDeleteList(ctx, 0);
});

bot.action(/^ndel_page:(\d+)$/, async (ctx) => {
  await answerCb(ctx);
  const page = parseInt(ctx.match[1], 10);
  return showNeighborhoodDeleteList(ctx, page);
});

bot.action(/^nrename_page:(\d+)$/, async (ctx) => {
  await answerCb(ctx);
  const page = parseInt(ctx.match[1], 10);
  return showNeighborhoodRenameList(ctx, page);
});

bot.action(/^nrename:(\d+)$/, async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;
  if (!regionKey || !districtName) return showRegions(ctx);
  if (!(await canManageRegion(ctx, regionKey))) return ctx.reply('Sizda ruxsat yoq.');

  const region = await dataStore.readRegion(regionKey);
  const district = region.districts && region.districts[districtName];
  if (!district) return showDistricts(ctx, regionKey);

  const neighborhoodNames = Object.keys(district.neighborhoods || {});
  const index = parseInt(ctx.match[1], 10);
  const oldName = neighborhoodNames[index];
  if (!oldName) return ctx.reply('Mahalla topilmadi.');

  ctx.session.flow = {
    type: 'rename_neighborhood',
    step: 'name',
    regionKey,
    districtName,
    oldName,
  };
  return ctx.reply('Yangi mahalla nomini yuboring:');
});

bot.action(/^ndel:(\d+)$/, async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;
  if (!regionKey || !districtName) return showRegions(ctx);
  if (!(await adminStore.isSuperAdmin(normalizeId(ctx.from && ctx.from.id)))) return ctx.reply('Sizda ruxsat yoq.');

  const region = await dataStore.readRegion(regionKey);
  const district = region.districts && region.districts[districtName];
  if (!district) return showDistricts(ctx, regionKey);

  const neighborhoodNames = Object.keys(district.neighborhoods || {});
  const index = parseInt(ctx.match[1], 10);
  const oldName = neighborhoodNames[index];
  if (!oldName) return ctx.reply('Mahalla topilmadi.');

  ctx.session.flow = {
    type: 'delete_neighborhood',
    step: 'confirm',
    regionKey,
    districtName,
    name: oldName,
  };

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('Ha, o\'chir', 'ndel_confirm')],
    [Markup.button.callback('Bekor', 'back:neighborhoods')],
  ]);
  return safeEditOrReply(ctx, `Mahallani o\'chirishni tasdiqlaysizmi?\n${oldName}`, kb);
});

bot.action('ndel_confirm', async (ctx) => {
  await answerCb(ctx);
  const flow = ctx.session.flow;
  if (!flow || flow.type !== 'delete_neighborhood' || flow.step !== 'confirm') {
    return ctx.reply('Avval mahallani tanlang.');
  }
  if (!(await adminStore.isSuperAdmin(normalizeId(ctx.from && ctx.from.id)))) return ctx.reply('Sizda ruxsat yoq.');

  const region = await dataStore.readRegion(flow.regionKey);
  const district = region.districts && region.districts[flow.districtName];
  if (!district || !district.neighborhoods || !district.neighborhoods[flow.name]) {
    ctx.session.flow = null;
    return ctx.reply('Mahalla topilmadi.');
  }

  delete district.neighborhoods[flow.name];

  if (ctx.session.neighborhoodName === flow.name) {
    ctx.session.neighborhoodName = null;
  }

  await dataStore.writeRegion(flow.regionKey, region);
  ctx.session.flow = null;
  await ctx.reply('Mahalla o\'chirildi.');
  return showNeighborhoods(ctx, 0);
});

bot.action('emp:add', async (ctx) => {
  await answerCb(ctx);
  const regionKey = ctx.session.regionKey;
  const districtName = ctx.session.districtName;
  const neighborhoodName = ctx.session.neighborhoodName;

  if (!regionKey || !districtName || !neighborhoodName) {
    return ctx.reply('Avval hudud, tuman va mahallani tanlang.');
  }

  if (!(await canManageRegion(ctx, regionKey))) {
    return ctx.reply('Sizda ruxsat yoq.');
  }

  ctx.session.flow = {
    type: 'add_employee',
    step: 'role',
    regionKey,
    districtName,
    neighborhoodName,
  };
  return ctx.reply('Lavozimini tanlang:', buildRoleKeyboard(false));
});

bot.action(/^emp:role:(.+)$/, async (ctx) => {
  await answerCb(ctx);
  const flow = ctx.session.flow;
  if (!flow || (flow.type !== 'add_employee' && flow.type !== 'edit_employee') || flow.step !== 'role') {
    return ctx.reply('Avval xodim qo\'shish yoki tahrirlashni boshlang.');
  }

  const key = ctx.match[1];
  if (key === 'skip') {
    flow.lavozimi = null;
  } else {
    const role = ROLE_BY_KEY[key];
    if (!role) return ctx.reply('Lavozim topilmadi.');
    flow.lavozimi = role;
  }

  flow.step = 'phone';
  if (flow.type === 'edit_employee') {
    return ctx.reply('Yangi telefon nomer (namuna: +998913553122) yuboring yoki - yozing (o\'zgarmaydi):');
  }
  return ctx.reply('Phone yuboring (masalan +998901234567) yoki - yozing:');
});

bot.action('emp:edit_list', async (ctx) => {
  await answerCb(ctx);
  const data = await loadEmployeesFromSession(ctx);
  if (!data || !data.employees.length) return ctx.reply('Xodim topilmadi.');
  if (!(await canManageRegion(ctx, data.regionKey))) return ctx.reply('Sizda ruxsat yoq.');

  const kb = buildEmployeeSelectKeyboard(data.employees, 'emp:edit', 'back:neighborhoods');
  return safeEditOrReply(ctx, 'Tahrirlash uchun xodimni tanlang:', kb);
});

bot.action('emp:del_list', async (ctx) => {
  await answerCb(ctx);
  const data = await loadEmployeesFromSession(ctx);
  if (!data || !data.employees.length) return ctx.reply('Xodim topilmadi.');
  if (!(await canManageRegion(ctx, data.regionKey))) return ctx.reply('Sizda ruxsat yoq.');

  const kb = buildEmployeeSelectKeyboard(data.employees, 'emp:del', 'back:neighborhoods');
  return safeEditOrReply(ctx, 'Ochirish uchun xodimni tanlang:', kb);
});

bot.action(/^emp:edit:(.+)$/, async (ctx) => {
  await answerCb(ctx);
  const data = await loadEmployeesFromSession(ctx);
  if (!data) return ctx.reply('Avval mahallani tanlang.');
  if (!(await canManageRegion(ctx, data.regionKey))) return ctx.reply('Sizda ruxsat yoq.');

  const id = ctx.match[1];
  const emp = data.employees.find((e) => String(e.id) === String(id));
  if (!emp) return ctx.reply('Xodim topilmadi.');

  ctx.session.flow = {
    type: 'edit_employee',
    step: 'role',
    regionKey: data.regionKey,
    districtName: data.districtName,
    neighborhoodName: data.neighborhoodName,
    id,
  };

  return ctx.reply('Lavozimini tanlang:', buildRoleKeyboard(true));
});

bot.action(/^emp:del:(.+)$/, async (ctx) => {
  await answerCb(ctx);
  const data = await loadEmployeesFromSession(ctx);
  if (!data) return ctx.reply('Avval mahallani tanlang.');
  if (!(await canManageRegion(ctx, data.regionKey))) return ctx.reply('Sizda ruxsat yoq.');

  const id = ctx.match[1];
  const emp = data.employees.find((e) => String(e.id) === String(id));
  if (!emp) return ctx.reply('Xodim topilmadi.');

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('Ha, o\'chir', `emp:del_confirm:${id}`)],
    [Markup.button.callback('Bekor', 'back:neighborhoods')],
  ]);

  return safeEditOrReply(ctx, `O\'chirishni tasdiqlaysizmi?
${formatEmployee(emp)}`, kb);
});

bot.action(/^emp:del_confirm:(.+)$/, async (ctx) => {
  await answerCb(ctx);
  const data = await loadEmployeesFromSession(ctx);
  if (!data) return ctx.reply('Avval mahallani tanlang.');
  if (!(await canManageRegion(ctx, data.regionKey))) return ctx.reply('Sizda ruxsat yoq.');

  const id = ctx.match[1];
  const region = await dataStore.readRegion(data.regionKey);
  const district = region.districts && region.districts[data.districtName];
  const neighborhood = district && district.neighborhoods && district.neighborhoods[data.neighborhoodName];
  if (!neighborhood || !Array.isArray(neighborhood.employees)) return ctx.reply('Xodim topilmadi.');

  const idx = neighborhood.employees.findIndex((e) => String(e.id) === String(id));
  if (idx < 0) return ctx.reply('Xodim topilmadi.');

  neighborhood.employees.splice(idx, 1);
  await dataStore.writeRegion(data.regionKey, region);

  return showEmployees(ctx, data.regionKey, data.districtName, data.neighborhoodName);
});

bot.action('admin:set', async (ctx) => {
  await answerCb(ctx);
  const userId = normalizeId(ctx.from && ctx.from.id);
  if (!(await adminStore.isSuperAdmin(userId))) return ctx.reply('Sizda ruxsat yoq.');

  ctx.session.flow = { type: 'set_admin', step: 'userId' };
  return ctx.reply('Admin qilish uchun Telegram user ID yuboring:');
});

bot.action('superadmin:set', async (ctx) => {
  await answerCb(ctx);
  const userId = normalizeId(ctx.from && ctx.from.id);
  if (!(await adminStore.isRootSuperAdmin(userId))) return ctx.reply('Sizda ruxsat yoq.');

  ctx.session.flow = { type: 'set_superadmin', step: 'userId' };
  return ctx.reply('Super admin qilish uchun Telegram user ID yuboring:');
});

bot.action('admin:remove', async (ctx) => {
  await answerCb(ctx);
  const userId = normalizeId(ctx.from && ctx.from.id);
  if (!(await adminStore.isSuperAdmin(userId))) return ctx.reply('Sizda ruxsat yoq.');

  ctx.session.flow = { type: 'remove_admin', step: 'userId' };
  return ctx.reply('Adminni olib tashlash uchun user ID yuboring:');
});

bot.action('superadmin:remove', async (ctx) => {
  await answerCb(ctx);
  const userId = normalizeId(ctx.from && ctx.from.id);
  if (!(await adminStore.isRootSuperAdmin(userId))) return ctx.reply('Sizda ruxsat yoq.');

  ctx.session.flow = { type: 'remove_superadmin', step: 'userId' };
  return ctx.reply('Super adminni olib tashlash uchun user ID yuboring:');
});

bot.action('admin:list', async (ctx) => {
  await answerCb(ctx);
  const userId = normalizeId(ctx.from && ctx.from.id);
  if (!(await adminStore.isSuperAdmin(userId))) return ctx.reply('Sizda ruxsat yoq.');

  const data = await adminStore.listAdmins();
  const regions = await dataStore.listRegions();
  const regionMap = {};
  regions.forEach((r) => { regionMap[r.key] = r.name; });

  const superAdmins = (data.superAdmins || []).slice().sort();
  const adminEntries = Object.entries(data.admins || {});
  adminEntries.sort((a, b) => {
    const ra = regionMap[a[1]] || a[1];
    const rb = regionMap[b[1]] || b[1];
    return ra.localeCompare(rb, 'uz', { sensitivity: 'base' }) || String(a[0]).localeCompare(String(b[0]));
  });

  const lines = [];
  lines.push('👑 Super adminlar');
  if (superAdmins.length) {
    for (let i = 0; i < superAdmins.length; i += 1) {
      const id = superAdmins[i];
      const label = await resolveUserLabel(ctx, id);
      const rootTag = (await adminStore.isRootSuperAdmin(id)) ? ' (root)' : '';
      lines.push(`${i + 1}. ${formatIdLabel(id, label)}${rootTag}`);
    }
  } else {
    lines.push('— yo‘q');
  }

  lines.push('');
  lines.push('🛡 Adminlar (hudud bo‘yicha)');
  if (!adminEntries.length) {
    lines.push('— yo‘q');
  } else {
    for (let i = 0; i < adminEntries.length; i += 1) {
      const [id, regionKey] = adminEntries[i];
      const regionName = regionMap[regionKey] || regionKey;
      const label = await resolveUserLabel(ctx, id);
      lines.push(`${i + 1}. ${formatIdLabel(id, label)} — ${regionName}`);
    }
  }

  return ctx.reply(lines.join('\n'));
});

bot.action(/^admin_set_region:(.+)$/, async (ctx) => {
  await answerCb(ctx);
  const userId = normalizeId(ctx.from && ctx.from.id);
  if (!(await adminStore.isSuperAdmin(userId))) return ctx.reply('Sizda ruxsat yoq.');

  const flow = ctx.session.flow || {};
  if (flow.type !== 'set_admin' || !flow.userId) {
    return ctx.reply('Avval admin user ID yuboring.');
  }

  const regionKey = ctx.match[1];
  await adminStore.setAdmin(flow.userId, regionKey);
  ctx.session.flow = null;

  const region = await dataStore.readRegion(regionKey);
  return ctx.reply(`Admin tayinlandi: ${flow.userId} -> ${region.name}`);
});

bot.on('text', async (ctx) => {
  const flow = ctx.session.flow;
  if (!flow) return;

  const text = String(ctx.message && ctx.message.text || '').trim();
  if (!text) return;

  if (text === '/cancel') {
    ctx.session.flow = null;
    return ctx.reply('Bekor qilindi.');
  }

  if (flow.type === 'set_superadmin' && flow.step === 'userId') {
    const userIdMatch = text.match(/\d+/);
    if (!userIdMatch) return ctx.reply('User ID topilmadi. Faqat raqam yuboring.');

    if (!(await adminStore.isRootSuperAdmin(ctx.from && ctx.from.id))) {
      ctx.session.flow = null;
      return ctx.reply('Sizda ruxsat yoq.');
    }

    const added = await adminStore.setSuperAdmin(userIdMatch[0]);
    ctx.session.flow = null;
    if (added) return ctx.reply('Super admin tayinlandi.');
    return ctx.reply('Super admin allaqachon mavjud yoki ruxsat yoq.');
  }

  if (flow.type === 'remove_superadmin' && flow.step === 'userId') {
    const userIdMatch = text.match(/\d+/);
    if (!userIdMatch) return ctx.reply('User ID topilmadi. Faqat raqam yuboring.');

    if (!(await adminStore.isRootSuperAdmin(ctx.from && ctx.from.id))) {
      ctx.session.flow = null;
      return ctx.reply('Sizda ruxsat yoq.');
    }

    const removed = await adminStore.removeSuperAdmin(userIdMatch[0]);
    ctx.session.flow = null;
    if (removed) return ctx.reply('Super admin olib tashlandi.');
    return ctx.reply('Super admin topilmadi yoki root adminni olib tashlab bo‘lmaydi.');
  }

  if (flow.type === 'rename_district' && flow.step === 'name') {
    const newName = text.trim();
    if (!newName) return ctx.reply('Yangi nom bo\'sh bo\'lmasligi kerak.');
    if (!(await canManageRegion(ctx, flow.regionKey))) return ctx.reply('Sizda ruxsat yoq.');

    const region = await dataStore.readRegion(flow.regionKey);
    const districtData = region.districts && region.districts[flow.oldName];
    if (!districtData) {
      ctx.session.flow = null;
      return ctx.reply('Tuman topilmadi.');
    }
    if (flow.oldName !== newName && region.districts && region.districts[newName]) {
      return ctx.reply('Bunday tuman nomi allaqachon mavjud.');
    }

    if (flow.oldName !== newName) {
      region.districts[newName] = districtData;
      delete region.districts[flow.oldName];

      const neighborhoods = districtData.neighborhoods || {};
      Object.values(neighborhoods).forEach((neighborhood) => {
        if (!neighborhood || !Array.isArray(neighborhood.employees)) return;
        neighborhood.employees.forEach((emp) => {
          emp.district = newName;
        });
      });
    }

    if (ctx.session.districtName === flow.oldName) {
      ctx.session.districtName = newName;
    }

    await dataStore.writeRegion(flow.regionKey, region);
    ctx.session.flow = null;
    await ctx.reply('Tuman nomi yangilandi.');
    return showDistricts(ctx, flow.regionKey);
  }

  if (flow.type === 'rename_neighborhood' && flow.step === 'name') {
    const newName = text.trim();
    if (!newName) return ctx.reply('Yangi nom bo\'sh bo\'lmasligi kerak.');
    if (!(await canManageRegion(ctx, flow.regionKey))) return ctx.reply('Sizda ruxsat yoq.');

    const region = await dataStore.readRegion(flow.regionKey);
    const district = region.districts && region.districts[flow.districtName];
    if (!district || !district.neighborhoods) {
      ctx.session.flow = null;
      return ctx.reply('Mahalla topilmadi.');
    }

    const neighborhoodData = district.neighborhoods[flow.oldName];
    if (!neighborhoodData) {
      ctx.session.flow = null;
      return ctx.reply('Mahalla topilmadi.');
    }

    if (flow.oldName !== newName && district.neighborhoods[newName]) {
      return ctx.reply('Bunday mahalla nomi allaqachon mavjud.');
    }

    if (flow.oldName !== newName) {
      district.neighborhoods[newName] = neighborhoodData;
      delete district.neighborhoods[flow.oldName];

      if (Array.isArray(neighborhoodData.employees)) {
        neighborhoodData.employees.forEach((emp) => {
          emp.neighborhood = newName;
        });
      }
    }

    if (ctx.session.neighborhoodName === flow.oldName) {
      ctx.session.neighborhoodName = newName;
    }

    await dataStore.writeRegion(flow.regionKey, region);
    ctx.session.flow = null;
    await ctx.reply('Mahalla nomi yangilandi.');
    return showNeighborhoods(ctx, 0);
  }

  if (flow.type === 'add_neighborhood' && flow.step === 'name') {
    const newName = text.trim();
    if (!newName) return ctx.reply('Yangi nom bo\'sh bo\'lmasligi kerak.');
    if (!(await adminStore.isSuperAdmin(normalizeId(ctx.from && ctx.from.id)))) return ctx.reply('Sizda ruxsat yoq.');

    const region = await dataStore.readRegion(flow.regionKey);
    const district = region.districts && region.districts[flow.districtName];
    if (!district) {
      ctx.session.flow = null;
      return ctx.reply('Tuman topilmadi.');
    }
    if (!district.neighborhoods) district.neighborhoods = {};
    if (district.neighborhoods[newName]) {
      return ctx.reply('Bunday mahalla nomi allaqachon mavjud.');
    }

    district.neighborhoods[newName] = { employees: [] };

    await dataStore.writeRegion(flow.regionKey, region);
    ctx.session.flow = null;
    await ctx.reply('Mahalla qo\'shildi.');
    return showNeighborhoods(ctx, 0);
  }

  if (flow.type === 'set_admin' && flow.step === 'userId') {
    const userIdMatch = text.match(/\d+/);
    if (!userIdMatch) return ctx.reply('User ID topilmadi. Faqat raqam yuboring.');

    flow.userId = userIdMatch[0];
    flow.step = 'region';

    const regions = await dataStore.listRegions();
    const rows = regions.map((r) => [
      Markup.button.callback(r.name, `admin_set_region:${r.key}`),
    ]);
    return ctx.reply('Hududni tanlang:', Markup.inlineKeyboard(rows));
  }

  if (flow.type === 'remove_admin' && flow.step === 'userId') {
    const userIdMatch = text.match(/\d+/);
    if (!userIdMatch) return ctx.reply('User ID topilmadi. Faqat raqam yuboring.');

    const removed = await adminStore.removeAdmin(userIdMatch[0]);
    ctx.session.flow = null;
    if (removed) return ctx.reply('Admin olib tashlandi.');
    return ctx.reply('Admin topilmadi.');
  }

  if (flow.type === 'add_employee') {
    if (flow.step === 'phone') {
      flow.phone = isSkip(text) ? '' : text;
      flow.step = 'location';
      return ctx.reply('Location yuboring (masalan 41.123,69.123) yoki - yozing (oldingi lokatsiya qoladi):');
    }

    if (flow.step === 'location') {
      flow.location = isSkip(text) ? '' : text;
      flow.step = 'fio';
      return ctx.reply('FIO yuboring:');
    }

    if (flow.step === 'fio') {
      flow.fio = text;

      const region = await dataStore.readRegion(flow.regionKey);
      const district = region.districts && region.districts[flow.districtName];
      if (!district) {
        ctx.session.flow = null;
        return ctx.reply('Tuman topilmadi.');
      }
      if (!district.neighborhoods) district.neighborhoods = {};
      if (!district.neighborhoods[flow.neighborhoodName]) {
        district.neighborhoods[flow.neighborhoodName] = { employees: [] };
      }

      const neighborhood = district.neighborhoods[flow.neighborhoodName];
      if (!Array.isArray(neighborhood.employees)) neighborhood.employees = [];

      if (flow.location) {
        neighborhood.location = flow.location;
        neighborhood.employees.forEach((emp) => {
          emp.location = flow.location;
        });
      }

      const finalLocation = flow.location || neighborhood.location || '';
      const employee = {
        fio: flow.fio,
        phone: flow.phone,
        location: finalLocation,
        province: region.name || flow.regionKey,
        district: flow.districtName,
        neighborhood: flow.neighborhoodName,
        lavozimi: flow.lavozimi || ROLE_YOSHLAR,
        id: generateId(),
      };

      neighborhood.employees.push(employee);
      await dataStore.writeRegion(flow.regionKey, region);

      ctx.session.flow = null;
      await ctx.reply('Xodim qoshildi.');
      return showEmployees(ctx, flow.regionKey, flow.districtName, flow.neighborhoodName);
    }
  }

  if (flow.type === 'edit_employee') {
    if (flow.step === 'phone') {
      flow.phone = isSkip(text) ? null : text;
      flow.step = 'location';
      return ctx.reply('Yangi joylashuv kordinatasini (namuna:40.792672,72.328393) yuboring  yoki - yozing (o\'zgarmaydi):');
    }

    if (flow.step === 'location') {
      flow.location = isSkip(text) ? null : text;
      flow.step = 'fio';
      return ctx.reply('Yangi FIO yuboring yoki - yozing (o\'zgarmaydi):');
    }

    if (flow.step === 'fio') {
      flow.fio = isSkip(text) ? null : text;

      const region = await dataStore.readRegion(flow.regionKey);
      const district = region.districts && region.districts[flow.districtName];
      const neighborhood = district && district.neighborhoods && district.neighborhoods[flow.neighborhoodName];
      if (!neighborhood || !Array.isArray(neighborhood.employees)) {
        ctx.session.flow = null;
        return ctx.reply('Xodim topilmadi.');
      }

      const idx = neighborhood.employees.findIndex((e) => String(e.id) === String(flow.id));
      if (idx < 0) {
        ctx.session.flow = null;
        return ctx.reply('Xodim topilmadi.');
      }

      const emp = neighborhood.employees[idx];
      if (flow.lavozimi !== null && flow.lavozimi !== undefined) emp.lavozimi = flow.lavozimi;
      if (flow.phone !== null) emp.phone = flow.phone;
      if (flow.location !== null) {
        neighborhood.location = flow.location;
        neighborhood.employees.forEach((e) => {
          e.location = flow.location;
        });
        emp.location = flow.location;
      }
      if (flow.fio !== null) emp.fio = flow.fio;

      await dataStore.writeRegion(flow.regionKey, region);

      ctx.session.flow = null;
      await ctx.reply('Xodim yangilandi.');
      return showEmployees(ctx, flow.regionKey, flow.districtName, flow.neighborhoodName);
    }
  }
});

bot.catch((err) => {
  console.error('Bot error', err);
});

(async () => {
  try {
    await adminStore.ensureAdminsFile();
    console.log('Launching bot...');
    await bot.launch();
    console.log('Bot started');
  } catch (err) {
    console.error('Failed to start bot', err);
  }
})();

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
