const fs = require('fs/promises');
const path = require('path');
const { MongoClient, ObjectId } = require('mongodb');
const { DATA_DIR, MONGO_URL, MONGO_COLLECTION } = require('./config');

let mongoClient = null;
let regionsCollection = null;

const REGION_KEY_BY_NAME = {
  andijonviloyati: 'andijan',
  buxoroviloyati: 'bukhara',
  bukharaviloyati: 'bukhara',
  fargonaviloyati: 'fergana',
  jizzaxviloyati: 'jizzakh',
  qoraqalpogistonr: 'karakalpakstan',
  qashqadaryoviloyati: 'kashkadarya',
  xorazmviloyati: 'khorezm',
  namanganviloyati: 'namangan',
  navoiyviloyati: 'navoiy',
  samarqandviloyati: 'samarkand',
  surxondaryoviloyati: 'surkhandarya',
  sirdaryoviloyati: 'syrdarya',
  tashkentviloyati: 'tashkent',
  tashkentshaxri: 'tashkent_region',
  tashkentshahri: 'tashkent_region',
  toshkentshahri: 'tashkent_region',
};

function normalizeRegionName(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[’'`ʻ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

async function ensureRegionKeys(col) {
  const cursor = col.find(
    { $or: [{ key: { $exists: false } }, { key: null }, { key: '' }] },
    { projection: { _id: 1, name: 1, key: 1 } }
  );

  const ops = [];
  for await (const doc of cursor) {
    let candidate = null;
    const norm = normalizeRegionName(doc.name);
    if (norm && REGION_KEY_BY_NAME[norm]) {
      candidate = REGION_KEY_BY_NAME[norm];
    }
    if (!candidate && doc._id) {
      candidate = String(doc._id);
    }
    if (!candidate) continue;

    const existing = await col.findOne({ key: candidate }, { projection: { _id: 1 } });
    if (existing && String(existing._id) !== String(doc._id)) {
      if (doc._id) candidate = String(doc._id);
    }

    ops.push({
      updateOne: {
        filter: { _id: doc._id },
        update: { $set: { key: candidate } },
      },
    });
  }

  if (ops.length) {
    await col.bulkWrite(ops);
  }
}

async function getRegionsCollection() {
  if (!MONGO_URL) return null;
  if (regionsCollection) return regionsCollection;

  mongoClient = new MongoClient(MONGO_URL);
  await mongoClient.connect();
  const db = mongoClient.db();
  regionsCollection = db.collection(MONGO_COLLECTION);
  // Unique index only for documents that actually have a string `key`
  // so records with missing/null key won't block index creation.
  try {
    await regionsCollection.createIndex(
      { key: 1 },
      {
        unique: true,
        partialFilterExpression: { key: { $type: 'string' } },
      }
    );
  } catch (err) {
    console.warn('Index create failed, continuing:', err && err.message ? err.message : err);
  }
  await ensureRegionKeys(regionsCollection);
  return regionsCollection;
}

function isRegionFile(file) {
  return file.endsWith('.json') && file.toLowerCase() !== 'admins.json';
}

function keyFromFile(file) {
  return path.basename(file, '.json');
}

function fileFromKey(key) {
  return path.join(DATA_DIR, `${key}.json`);
}

async function listRegionKeys() {
  const col = await getRegionsCollection();
  if (col) {
    const docs = await col.find({}, { projection: { key: 1 } }).sort({ key: 1 }).toArray();
    return docs
      .map((d) => d.key || (d._id ? String(d._id) : ''))
      .filter(Boolean);
  }

  const files = await fs.readdir(DATA_DIR);
  return files.filter(isRegionFile).map(keyFromFile).sort();
}

async function readRegion(key) {
  const col = await getRegionsCollection();
  if (col) {
    let doc = await col.findOne({ key });
    if (!doc && ObjectId.isValid(key)) {
      doc = await col.findOne({ _id: new ObjectId(key) });
    }
    if (!doc) throw new Error(`Region not found: ${key}`);
    return doc;
  }

  const raw = await fs.readFile(fileFromKey(key), 'utf8');
  return JSON.parse(raw);
}

async function writeRegion(key, data) {
  const col = await getRegionsCollection();
  if (col) {
    const doc = {
      key,
      name: data.name || key,
      districts: data.districts || {},
    };
    const existing = await col.findOne({ key });
    if (existing) {
      await col.updateOne({ key }, { $set: doc });
      return;
    }
    if (ObjectId.isValid(key)) {
      const _id = new ObjectId(key);
      const byId = await col.findOne({ _id });
      if (byId) {
        await col.updateOne({ _id }, { $set: doc });
        return;
      }
    }
    await col.updateOne({ key }, { $set: doc }, { upsert: true });
    return;
  }

  const raw = JSON.stringify(data, null, 2);
  await fs.writeFile(fileFromKey(key), raw, 'utf8');
}

async function listRegions() {
  const col = await getRegionsCollection();
  if (col) {
    const docs = await col
      .find({}, { projection: { key: 1, name: 1, districts: 1 } })
      .sort({ key: 1 })
      .toArray();
    return docs.map((doc) => {
      const key = doc.key || (doc._id ? String(doc._id) : '');
      const name = doc.name || doc.key || key;
      return {
        key,
        name,
        districtCount: Object.keys(doc.districts || {}).length,
      };
    });
  }

  const keys = await listRegionKeys();
  const regions = [];
  for (const key of keys) {
    const data = await readRegion(key);
    const districtCount = Object.keys(data.districts || {}).length;
    regions.push({ key, name: data.name || key, districtCount });
  }
  return regions;
}

module.exports = {
  listRegionKeys,
  readRegion,
  writeRegion,
  listRegions,
};
