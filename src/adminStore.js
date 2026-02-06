const fs = require('fs/promises');
const { ADMINS_FILE, SUPER_ADMINS } = require('./config');

let cache = null;

function normalizeId(id) {
  return String(id || '').trim();
}

async function ensureAdminsFile() {
  try {
    await fs.access(ADMINS_FILE);
  } catch (err) {
    const data = { superAdmins: SUPER_ADMINS, admins: {} };
    await fs.writeFile(ADMINS_FILE, JSON.stringify(data, null, 2), 'utf8');
  }
}

async function loadAdmins() {
  if (cache) return cache;
  await ensureAdminsFile();
  const raw = await fs.readFile(ADMINS_FILE, 'utf8');
  cache = JSON.parse(raw);
  cache.superAdmins = (cache.superAdmins || []).map(normalizeId).filter(Boolean);
  cache.admins = cache.admins || {};
  return cache;
}

async function saveAdmins(data) {
  cache = data;
  await fs.writeFile(ADMINS_FILE, JSON.stringify(data, null, 2), 'utf8');
}

async function isSuperAdmin(userId) {
  const data = await loadAdmins();
  const id = normalizeId(userId);
  return data.superAdmins.includes(id) || SUPER_ADMINS.includes(id);
}

async function getAdminRegion(userId) {
  const data = await loadAdmins();
  const id = normalizeId(userId);
  return data.admins[id] || null;
}

async function setAdmin(userId, regionKey) {
  const data = await loadAdmins();
  const id = normalizeId(userId);
  data.admins[id] = regionKey;
  await saveAdmins(data);
}

async function removeAdmin(userId) {
  const data = await loadAdmins();
  const id = normalizeId(userId);
  if (data.admins[id]) {
    delete data.admins[id];
    await saveAdmins(data);
    return true;
  }
  return false;
}

async function listAdmins() {
  const data = await loadAdmins();
  return { superAdmins: data.superAdmins || [], admins: data.admins || {} };
}

module.exports = {
  ensureAdminsFile,
  isSuperAdmin,
  getAdminRegion,
  setAdmin,
  removeAdmin,
  listAdmins,
};
