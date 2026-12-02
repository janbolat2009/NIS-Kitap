// Generates firestore.rules from firestore.rules.template + config/access.json
// + src/lib/permissions.js, so the API, the UI and the rules share one matrix.
// Usage: npm run rules:build
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PERMISSIONS, STAFF_ROLES, ASSIGNABLE_ROLES } from '../src/lib/permissions.js';
import { SCHOOL_EMAIL_PATTERN } from '../src/lib/roles.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const access = JSON.parse(fs.readFileSync(path.join(root, 'config/access.json'), 'utf8'));
let rules = fs.readFileSync(path.join(root, 'firestore.rules.template'), 'utf8');

const EMAIL = /^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/;
const quoteList = (items) => `[${items.map((e) => `'${e}'`).join(', ')}]`;

function list(key) {
  const emails = (access[key] || [])
    .map((e) => String(e).trim().toLowerCase())
    .filter((e) => !/_email_here$/i.test(e));
  for (const e of emails) {
    if (!EMAIL.test(e)) throw new Error(`config/access.json ${key}: invalid email "${e}"`);
  }
  return quoteList(emails);
}

for (const key of ['TECH_ADMIN_EMAILS', 'DIRECTOR_EMAILS', 'DEPUTY_EMAILS', 'LIBRARIAN_EMAILS']) {
  rules = rules.replaceAll(`__${key}__`, list(key));
}
rules = rules.replaceAll('__STAFF_ROLES__', quoteList(STAFF_ROLES));
rules = rules.replaceAll('__ASSIGNABLE_ROLES__', quoteList(ASSIGNABLE_ROLES));
rules = rules.replaceAll('__ASSIGNABLE_STAFF_ROLES__', quoteList(ASSIGNABLE_ROLES.filter((role) => STAFF_ROLES.includes(role))));
rules = rules.replaceAll('__SCHOOL_EMAIL_PATTERN__', () => SCHOOL_EMAIL_PATTERN.replaceAll('\\', '\\\\'));

const fns = Object.entries(PERMISSIONS)
  .map(([perm, roles]) => `    function can_${perm.replace(/\./g, '_')}() { return hasAny(${quoteList(roles)}); }`)
  .join('\n');
rules = rules.replace('__PERMISSION_FUNCTIONS__', fns);

if (/__[A-Z_]+__/.test(rules)) throw new Error('Unreplaced placeholder left in firestore.rules');
fs.writeFileSync(path.join(root, 'firestore.rules'), rules);
console.log('firestore.rules generated');
