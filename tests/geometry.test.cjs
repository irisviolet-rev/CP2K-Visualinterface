'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
for(const module of ['basis','structures','geometry','cp2k'])require('../src/'+module+'.js');
const {diag,nearestImage,cart,sub,len,vec,expand,box,sample}=Geo;

test('Distances use the nearest image even when rounding the fractional difference is wrong',()=>{
  assert.ok(Math.abs(nearestImage([9.9,0,0],diag(10)).distance-.1)<1e-10);
  const cell=[[7,0,0],[6.5,2,0],[.5,1,9]];
  for(const f of [[.49,.49,0],[1.7,-2.5,.79],[.2,.8,1],[-1.3,-.4,.88],[.64,.03,1.6]]){
    const p=cart(f,cell);
    let brute=Infinity;
    for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++)for(let k=-5;k<=5;k++)
      brute=Math.min(brute,len(sub(p,cart([i,j,k],cell))));
    assert.ok(Math.abs(brute-nearestImage(p,cell).distance)<1e-10);
  }
  assert.ok(nearestImage(cart([.49,.49,0],cell),cell).distance<1.2);
  assert.equal(nearestImage([0,0,0],diag(0)),null);
});
test('Slanted supercells translate atoms and carry fixed indices into every repeat',()=>{
  const model={atoms:[{el:'Si',x:1,y:2,z:1},{el:'O',x:2,y:3,z:1}],cell:[[3,0,0],[1,5,0],[0,0,7]]};
  const output=expand(model,[2,2,1],[2]);
  assert.deepEqual(output.fixed,[2,4,6,8]);
  assert.deepEqual(output.cell,[[6,0,0],[2,10,0],[0,0,7]]);
  assert.deepEqual(vec(output.atoms[6]),[5,7,1]);
  assert.throws(()=>expand(sample('rutile'),[20,20,20]),/10,000/);
});
test('Every bundled example can be exported and re-read',()=>{
  for(const name of ['rutile','silicon','water','benzene']){
    let model=sample(name);
    const periodic=model.cell?'XYZ':'NONE';
    if(periodic==='NONE')model=box(model);
    const result=CPInput.generate(model,{project:model.name,periodic});
    assert.deepEqual(result.errors,[]);assert.deepEqual(result.warnings,[]);
    const copy=Structures.parse(result.text,'file.inp');
    assert.equal(copy.atoms.length,model.atoms.length);
    copy.atoms.forEach((atom,i)=>{
      assert.equal(atom.el,model.atoms[i].el);
      assert.ok(len(sub(vec(atom),vec(model.atoms[i])))<1e-9);
    });
  }
});
