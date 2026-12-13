// node tests/build-basis.cjs <CP2K-v2023.2-data-directory> [--write]
// By default verify the committed catalog. No network access is needed.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

const directory = process.argv[2];
assert(directory && directory !== '--write', 'Supply the CP2K v2023.2 data directory');
const hash = {
  BASIS_MOLOPT: '686dd72e7601ee41d4a173e4c7c3946f1e750f03095090f44d3821c180a81a61',
  BASIS_MOLOPT_UCL: '71789c403362b4072f47e7ebb8cbc89e215a3eda5d54059ead597cebf965e413',
  GTH_POTENTIALS: 'a4307115bacdaa253e0faa24b3f9f7ba7c1dc60585cbd83691c65ff51d0db9fd',
};
function readData(file) {
  const text = fs.readFileSync(path.join(directory, file), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(createHash('sha256').update(text).digest('hex'), hash[file], 'Unexpected version of ' + file);
  return text.split('\n').map(line => line.split('#')[0].trim()).filter(Boolean);
}

// Use one consistent valence per element, including when the user changes basis.
// The U q14 entry has no bare GTH-PBE alias in this release.
const potentials = new Map();
const lines = readData('GTH_POTENTIALS');
for (const [i, line] of lines.entries()) {
  const [el, name, ...aliases] = line.split(/\s+/);
  const matched = /^GTH-PBE-q(\d+)$/.exec(name);
  if (!matched || !(aliases.includes('GTH-PBE') || (el === 'U' && matched[1] === '14'))) continue;
  const electrons = lines[i + 1].split(/\s+/).reduce((n, v) => n + Number(v), 0);
  assert.equal(electrons, Number(matched[1]), 'Valence mismatch for ' + el);
  assert(!potentials.has(el), 'Ambiguous default valence for ' + el);
  potentials.set(el, name);
}

const catalog = {};
for (const file of ['BASIS_MOLOPT', 'BASIS_MOLOPT_UCL']) {
  for (const line of readData(file)) {
    if (!/^[A-Z][a-z]?\s/.test(line)) continue;
    const [el, ...names] = line.split(/\s+/);
    const potential = potentials.get(el);
    for (const basis of names) {
      const m = /^(?:DZVPd?|TZVPd?|TZV2P[dX]?)-MOLOPT-(?:SR-)?GTH-(q\d+)$/.exec(basis);
      if (!m || potential !== 'GTH-PBE-' + m[1]) continue;
      const pairs = catalog[el] ??= [];
      assert(!pairs.some(p => p.basis === basis), 'Duplicate basis for ' + el + ' ' + basis);
      pairs.push({ basis, potential, file });
    }
  }
}
const order = ['DZVP', 'DZVPd', 'TZVP', 'TZVPd', 'TZV2P', 'TZV2Pd', 'TZV2PX'];
function rank(el, basis) {
  const sr = basis.includes('-SR-');
  return order.indexOf(basis.split('-')[0]) * 2 + Number(el === 'Cu' ? !sr : sr);
}
const entries = [];
for (const el of potentials.keys()) {
  const pairs = catalog[el];
  assert(pairs && pairs.length, 'Missing basis for ' + el);
  pairs.sort((a, b) => rank(el, a.basis) - rank(el, b.basis));
  assert(pairs[0].basis.startsWith('DZVP-'), 'Missing default basis for ' + el);
  entries.push('    ' + el + ': ' + JSON.stringify(pairs));
}
assert.equal(entries.length, 87);
for (const [el, q] of [['Zr', 12], ['Al', 3]]) {
  assert.equal(catalog[el][0].basis, 'DZVP-MOLOPT-SR-GTH-q' + q);
  assert(catalog[el].some(p => p.basis === 'TZVP-MOLOPT-SR-GTH-q' + q && p.file === 'BASIS_MOLOPT_UCL'));
}
assert.equal(catalog.O[0].basis, 'DZVP-MOLOPT-GTH-q6');
const generated = [
  '// Generated from CP2K v2023.2 by tests/build-basis.cjs. See tests/basis.md.',
  '(() => {',
  "  globalThis.CPData = { version: '2023.2', elements: {",
  entries.join(',\n'),
  '  } };',
  '})();',
  ''
].join('\n');
const destination = path.join(__dirname, '../src/basis.js');
if (process.argv.includes('--write')) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, generated);
}
assert.equal(fs.readFileSync(destination, 'utf8').replace(/\r\n/g, '\n'), generated);
console.log('Verified ' + entries.length + ' elements and ' + Object.values(catalog).flat().length + ' pairs.');
