// File objects are the only input source. No filesystem, network or CP2K
// preprocessor execution is needed to read an accompanying coordinate file.
(() => {
  'use strict';
  const LIMIT = 32 * 1024 * 1024;
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const triple = (x, valid) => Array.isArray(x) && x.length === 3 && x.every(valid);
  const coordinate = x => Number.isFinite(x) && Math.abs(x) <= 1e6;
  const boundaries = ['NONE','X','Y','Z','XY','XZ','YZ','XYZ'];
  const safe = (s, length=512) => typeof s === 'string' && s.length <= length && !/[\x00-\x1F<>"]/.test(s);
  const label = s => String(s).replace(/[\x00-\x1F<>"]/g, '_').slice(0,512);
  function validateGeometry(m) {
    check(record(m) && Array.isArray(m.atoms) && m.atoms.length >= 1 && m.atoms.length <= 10000,
      '结构必须包含 1 至 10,000 个原子。');
    check(m.atoms.every(a => record(a) && typeof a.el === 'string' && /^[A-Z][a-z]?$/.test(a.el)
      && [a.x,a.y,a.z].every(coordinate)), '原子元素、坐标或单位异常。坐标绝对值须在 10⁶ Å 以内。');
    check(m.cell === null || triple(m.cell, row => triple(row, coordinate)),
      '晶胞应有三个三维向量，分量绝对值须在 10⁶ Å 以内。');
  }

  function xyz(model, periodic = model.periodic ?? (model.cell ? 'XYZ' : 'NONE')) {
    validateGeometry(model);
    check(boundaries.includes(periodic) && (model.cell || periodic === 'NONE'), '请为周期结构提供完整晶胞。');
    const pbc = [...'XYZ'].map(k => periodic.includes(k) ? 'T' : 'F').join(' ');
    const lattice = model.cell ? 'Lattice="' + model.cell.flat().join(' ') + '" ' : '';
    const lines = [model.atoms.length, lattice + 'Properties=species:S:1:pos:R:3 pbc="' + pbc + '"'];
    for (const {el,x,y,z} of model.atoms) lines.push([el,x,y,z].join(' '));
    return lines.join('\n') + '\n';
  }

  const choices = {
    run:['ENERGY','ENERGY_FORCE','GEO_OPT','CELL_OPT','MD'], periodic:boundaries,
    scf:['OT','DIAGONALIZATION'], optimizer:['BFGS','CG','LBFGS'], ensemble:['NVE','NVT']
  };
  // Copy only the schema's known fields. Incomplete numeric form input can
  // round-trip as a string and will be checked by CPInput before INP export.
  function projectSettings(raw, n) {
    check(record(raw), '项目缺少计算设置。');
    const defaults = CPInput.defaults, settings = {};
    const numeric = v => Number.isFinite(v) || safe(v,64);
    for (const [key, def] of Object.entries(defaults)) {
      const value = Object.hasOwn(raw,key) ? raw[key] : def;
      const error = '项目中的 ' + key + ' 设置无效。';
      if (key === 'kinds') {
        check(record(value) && Object.keys(value).length <= 118, error);
        settings.kinds = {};
        for (const [el, entry] of Object.entries(value)) {
          check(/^[A-Z][a-z]?$/.test(el) && record(entry), error);
          const found = CPData.elements[el]?.find(k => k.basis === entry.basis &&
            k.potential === entry.potential && k.file === entry.file);
          check(found, '项目中的 ' + el + ' 基组或赝势与内置目录不符。');
          settings.kinds[el] = {...found};
        }
      } else if (key === 'fixed') {
        check(Array.isArray(value) && value.length <= n && value.every(i => Number.isInteger(i) && i >= 1 && i <= n),
          '项目中的固定原子编号无效。');
        settings.fixed = [...new Set(value)].sort((a,b) => a-b);
      } else if (key === 'kmesh') {
        check(triple(value, numeric), error);
        settings.kmesh = value.slice();
      } else {
        const ok = Object.hasOwn(choices,key) ? choices[key].includes(value) :
          typeof def === 'number' ? numeric(value) :
          typeof def === 'boolean' ? typeof value === 'boolean' : safe(value,1024);
        check(ok, error);
        settings[key] = value;
      }
    }
    return settings;
  }

  function project(model, raw, filename) {
    validateGeometry(model);
    const settings = projectSettings(raw, model.atoms.length);
    // Reuse the structure reader for the element list and cell determinant.
    const restored = Structures.parse(xyz(model,settings.periodic), 'project.extxyz');
    check(safe(filename) && safe(model.name) && safe(model.format,64), '项目名称或来源文件名无效。');
    const notes = model.warnings ?? [];
    check(Array.isArray(notes) && notes.length <= 100 && notes.every(s => safe(s,1024)), '项目中的结构提示无效。');
    restored.name = model.name;
    restored.format = model.format;
    restored.fixed = [...settings.fixed];
    restored.warnings = [...notes];
    return {filename, model:restored, settings};
  }

  function save(model, settings, filename = model.name) {
    return JSON.stringify({format:'cp2k-studio', version:1, ...project(model,settings,filename)}, null, 2) + '\n';
  }
  function restore(text) {
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error('项目 JSON 无法解析，请检查文件是否完整。'); }
    check(record(data) && data.format === 'cp2k-studio' && data.version === 1,
      '请使用 CP2K Studio 保存的第 1 版项目 JSON 文件。');
    return project(data.model, data.settings, data.filename);
  }

  async function contents(file) {
    const text = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g,'\n');
    check(text.length <= LIMIT && !text.includes('\0'), '请导入不超过 32 MiB 的 UTF-8 文本文件。');
    return text;
  }
  async function expandIncludes(text, companions) {
    const files = new Map();
    for (const file of companions) {
      check(/\.inc$/i.test(file.name) && !files.has(file.name), '请仅选择一个 CP2K 输入和名称不重复的 .inc 文件。');
      files.set(file.name, file);
    }
    const loaded = new Map();
    const lines = text.split('\n');
    let size = text.length;
    for (const [i,line] of lines.entries()) {
      if (!/^\s*@INCLUDE\b/i.test(line)) continue;
      const match = line.match(/^\s*@INCLUDE\s+(?:"([^"]+)"|'([^']+)'|([^\s"'!#]+))\s*(?:[!#].*)?$/i);
      const key = (match?.[1] || match?.[2] || match?.[3] || '').replace(/^\.([\\/])/,'');
      check(safe(key) && /^[^\\/:\x00$]+\.inc$/i.test(key),
        '第 ' + (i+1) + ' 行的 @INCLUDE 仅支持同目录 .inc 文件名，请改用文件名并与主文件一起导入。');
      check(files.has(key), '缺少「' + key + '」。请将 CP2K 主文件与对应的 .inc 文件一起选中或拖入。');
      if (!loaded.has(key)) {
        const data = await contents(files.get(key));
        check(!/^\s*@/m.test(data), '请先展开 .inc 文件中的嵌套预处理指令。');
        loaded.set(key, data);
      }
      const data = loaded.get(key);
      size += data.length;
      check(size <= LIMIT, '展开 @INCLUDE 后的输入超过 32 MiB。');
      lines[i] = data;
    }
    check(loaded.size === files.size, '所选 .inc 文件中有主文件未引用的文件，请仅选择相应的附件。');
    return lines.join('\n');
  }
  async function read(files) {
    const selected = Array.from(files);
    check(selected.length > 0, '请先选择结构文件或项目。');
    check(selected.reduce((sum,f) => sum+f.size,0) <= LIMIT, '一次导入总大小不能超过 32 MiB。');
    const mains = selected.filter(f => !/\.(?:inc|input)$/i.test(f.name));
    check(mains.length === 1, '每次请导入一个结构或项目。若使用 .inc，请同时选中一个 .inp 主文件。DMol³ 的 .input 需要与同名 .car 一起导入。');
    const main = mains[0], filename = label(main.name);
    const cp2k = /\.(?:inp|restart)$/i.test(filename);
    const car = /\.car$/i.test(filename);
    const companion=car&&selected.find(f=>f!==main);
    if(companion)check(selected.length===2&&companion.name.toLowerCase()===filename.toLowerCase().replace(/\.car$/,'.input'),
      'CAR 只可配合同名的 DMol³ .input 文件。请确认二者原子顺序一致。');
    check(selected.length === 1 || cp2k || car, '可同时选中 .inp 和配套 .inc，或 .car 和同名 .input。');
    let text = await contents(main);
    if (/\.json$/i.test(filename)) return restore(text);
    if (cp2k) text = await expandIncludes(text, selected.filter(f => f !== main));
    const model = Structures.parse(text,filename);
    validateGeometry(model);
    if(companion) {
      const rows=(await contents(companion)).split('\n').map(x=>x.replace(/[#!].*$/,'').trim()).filter(Boolean);
      const starts=rows.map((row,i)=>/^opt_fixed\b/i.test(row)?i:-1).filter(i=>i>=0);
      check(starts.length===1&&/^opt_fixed$/i.test(rows[starts[0]]),'仅支持一个 Opt_fixed 区段，请检查 .input 或单独导入 CAR。');
      const ids=new Set();
      for(const row of rows.slice(starts[0]+1)){
        if(/^[a-z]/i.test(row))break;
        const m=/^(\d+)\s+XYZ$/i.exec(row);
        check(m&&+m[1]>=1&&+m[1]<=model.atoms.length,'Opt_fixed 仅支持逐行的有效原子编号和 XYZ 全固定标记。');
        ids.add(+m[1]);
      }
      check(ids.size,'没有找到 Opt_fixed 编号，请检查 .input 或单独导入 CAR。');
      model.fixed=Array.from(ids).sort((a,b)=>a-b);
      model.warnings.push('已从 DMol³ 的 Opt_fixed 读取 '+ids.size+' 个全固定原子，请确认原子顺序。未继承其他计算参数。');
    }else if(car)model.warnings.push('CAR 不含固定原子设置。如需继承 DMol³ 的 Opt_fixed，可另选同名 .input 与 CAR 一起导入。');
    return {model,settings:null,filename};
  }
  globalThis.StudioIO = Object.freeze({read,save,xyz});
})();
