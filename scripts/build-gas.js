/**
 * Script utilitas untuk menggabungkan `src/core/logic.js` dan `src/gas/Code.gs`
 * menjadi satu file siap-tempel `dist/KodeLengkap.gs` + menyalin `dist/Index.html`
 * agar pemasangan di Google Apps Script cukup copy-paste 2 file saja.
 */
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const logicSrc = fs.readFileSync(path.join(rootDir, 'src', 'core', 'logic.js'), 'utf8');
const codeSrc = fs.readFileSync(path.join(rootDir, 'src', 'gas', 'Code.gs'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(rootDir, 'src', 'gas', 'Index.html'), 'utf8');

// Bersihkan blok module.exports agar rapi di editor Google Apps Script
const logicForGas = logicSrc.replace(/\/\/ Ekspor modul[\s\S]*$/m, '').trim();

fs.writeFileSync(path.join(rootDir, 'src', 'gas', 'Logic.gs'), logicForGas + '\n', 'utf8');

const distDir = path.join(rootDir, 'dist');
if (!fs.existsSync(distDir)) fs.mkdirSync(distDir, { recursive: true });

const gabungan = [
  '// ============================================================================',
  '// MIG CAFE — FILE BACKEND LENGKAP GOOGLE APPS SCRIPT (Code.gs)',
  '// Cara pasang: Buka Google Sheet -> Extensions -> Apps Script -> Tempel di Code.gs',
  '// ============================================================================\n',
  codeSrc.trim(),
  '\n\n// ==================== MODUL LOGIKA BISNIS INTI ====================\n',
  logicForGas
].join('\n') + '\n';

fs.writeFileSync(path.join(distDir, 'KodeLengkap.gs'), gabungan, 'utf8');
fs.writeFileSync(path.join(distDir, 'Index.html'), htmlSrc, 'utf8');

console.log('Berhasil membuat dist/KodeLengkap.gs dan dist/Index.html!');
