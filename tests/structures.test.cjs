'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/structures.js');
const {parse} = globalThis.Structures;
const close = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-8, value + ' vs ' + expected);

const cell = `data_sample
_cell_length_a 4.0(1)
_cell_length_b 6.0(5)
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 120
`;
const fractional = `loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
`;
const inversion = `_symmetry_space_group_name_H-M 'P -1'
loop_
_symmetry_equiv_pos_as_xyz
'x,y,z'
'-x,-y,-z'
`;
const sites = 'Al1 Al3+ 0 0 0 1.0\nO1 O2- 0.5(2) 0.25 0.125 1';
test('CIF handles multiline, quoted tokens, conventional uncertainties and oblique cells', () => {
  const model = parse(cell + `_publ_section_title
;A title
loop_
;
_space_group_IT_number 1
_chemical_formula_sum 'Al O' # info
` + fractional + sites.replace('O1 O2-', "'O1'\nO2-"), 'test.cif');
  assert.equal(model.name, 'test');
  assert.equal(model.format, 'CIF');
  assert.deepEqual(model.atoms.map(a => a.el), ['Al','O']);
  close(model.cell[1][0], -3);
  close(model.atoms[1].x, 1.25);
  close(model.atoms[1].y, 1.5 * Math.sqrt(3)/2);
  close(model.atoms[1].z, 1.25);
  assert.deepEqual(model.warnings, []);
});
test('CIF expands inversion while retaining just one atom at a special position', () => {
  const m = parse(cell + inversion + fractional + sites);
  assert.equal(m.atoms.length, 3);
  close(m.atoms[2].x, -.25);
  close(m.atoms[2].z, 8.75);
  assert.match(m.warnings[0], /展开/);
});
test('CIF accepts signed fractions, translations, modern key names and site multiplicities', () => {
  const str = cell + `loop_
_space_group_symop.id
_space_group_symop.operation_xyz
1 x,y,z
2 '1/2 - x, -y + 1/2, -z'
loop_
_atom_site.label
_atom_site.fract_x
_atom_site.fract_y
_atom_site.fract_z
_atom_site.site_symmetry_multiplicity
Si1 0.25 0.25 0.5 1
O2 0.125 0.25 0.5 2`;
  const m = parse(str);
  assert.equal(m.atoms.length, 3);
  close(m.atoms[2].x, .75);
  assert.throws(() => parse(str.slice(0,-1) + '3'), /多重度/);
});
test('CIF Cartesian coordinates preserve original positions including negative coordinates', () => {
  const str = cell + fractional.replaceAll('fract_', 'Cartn_') + 'C1 C -.5 2.1 1.33 1';
  const {atoms} = parse(str);
  close(atoms[0].x, -.5);
  close(atoms[0].y, 2.1);
  close(atoms[0].z, 1.33);
});
test('CIF rejects partial occupancy, overlapping sites, missing symmetry and malformed operations', () => {
  const sample = cell + inversion + fractional + sites;
  assert.throws(() => parse(sample.replace('1.0\nO1','0.5\nO1')), /部分占位/);
  assert.throws(() => parse(sample.replace('1.0\nO1','?\nO1')), /占位率/);
  assert.throws(() => parse(sample + '\nC2 C 0 1 0 1'), /重叠/);
  assert.throws(() => parse(cell + '_space_group_IT_number 225\n' + fractional + sites), /对称操作/);
  assert.throws(() => parse(sample.replace("'-x,-y,-z'", '')), /对称操作/);
  assert.throws(() => parse(sample.replace('-x,-y,-z', 'x,x,z')), /对称操作/);
  assert.throws(() => parse(sample.replace('-x,-y,-z', 'x,y,globalThis.eval(2)')), /对称操作/);
  assert.throws(() => parse(sample.replace('_angle_gamma 120', '_angle_gamma 180')), /夹角/);
  assert.throws(() => parse(sample + '\n' + sample), /多个结构/);
});

