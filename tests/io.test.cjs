'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const src of ['structures','basis','cp2k','geometry','io']) require('../src/' + src + '.js');
const {read,save,xyz} = globalThis.StudioIO;
const file = (name,data) => ({name,size:Buffer.byteLength(data),text:async () => data});
const inp = (line='@INCLUDE atoms.inc') => file('job.inp',
  '&SUBSYS\r\n&CELL\r\nABC 8 8 8\r\n&END\r\n  ' + line + '\r\n&END SUBSYS\r\n');
const inc = file('atoms.inc','&COORD\nSCALED\nSi 0.125 0.25 0.375\n&END COORD');

test('BIOSYM Cartesian molecular and lattice coordinates plus companion DMol3 constraints',async()=>{
  const body='H1 1 2 3 XXXX 1 xx H 0.0\nH2 1 2 3.76 XXXX 1 xx H 0.0\nend\nend';
  const car=prefix=>file('job.car','!BIOSYM archive 3\nPBC='+prefix+body);
  const crystal=car('ON\n\n!DATE\nPBC 5 6 7 90 90 120 (P1)\n');
  const {model}=await read([crystal,file('job.input','Opt_fixed\n1 XYZ\n\nSymmetry off')]);
  assert.deepEqual(model.fixed,[1]);assert.ok(Math.abs(model.cell[1][0]+3)<1e-9);
  assert.equal(model.atoms[1].z,3.76);
  const gas=(await read([car('OFF\nsample\n!DATE\n')])).model;
  assert.equal(gas.cell,null);assert.equal(gas.periodic,'NONE');
  await assert.rejects(read([crystal,file('bad.input','Opt_fixed\n1 XYZ')]),/同名/);
  await assert.rejects(read([crystal,file('job.input','Opt_fixed\n1 XY')]),/全固定/);
  await assert.rejects(read([car('ON\n\n!DATE\nPBC 5 6 7 90 90 120 (P-1)\n')]),/P1/);
  await assert.rejects(read([car('2D\n\n!DATE\n')]),/PBC/);
});
test('Only supplied .inc files are expanded, in main-file order, preserving coordinates', async () => {
  const part = file('coords 2.inc','Si 4 5 6\n');
  const main = inp('&COORD\n@include "./coords 2.inc" ! comment\n@INCLUDE tail.inc\n&END COORD');
  const {model,settings,filename} = await read([file('tail.inc','O 1 2 3'),main,part]);
  assert.equal(settings,null);
  assert.equal(filename,'job.inp');
  assert.deepEqual(model.atoms, [{el:'Si',x:4,y:5,z:6},{el:'O',x:1,y:2,z:3}]);
  const quoted = await read([inc,inp("@include './atoms.inc' # test")]);
  assert.deepEqual(quoted.model.atoms, [{el:'Si',x:1,y:2,z:3}]);
  const basic = await read([file('molecule.xyz','1\n\nO 0 0 0')]);
  assert.equal(basic.model.cell,null);
  assert.equal(basic.model.name,'molecule');
});

test('Missing, duplicate, unrelated, nested and nonlocal includes are rejected',async () => {
  await assert.rejects(read([inp()]), /atoms\.inc.*一起/);
  await assert.rejects(read([inc]), /主文件/);
  await assert.rejects(read([inp(),inc,inc]), /不重复/);
  await assert.rejects(read([inp(),inc,file('extra.inc','')]), /未引用/);
  await assert.rejects(read([inp(),file('atoms.inc','@include nested.inc')]), /嵌套/);
  await assert.rejects(read([inp(),inp()]), /一个结构/);
  for (const s of ['../atoms.inc','C:\\atoms.inc','https://site/atoms.inc','atoms.xyz','$DIR.inc']) {
    await assert.rejects(read([inp('@include ' + s),inc]), /同目录/);
  }
});

test('extXYZ round-trips a skew cell, periodic and nonperiodic structures', () => {
  const m = Geo.sample('rutile');
  m.cell[1][0] = -1.5;
  for(const periodic of ['XYZ','XY','NONE']){
    const restored = Structures.parse(xyz(m,periodic),'model.extxyz');
    assert.deepEqual(restored.atoms,m.atoms);
    assert.deepEqual(restored.cell,m.cell);
    assert.equal(restored.periodic,periodic);
  }
  const h2o = Geo.sample('water');
  assert.equal(Structures.parse(xyz(h2o),'h2o.xyz').cell,null);
  assert.throws(()=>xyz(h2o,'XYZ'),/晶胞/);
});

const settings = {...CPInput.defaults,project:'TiO2_frozen',fixed:[1,2],kinds:{Ti:CPData.elements.Ti[1]},
  scf:'DIAGONALIZATION', kmesh:[2,2,1], d3:true, dataDir:'/cp2k/data'};
const model = Geo.sample('rutile');
const json = () => save(model,settings,'rutile.cif');
const project = data => read([file('experiment.json', data)]);
test('Editable project restores CP2K text, source filename, basis and constraints',async () => {
  const result = await project(json());
  assert.equal(result.filename,'rutile.cif');
  assert.deepEqual(result.settings,settings);
  assert.deepEqual(result.model.fixed,[1,2]);
  assert.deepEqual(result.model.atoms,model.atoms);
  const before = CPInput.generate(model,settings), after = CPInput.generate(result.model,result.settings);
  assert.deepEqual(before.errors,[]);
  assert.equal(before.text,after.text);
  const draft = await project(save(model,{...settings,maxScf:'',eps:'1e-',cutoff:'600 Ry'}));
  assert.equal(draft.settings.eps,'1e-');
  assert.equal(draft.settings.cutoff,'600 Ry');
  assert.ok(CPInput.generate(draft.model,draft.settings).errors.length);
});
test('Hostile project fields are dropped or rejected, including prototype names', async () => {
  const data = JSON.parse(json());
  data.settings.extra = 'x';
  data.settings.kinds.Ti.extra = {payload:true};
  const {settings:parsed} = await project(JSON.stringify(data).replace('"version":1','"version":1,"__proto__":{"bad":true}'));
  assert.deepEqual(parsed,settings);
  assert.equal(Object.prototype.bad,undefined);
  for(const mutate of [
    p=>p.version=5, p=>p.model.atoms[0].x=null, p=>p.model.atoms[0].x=1e90,
    p=>p.model.atoms[0].el='Xx', p=>p.model.cell[0]=[0,0,0], p=>p.settings.fixed=[0],
    p=>p.settings.project='<b>name', p=>p.settings.kmesh=[1], p=>p.model.warnings=['<img>'],
    p=>p.settings.kinds.Ti.file='malicious', p=>p.settings.kinds=JSON.parse('{"__proto__":{}}')
  ]) {
    const p = JSON.parse(json());
    mutate(p);
    await assert.rejects(project(JSON.stringify(p)));
  }
  await assert.rejects(project('{'),/JSON/);
  await assert.rejects(read([{size:100e6,name:'large.xyz'}]),/MiB/);
});
