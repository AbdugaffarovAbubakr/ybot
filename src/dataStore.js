const fs = require('fs/promises');
const path = require('path');
const { DATA_DIR } = require('./config');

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
  const files = await fs.readdir(DATA_DIR);
  return files.filter(isRegionFile).map(keyFromFile).sort();
}

async function readRegion(key) {
  const raw = await fs.readFile(fileFromKey(key), 'utf8');
  return JSON.parse(raw);
}

async function writeRegion(key, data) {
  const raw = JSON.stringify(data, null, 2);
  await fs.writeFile(fileFromKey(key), raw, 'utf8');
}

async function listRegions() {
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