test('XYZ supports a blank comment, atomic numbers, Fortran D exponents and incomplete last frames', () => {
  const m = parse('\uFEFF1\r\n\r\nH 0 0 1\r\n2\r\ni = 4\r\n8 2d-1 0 0\r\nC 1 2 3\r\n3\r\nlast\r\nAl 1 2 3\r\n');
  assert.equal(m.format, 'XYZ');
  assert.equal(m.cell, null);
  assert.deepEqual(m.atoms, [{el:'O', x:.2,y:0,z:0}, {el:'C', x:1,y:2,z:3}]);
  assert.match(m.warnings.join(' '), /末帧不完整/);
  assert.match(m.warnings.join(' '), /第 2 帧/);
});
test('extXYZ reads arbitrary property order and lattice vectors, preserving explicit PBC', () => {
  const m = parse(`2
Lattice="2 0 0 -1 2 0 0 0 4" Properties=tag:I:1:pos:R:3:species:S:1:forces:R:3 pbc="T T F"
12 1 2 3 Si 10 12 1
22 3 2 1 O 11 11 9`, 'test.extxyz');
  assert.equal(m.format, 'extXYZ');
  assert.equal(m.periodic, 'XY');
  assert.deepEqual(m.cell[1], [-1,2,0]);
  assert.deepEqual(m.atoms[0], {el:'Si',x:1,y:2,z:3});
  assert.deepEqual(m.atoms[1], {el:'O',x:3,y:2,z:1});
});
test('XYZ rejects missing positions, malformed cells, nonfinite values and unknown elements', () => {
  assert.throws(() => parse('2\ntest\nH 1 2 3'), /不完整/);
  assert.throws(() => parse('1\nLattice="3 1 2"\nH 1 2 3'), /Lattice/);
  assert.throws(() => parse('1\npbc="T T T"\nH 1 2 3'), /Lattice/);
  assert.throws(() => parse('1\ntest\nXx 1 2 3'), /元素/);
  assert.throws(() => parse('1\ntest\nH 1 Infinity 3'), /无效/);
  assert.throws(() => parse('10001\ntest\nH 1 2 3'), /10,000/);
});

const poscar = `VASP
1
2 0 0
-1 3 0
0 0 4
Si O
1 2
Selective dynamics
Direct
0 0 0 F F F
0.25 0.5 0 T F T
0.5 0.25 0 T T T`;
test('POSCAR handles selective dynamics with a warning for partial freezes', () => {
  const m = parse(poscar, 'POSCAR');
  assert.equal(m.format, 'POSCAR');
  assert.deepEqual(m.fixed,[1]);
  assert.deepEqual(m.atoms[1], {el:'O',x:0,y:1.5,z:0});
  assert.match(m.warnings[0], /部分方向/);
});
test('POSCAR scales both lattice and Cartesian positions, including negative target volume', () => {
  const cart = poscar.replace('Direct','Cartesian');
  const m = parse(cart.replace('VASP\n1','VASP\n-192'),'CONTCAR');
  close(m.cell[2][2], 8);
  close(m.atoms[1].x, .5);
  const m2 = parse(cart.replace('VASP\n1','VASP\n1 2 3'),'test.vasp');
  assert.deepEqual(m2.cell[1],[-1,6,0]);
  assert.deepEqual(m2.atoms[1], {el:'O',x:.25,y:1,z:0});
  assert.throws(() => parse(poscar.replace('Si O\n',''), 'POSCAR'), /元素行/);
  assert.throws(() => parse(poscar.replace('2 0 0','0 0 0'), 'POSCAR'), /体积/);
});

const cp2k = `&FORCE_EVAL
 &SUBSYS
  &CELL
   ABC [angstrom] 4 6 10
   ALPHA_BETA_GAMMA [deg] 90 90 120
   PERIODIC XYZ
  &END CELL
  &COORD
   Si_blue 0.5 1/4 0.125 ! software kind
   O 0.4 0.4 0.4
   O 0.6 0.5 0.4
   SCALED T
  &END COORD
  &KIND "Si_blue"
   ELEMENT Si
  &END KIND
 &END SUBSYS
&END FORCE_EVAL
&MOTION
 &CONSTRAINT
  &FIXED_ATOMS
   COMPONENTS_TO_FIX XYZ
   LIST 1..2
  &END FIXED_ATOMS
 &END CONSTRAINT
&END MOTION`;
test('CP2K structural import handles kind names, SCALED after coordinates, angles, and plain FIXED_ATOMS', () => {
  const m = parse(cp2k,'input.inp');
  assert.equal(m.periodic,'XYZ');
  assert.equal(m.format,'CP2K');
  assert.equal(m.atoms[0].el,'Si');
  close(m.atoms[0].x,1.25);
  close(m.atoms[0].z,1.25);
  assert.deepEqual(m.fixed,[1,2]);
  const partial = parse(cp2k.replace('FIX XYZ','FIX XY'));
  assert.deepEqual(partial.fixed,[]);
  assert.match(partial.warnings.join(' '),/约束/);
});
test('CP2K supports explicit A/B/C and Bohr units, with no implicit execution of directives', () => {
  const input = `&CELL
A [bohr] 1 0 0
B 0 2 0
C 0 0 3
PERIODIC NONE
&END
&COORD
 UNIT bohr
 H 1 2 3
&END`;
  const m = parse(input);
  assert.equal(m.periodic,'NONE');
  close(m.cell[0][0], .529177210903);
  close(m.atoms[0].y, 2*.529177210903);
  assert.throws(() => parse('&SUBSYS\n@INCLUDE start.xyz\n&END','file.inp'), /@INCLUDE/);
  assert.throws(() => parse(input.replace('UNIT bohr','UNIT fake')), /单位/);
  assert.throws(() => parse(input.replace('B 0 2 0','')), /晶胞/);
});
