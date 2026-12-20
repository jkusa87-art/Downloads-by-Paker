'use strict';
// Generate an exact list of installed files. Do not remove arbitrary user files.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '../dist/win-unpacked'));
const lines = [];
function visit(dir, relative = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
    if (/["$\r\n]/.test(e.name) || e.isSymbolicLink()) throw new Error('Unsupported installer path');
    const rel = relative ? relative + '\\' + e.name : e.name;
    if (e.isDirectory()) { visit(path.join(dir, e.name), rel); lines.push('RMDir "$INSTDIR\\' + rel + '"'); }
    else if (e.isFile() && !/\.pdb$/i.test(e.name)) lines.push('Delete "$INSTDIR\\' + rel + '"');
  }
}
visit(root);
if (!lines.length) throw new Error('No files');
fs.writeFileSync(path.join(__dirname, 'uninstall-files.nsh'), lines.join('\n') + '\n');
