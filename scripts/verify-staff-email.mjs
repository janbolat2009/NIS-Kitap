// Manually mark a Firebase Auth account's e-mail as verified (for staff whose
// verification e-mail never arrived). Changes production data: run it only on purpose.
//
// Usage (PowerShell, from the NIS folder):
//   $env:FIREBASE_SERVICE_ACCOUNT = Get-Content -Raw "C:\path\to\service-account.json"
//   node scripts/verify-staff-email.mjs bekbolatov_zh@ast.nis.edu.kz
//
// The service account JSON is the one from Firebase console -> Project settings ->
// Service accounts -> Generate new private key. Never commit that file.
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const email = String(process.argv[2] || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node scripts/verify-staff-email.mjs <email>');
  process.exit(1);
}
const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) {
  console.error('FIREBASE_SERVICE_ACCOUNT is not set.');
  process.exit(1);
}

if (!getApps().length) initializeApp({ credential: cert(JSON.parse(raw)) });
const auth = getAuth();

const user = await auth.getUserByEmail(email).catch(() => null);
if (!user) {
  console.error(`No Firebase Auth account for ${email}. The person must register or sign in first.`);
  process.exit(2);
}
if (user.emailVerified) {
  console.log(`${email} is already verified (uid ${user.uid}). Nothing changed.`);
  process.exit(0);
}
await auth.updateUser(user.uid, { emailVerified: true });
console.log(`Verified ${email} (uid ${user.uid}).`);
