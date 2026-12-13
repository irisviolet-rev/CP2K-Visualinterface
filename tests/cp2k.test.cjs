'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/basis.js');
require('../src/cp2k.js');

const {generate} = globalThis.CPInput;
const {elements} = globalThis.CPData;
const water = {
  cell: [[20,0,0],[0,20,0],[0,0,20]],
  atoms: [{el:'O',x:10,y:10,z:10},{el:'H',x:10.958,y:10,z:10},{el:'H',x:9.76,y:10.927,z:10}]
};
const valid = (settings, model=water) => {
  const output = generate(model, settings);
  assert.deepEqual(output.errors, []);
  assert.match(output.text, /^&GLOBAL/);
  assert.doesNotMatch(output.text, /NaN|Infinity|undefined/);
  return output;
};
const invalid = (settings, model=water) => {
  const output = generate(model, settings);
  assert.ok(output.errors.length, 'Missing diagnostic for ' + JSON.stringify(settings));
  assert.equal(output.text, '');
  return output;
};

test('Defaults preserve Cartesian coordinates and use one KIND per element', () => {
  const {text, files} = valid();
  assert.deepEqual(files, ['BASIS_MOLOPT','GTH_POTENTIALS']);
  assert.match(text, /RUN_TYPE GEO_OPT/);
  assert.match(text, /&COORD\s+UNIT ANGSTROM\s+O\s+10\.0000000000/);
  assert.match(text, /H\s+9\.7600000000\s+10\.9270000000/);
  assert.equal(text.match(/&KIND /g).length, 2);
  assert.equal(text.match(/PERIODIC XYZ/g).length, 2);
  assert.match(text, /POISSON_SOLVER PERIODIC/);
  assert.match(text, /EPS_SCF 1E-6/);
  assert.match(text, /&OT\s+MINIMIZER CG/);
  assert.doesNotMatch(text, /&KPOINTS|&SMEAR|&DIAGONALIZATION|&VDW_POTENTIAL/);
});

test('Selected Zr / Al TZVP and O DZVP resolve to matching q values and two basis files', () => {
  const model = {
    cell:[[8,0,0],[-2,7,0],[0.01,0.2,10]],
    atoms:['Al','Al','Zr','O','O','O','O','O'].map((el,i) => ({el,x:i,y:1,z:1}))
  };
  const kinds = Object.fromEntries(['Zr','Al'].map(el =>
    [el, elements[el].find(k => k.basis.startsWith('TZVP-'))]));
  const {text,files} = valid({kinds,d3:true,dataDir:'/opt/cp2k/data/'},model);
  assert.deepEqual(files,['BASIS_MOLOPT','BASIS_MOLOPT_UCL','GTH_POTENTIALS','dftd3.dat']);
  assert.match(text,/TZVP-MOLOPT-SR-GTH-q12\s+POTENTIAL GTH-PBE-q12/);
  assert.match(text,/TZVP-MOLOPT-SR-GTH-q3\s+POTENTIAL GTH-PBE-q3/);
  assert.match(text,/DZVP-MOLOPT-GTH-q6\s+POTENTIAL GTH-PBE-q6/);
  assert.match(text,/TYPE DFTD3\(BJ\)/);
  assert.match(text,/B\s+-2\.0000000000\s+7\.0000000000/);
  for (const file of files) assert.ok(text.includes('/opt/cp2k/data/'+file+'\n'));
});

test('Isolated molecules match CELL and POISSON and check WAVELET padding', () => {
  const opts = {periodic:'NONE',run:'ENERGY'};
  const {text,warnings} = valid(opts);
  assert.deepEqual(warnings,[]);
  assert.equal(text.match(/PERIODIC NONE/g).length, 2);
  assert.match(text, /PREFERRED_FFT_LIBRARY FFTSG/);
  assert.match(text, /POISSON_SOLVER WAVELET/);
  assert.doesNotMatch(text, /&MOTION/);
  const moved = x => ({...water, atoms:[{...water.atoms[0],x},...water.atoms.slice(1)]});
  assert.equal(valid(opts,moved(2)).warnings.length,1);
  invalid(opts,moved(0));
  invalid(opts,moved(21));
  invalid({...opts,run:'CELL_OPT'});
  invalid({...opts,kmesh:[1,1,2],scf:'DIAGONALIZATION'});
});

