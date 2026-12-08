import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_PATH = path.join(__dirname, '.plaid-items.json');

export function readItems() {
  try {
    if (!fs.existsSync(STORE_PATH)) return [];
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    if (!raw.trim()) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeItems(items) {
  fs.writeFileSync(STORE_PATH, JSON.stringify(items, null, 2), 'utf8');
}

export function sanitizeItem(item) {
  return {
    itemId: item.itemId,
    institutionName: item.institutionName || 'Linked Bank',
    institutionId: item.institutionId || '',
    username: item.username || 'default',
    linkedAt: item.linkedAt,
  };
}

export function getPublicItems(username) {
  const all = readItems();
  const filtered = username
    ? all.filter((i) => (i.username || 'default') === username)
    : all;
  return filtered.map(sanitizeItem);
}

export function getItemsForUser(username) {
  const all = readItems();
  return username
    ? all.filter((i) => (i.username || 'default') === username)
    : all;
}

export function getItemById(itemId) {
  return readItems().find((i) => i.itemId === itemId) ?? null;
}

export function upsertItem(record) {
  const items = readItems();
  const idx = items.findIndex((i) => i.itemId === record.itemId);
  if (idx >= 0) {
    items[idx] = { ...items[idx], ...record };
  } else {
    items.push(record);
  }
  writeItems(items);
  return sanitizeItem(record);
}

export function updateItemCursor(itemId, cursor) {
  const items = readItems();
  const idx = items.findIndex((i) => i.itemId === itemId);
  if (idx < 0) return false;
  items[idx] = { ...items[idx], cursor };
  writeItems(items);
  return true;
}

export function removeItem(itemId) {
  const items = readItems();
  const next = items.filter((i) => i.itemId !== itemId);
  if (next.length === items.length) return false;
  writeItems(next);
  return true;
}
