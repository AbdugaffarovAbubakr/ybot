const fs = require('fs/promises');
const { MongoClient } = require('mongodb');
const { ADMINS_FILE, SUPER_ADMINS, MONGO_URL, MONGO_ADMINS_COLLECTION } = require('./config');

let cache = null;
let mongoClient = null;
let adminsCollection = null;
let adminDocId = null;

function normalizeId(id) {
  return String(id || '').trim();
}

function mergeSuperAdmins(list) {
  const base = (list || []).map(normalizeId).filter(Boolean);
  const env = (SUPER_ADMINS || []).map(normalizeId).filter(Boolean);
  return Array.from(new Set([...base, ...env]));
}

function stripRootSuperAdmins(list) {
  const env = new Set((SUPER_ADMINS || []).map(normalizeId).filter(Boolean));
  return (list || []).map(normalizeId).filter((id) => id && !env.has(id));
}

async function getAdminsCollection() {
  if (!MONGO_URL) return null;
  if (adminsCollection) return adminsCollection;

  mongoClient = new MongoClient(MONGO_URL);
  await mongoClient.connect();
  const db = mongoClient.db();
  adminsCollection = db.collection(MONGO_ADMINS_COLLECTION);
  return adminsCollection;
}

async function ensureAdminsDoc(col) {
  if (adminDocId) {
    const existing = await col.findOne({ _id: adminDocId });
    if (existing) return existing;
    adminDocId = null;
  }

  let doc = await col.findOne({ _id: 'admin_config' });
  if (!doc) {
    doc = await col.findOne({ superAdmins: { $exists: true }, admins: { $exists: true } });
  }
  if (!doc) {
    doc = { _id: 'admin_config', superAdmins: stripRootSuperAdmins(SUPER_ADMINS), admins: {} };
    await col.insertOne(doc);
  }
  adminDocId = doc._id;
  return doc;
}

async function ensureAdminsFile() {
  const col = await getAdminsCollection();
  if (col) {
    await ensureAdminsDoc(col);
    return;
  }
  try {
    await fs.access(ADMINS_FILE);
  } catch (err) {
    const data = { superAdmins: stripRootSuperAdmins(SUPER_ADMINS), admins: {} };
    await fs.writeFile(ADMINS_FILE, JSON.stringify(data, null, 2), 'utf8');
  }
}

async function loadAdmins() {
  if (cache) return cache;
  const col = await getAdminsCollection();
  if (col) {
    const doc = await ensureAdminsDoc(col);
    cache = {
      superAdmins: mergeSuperAdmins(doc.superAdmins || []),
      admins: doc.admins || {},
    };
    return cache;
  }

  await ensureAdminsFile();
  const raw = await fs.readFile(ADMINS_FILE, 'utf8');
  cache = JSON.parse(raw);
  cache.superAdmins = mergeSuperAdmins(cache.superAdmins || []);
  cache.admins = cache.admins || {};
  return cache;
}

async function saveAdmins(data) {
  cache = data;
  const col = await getAdminsCollection();
  if (col) {
    await ensureAdminsDoc(col);
    await col.updateOne(
      { _id: adminDocId || 'admin_config' },
      { $set: { superAdmins: stripRootSuperAdmins(data.superAdmins || []), admins: data.admins || {} } },
      { upsert: true }
    );
    return;
  }

  const payload = {
    superAdmins: stripRootSuperAdmins(data.superAdmins || []),
    admins: data.admins || {},
  };
  await fs.writeFile(ADMINS_FILE, JSON.stringify(payload, null, 2), 'utf8');
}

function isRootSuperAdmin(userId) {
  const id = normalizeId(userId);
  return SUPER_ADMINS.includes(id);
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

async function setSuperAdmin(userId) {
  const data = await loadAdmins();
  const id = normalizeId(userId);
  if (!id) return false;
  if (isRootSuperAdmin(id)) return false;

  const list = (data.superAdmins || []).map(normalizeId).filter(Boolean);
  if (list.includes(id)) return false;
  list.push(id);
  data.superAdmins = list;
  await saveAdmins(data);
  return true;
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

async function removeSuperAdmin(userId) {
  const data = await loadAdmins();
  const id = normalizeId(userId);
  if (!id) return false;
  if (isRootSuperAdmin(id)) return false;
  const list = (data.superAdmins || []).map(normalizeId).filter(Boolean);
  const next = list.filter((entry) => entry !== id);
  if (next.length === list.length) return false;
  data.superAdmins = next;
  await saveAdmins(data);
  return true;
}

async function listAdmins() {
  const data = await loadAdmins();
  return { superAdmins: data.superAdmins || [], admins: data.admins || {} };
}

module.exports = {
  ensureAdminsFile,
  isRootSuperAdmin,
  isSuperAdmin,
  getAdminRegion,
  setAdmin,
  removeAdmin,
  setSuperAdmin,
  removeSuperAdmin,
  listAdmins,
};