test('Reject malformed and coincident sites, including lattice translations', () => {
  for (const model of [null, {}, {atoms:[]}, {...water,cell:null},
    {...water,cell:[[1,0,0],[1,0,0],[0,0,1]]},
    {...water,atoms:[{el:'O',x:0,y:0,z:NaN}]},
    {...water,atoms:[{el:'Xx',x:0,y:0,z:1}]},
    {...water,atoms:[null]}, {...water,atoms:new Array(3)},
    {...water,atoms:[...water.atoms, water.atoms[0]]},
    {...water,atoms:[...water.atoms, {...water.atoms[0],x:-10}]}]) {
    invalid({},model);
  }
});

test('Charge and spin checks use pseudopotential valence', () => {
  invalid({charge:1});
  invalid({charge:8});
  invalid({multiplicity:11});
  invalid({multiplicity:2});
  assert.match(valid({charge:1,multiplicity:2}).text, /MULTIPLICITY 2\s+UKS TRUE/);
  assert.match(valid({uks:true}).text, /MULTIPLICITY 1\s+UKS TRUE/);
  assert.match(valid({charge:'-1',multiplicity:'2'}).text, /CHARGE -1/);
});

test('Monkhorst-Pack and smearing use standard diagonalization', () => {
  invalid({kmesh:[2,2,2]});
  invalid({smear:true});
  const {text} = valid({scf:'DIAGONALIZATION',kmesh:[2,3,4],smear:true,multiplicity:3});
  assert.match(text, /SCHEME MONKHORST-PACK 2 3 4/);
  assert.match(text, /EXTRAPOLATION USE_PREV_P/);
  assert.match(text, /ALGORITHM STANDARD/);
  assert.match(text, /ADDED_MOS -1/);
  assert.match(text, /FIXED_MAGNETIC_MOMENT 2/);
  assert.doesNotMatch(text, /&OT/);
});

test('Optimization, dynamics, and single point force output respect task-specific options', () => {
  const one = valid({run:'ENERGY_FORCE',fixed:[1]});
  assert.doesNotMatch(one.text,/&MOTION|&FIXED_ATOMS/);
  assert.match(one.text,/&FORCES ON/);
  assert.equal(one.warnings.length,1);
  const lattice = valid({run:'CELL_OPT',pressure:1.5,optimizer:'LBFGS',fixed:[3,1,3]});
  assert.match(lattice.text,/STRESS_TENSOR ANALYTICAL/);
  assert.match(lattice.text,/EXTERNAL_PRESSURE 1.5/);
  assert.match(lattice.text,/OPTIMIZER LBFGS/);
  assert.match(lattice.text,/LIST 1 3\s+&END FIXED_ATOMS/);
  assert.equal(lattice.warnings.length,1);
  const md = valid({run:'MD',timestep:0.2,steps:50,temperature:420,fixed:[1]});
  assert.match(md.text,/ENSEMBLE NVT\s+STEPS 50\s+TIMESTEP 0\.2\s+TEMPERATURE 420/);
  assert.match(md.text,/TYPE CSVR/);
  assert.doesNotMatch(valid({run:'MD',ensemble:'NVE'}).text,/&THERMOSTAT/);
  invalid({run:'MD',temperature:0});
  invalid({run:'MD',steps:1.2});
  invalid({run:'MD',timestep:0});
  invalid({fixed:[0]});
  invalid({fixed:[4]});
  invalid({fixed:[1,2,3]});
});

test('Invalid or injected parameters never reach the output', () => {
  for (const opts of [{project:''},{project:'test\n&END GLOBAL'},{project:'../bad'},
      {dataDir:'foo\n&XC'},{dataDir:'foo # comment'},{dataDir:{}},
      {run:'no'},{periodic:'ABC'},{optimizer:'bad'},{scf:'none'},
      {maxScf:0},{eps:Infinity},{eps:0},{cutoff:''},{cutoff:'3.4 Ry'},
      {relCutoff:-1},{charge:null},{multiplicity:NaN},{d3:'false'},
      {kmesh:[0,1,1]},{kmesh:[2]},{kmesh:null},{fixed:'2,3'},
      {kinds:{H:{...elements.H[0],potential:'GTH-PBE-q2'}}},
      {kinds:{O:{...elements.O[0],basis:'bad\n&END'}}}]) {
    invalid(opts);
  }
});

test('All catalogue entries can be selected and rendered', () => {
  for (const [el, options] of Object.entries(elements)) {
    const pair = {...water, atoms:[{el,x:7,y:8,z:7},{el,x:9,y:8,z:7}]};
    for (const kind of options) {
      const {text,files} = valid({kinds:{[el]:kind}},pair);
      assert.ok(text.includes('BASIS_SET ' + kind.basis + '\n'));
      assert.ok(text.includes('POTENTIAL ' + kind.potential + '\n'));
      assert.ok(files.includes(kind.file));
    }
  }
});
