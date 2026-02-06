const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(ROOT, process.env.DATA_DIR)
  : path.join(ROOT, 'data');

const ADMINS_FILE = process.env.ADMINS_FILE
  ? path.resolve(ROOT, process.env.ADMINS_FILE)
  : path.join(DATA_DIR, 'admins.json');

const SUPER_ADMINS = (process.env.SUPER_ADMINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

module.exports = {
  ROOT,
  DATA_DIR,
  ADMINS_FILE,
  SUPER_ADMINS,
};
