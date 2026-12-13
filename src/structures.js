// Offline structure import. Coordinates and cell vectors are in Å. Indices start at 1.
(() => {
  'use strict';
  const MAX_ATOMS = 10000;
  const elements = ('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr ' +
    'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu ' +
    'Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg ' +
    'Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' ');
  function check(ok, message) { if (!ok) throw new Error(message); }
  function count(n) {
    check(Number.isSafeInteger(n) && n > 0, '请提供至少含一个原子的结构。');
    check(n <= MAX_ATOMS, '结构超过 10,000 个原子，请缩小模型后重新导入。');
    return n;
  }
  function element(value, label = false) {
    const v = String(value ?? '').trim();
    const m = v.match(label ? /^([A-Za-z]{1,2})(?=$|[^A-Za-z])/ : /^([A-Za-z]{1,2})$/);
    const el = m && (m[1][0].toUpperCase() + m[1].slice(1).toLowerCase());
    check(el && elements.includes(el), '无法识别元素「' + v.slice(0, 32) + '」，请使用标准元素符号。');
    return el;
  }
  function num(value, title = '坐标') {
    let v = String(value ?? '').trim().replace(/\(\d+\)(?=[EeDd]|$)/, '').replace(/[dD]/, 'E');
    const fraction = v.match(/^([+-]?\d+)\/(\d+)$/);
    const n = fraction ? Number(fraction[1]) / Number(fraction[2])
      : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(v) ? Number(v) : NaN;
    check(Number.isFinite(n), title + '缺失或无效「' + v.slice(0, 32) + '」。');
    return n;
  }
  const triple = (fields, title = '坐标') => [0, 1, 2].map(i => num(fields[i], title));
  const atom = (el, [x, y, z]) => ({ el, x, y, z });
  const cart = (p, c) => [0, 1, 2].map(i => p[0] * c[0][i] + p[1] * c[1][i] + p[2] * c[2][i]);
  const det = ([a, b, c]) => a[0] * (b[1]*c[2] - b[2]*c[1])
    - a[1] * (b[0]*c[2] - b[2]*c[0]) + a[2] * (b[0]*c[1] - b[1]*c[0]);
  function validCell(c) {
    const v = det(c);
    check(Number.isFinite(v) && Math.abs(v) > 1e-9, '晶胞体积为零或无效，请检查晶格向量。');
    return c;
  }
  function abc([a,b,c], angles = [90,90,90]) {
    check(a > 0 && b > 0 && c > 0, '晶胞边长必须大于零。');
    check(angles.every(n => n > 0 && n < 180), '晶胞夹角必须在 0° 和 180° 之间。');
    const [al,be,ga] = angles.map(n => n * Math.PI / 180);
    const cos = x => x === Math.PI / 2 ? 0 : Math.cos(x);
    const x = cos(be), y = (cos(al) - x*cos(ga)) / Math.sin(ga);
    check(1 - x*x - y*y > 0, '晶胞夹角组合无效，无法构造三维晶胞。');
    return validCell([[a,0,0], [b*cos(ga), b*Math.sin(ga), 0], [c*x, c*y, c*Math.sqrt(1 - x*x - y*y)]]);
  }

  // CIF 1.1 loop rows may span lines. Quoted values are always data, even if
  // they happen to start with "_", "loop_", or "data_".
  function cifBlocks(text) {
    const lines = text.split('\n'), tokens = [];
    for (let l = 0; l < lines.length; l++) {
      const s = lines[l];
      if (s[0] === ';') {
        const start = l;
        while (++l < lines.length && lines[l][0] !== ';') {}
        check(l < lines.length, 'CIF 多行文本未闭合。');
        tokens.push({ value: lines.slice(start,l).join('\n').slice(1) });
        continue;
      }
      let i = 0;
      while (i < s.length) {
        if (/\s/.test(s[i])) { i++; continue; }
        if (s[i] === '#') break;
        if (s[i] === '"' || s[i] === "'") {
          const q = s[i++], start = i;
          while (i < s.length && !(s[i] === q && (i + 1 === s.length || /\s/.test(s[i + 1])))) i++;
          check(i < s.length, 'CIF 第 ' + (l + 1) + ' 行引号未闭合。');
          tokens.push({value: s.slice(start, i++)});
        } else {
          const start = i;
          while (i < s.length && !/\s/.test(s[i])) i++;
          const value = s.slice(start, i);
          if (/^(?:_|data_|loop_$|stop_$|save_|global_$)/i.test(value))
            tokens.push({key: value.toLowerCase().replace(/\./g, '_')});
          else tokens.push({value});
        }
      }
    }
    const blocks = [];
    const newBlock = () => {
      const block = { fields: new Map(), loops: [] };
      blocks.push(block);
      return block;
    };
    let block = newBlock(), i = 0;
    while (i < tokens.length) {
      const key = tokens[i++].key;
      check(key, 'CIF 出现多余数据，请检查字段或引号。');
      if (key.startsWith('data_')) block = newBlock();
      else if (key === 'loop_') {
        const heads = [], rows = [];
        while (tokens[i]?.key?.startsWith('_')) heads.push(tokens[i++].key);
        check(heads.length && new Set(heads).size === heads.length, 'CIF 表头缺失或重复。');
        while (i < tokens.length && !tokens[i].key) {
          const row = [];
          for (let j = 0; j < heads.length; j++) {
            check(tokens[i] && !tokens[i].key, 'CIF 表格列数不符，请检查 ' + heads[0] + '。');
            row.push(tokens[i++].value);
          }
          rows.push(row);
        }
        block.loops.push({heads, rows});
      } else if (key.startsWith('_')) {
        check(tokens[i] && !tokens[i].key, 'CIF 缺少 ' + key + ' 的值。');
        block.fields.set(key, tokens[i++].value);
      } else check(key === 'stop_', '暂不支持此 CIF 数据块，请导出单一结构的 CIF。');
    }
    return blocks;
  }

  // Parse the crystallographic affine map W*x + w as signed terms. Input
  // never becomes executable code. Operations are in fractional coordinates.
  function operation(value) {
    const error = 'CIF 对称操作无效或不支持「' + value.slice(0, 48) + '」。请导出完整 P1 晶胞。';
    const axes = value.toLowerCase().replace(/\s/g, '').replace(/−/g, '-').split(',');
    check(axes.length === 3, error);
    const matrix = axes.map(axis => {
      const row = [0,0,0,0], terms = axis.match(/[+-]?[^+-]+/g);
      check(terms && terms.join('') === axis && terms.length <= 6, error);
      for (const term of terms) {
        const sign = term.startsWith('-') ? -1 : 1;
        const v = term.replace(/^[+-]/, '');
        const idx = ['x','y','z'].indexOf(v);
        if (idx >= 0) row[idx] += sign;
        else {
          check(/^(?:\d+\/\d+|\d+\.?\d*|\.\d+)$/.test(v), error);
          row[3] += sign * num(v, '对称操作');
        }
      }
      return row;
    });
    check(Math.abs(det(matrix)) === 1, error);
    return matrix;
  }
  const wrap = v => v - Math.floor(v);
  function cifOps({fields, loops}, warnings) {
    const names = ['_space_group_symop_operation_xyz','_symmetry_equiv_pos_as_xyz'];
    const group = [...fields].filter(([k,v]) =>
      /^_(?:space_group_(?:it_number|name_h-m(?:_alt|_ref|_full)?|name_hall)|symmetry_(?:int_tables_number|space_group_name_h-m|space_group_name_hall))$/.test(k)
      && v !== '?' && v !== '.');
    const p1 = group.every(([,v]) => /^(?:1|p1|p111)$/i.test(v.replace(/\s/g, '')));
    let values = [];
    for (const name of names) {
      const table = loops.find(({heads}) => heads.includes(name));
      if (table) values = table.rows.map(row => row[table.heads.indexOf(name)]);
      else if (fields.has(name)) values = [fields.get(name)];
      if (values.length) break;
    }
    if (!values.length && !group.length) warnings.push('CIF 未声明空间群或对称操作，按已展开的 P1 晶胞读取。');
    check(values.length <= 384, 'CIF 对称操作过多，请导出 P1 晶胞。');
    const ops = (values.length ? values : ['x,y,z']).map(operation);
    const identity = op => op.every((row,i) => row.slice(0,3).every((v,j) => v === Number(i === j)) && Number.isInteger(row[3]));
    check(ops.some(identity) && (p1 || ops.some(op => !identity(op))),
      'CIF 的空间群缺少完整对称操作，请先展开为 P1 或导出带对称操作的 CIF。');
    check(!group.length || !p1 || ops.every(identity), 'CIF 声明了 P1，但对称操作与之冲突。');
    return ops;
  }

  function parseCIF(text, warnings) {
    const structures = [];
    for (const block of cifBlocks(text)) {
      for (const loop of block.loops) {
        if (loop.heads.includes('_atom_site_fract_x') || loop.heads.includes('_atom_site_cartn_x')) {
          structures.push({block, ...loop});
        }
      }
    }
    check(structures.length, 'CIF 未找到原子坐标表，请检查 _atom_site_fract_x 等字段。');
    check(structures.length === 1, 'CIF 中包含多个结构，请拆分后逐个导入。');
    const {block, heads, rows} = structures[0], fields = block.fields;
    count(rows.length);
    const lengths = ['a','b','c'].map(k => num(fields.get('_cell_length_' + k), '晶胞边长 ' + k));
    const angles = ['alpha','beta','gamma'].map(k => num(fields.get('_cell_angle_' + k), '晶胞夹角 ' + k));
    const cell = abc(lengths, angles);
    const ops = cifOps(block, warnings);
    const col = key => heads.indexOf('_atom_site_' + key);
    const frac = col('fract_x') >= 0;
    const coords = ['x','y','z'].map(s => col((frac ? 'fract_' : 'cartn_') + s));
    const elem = col('type_symbol'), label = col('label'), occ = col('occupancy');
    const mult = Math.max(col('site_symmetry_multiplicity'), col('symmetry_multiplicity'));
    check(coords.every(i => i >= 0) && (elem >= 0 || label >= 0), 'CIF 缺少元素符号、标签或完整的三列原子坐标。');
    if (!frac) check(![...fields.keys()].some(k => k.includes('_transf_')), 'CIF 含坐标转换矩阵，请改用分数坐标。');
    const atoms = [], seen = new Map();
    const [a,b,c] = cell;
    // Periodic bins locate duplicates across opposite faces, including special positions.
    const bins = 100000;
    const key = (i,j,k) => ((i+bins)%bins*bins + (j+bins)%bins)*bins + (k+bins)%bins;
    function add(el, p, site) {
      const [i,j,k] = p.map(v => Math.floor(wrap(v)*bins));
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
        const prev = seen.get(key(i+di,j+dj,k+dk));
        if (!prev || !p.every((v,d) => Math.abs(v-prev.p[d]-Math.round(v-prev.p[d])) < 1/bins)) continue;
        check(prev.site === site, 'CIF 不同原子位点在周期边界下重叠，请检查占位和对称操作。');
        return;
      }
      count(atoms.length + 1);
      seen.set(key(i,j,k), {p,site});
      atoms.push(atom(el, cart(p, cell)));
    }
    for (const [index,row] of rows.entries()) {
      const site = row[label] || String(index + 1);
      if (occ >= 0) {
        const occupancy = num(row[occ], '原子 ' + site + ' 的占位率');
        check(Math.abs(occupancy - 1) < 1e-8,
          '原子 ' + site + ' 的占位率为 ' + occupancy + '。部分占位不能直接用于计算，请先建立显式有序结构或 SQS。');
      }
      const el = element(row[elem >= 0 ? elem : label], true);
      let p = coords.map(i => num(row[i]));
      if (!frac) {
        const z = p[2]/c[2], y = (p[1] - z*c[1])/b[1];
        p = [(p[0] - z*c[0] - y*b[0])/a[0], y, z];
      }
      const before = atoms.length;
      if (ops.length === 1) add(el, p, index);
      else for (const op of ops) add(el, op.map(([x,y,z,t]) => wrap(x*p[0] + y*p[1] + z*p[2] + t)), index);
      if (mult >= 0 && !['.','?'].includes(row[mult])) {
        check(atoms.length - before === num(row[mult], '位点多重度'),
          '位点 ' + site + ' 展开后的原子数与声明的多重度不符，请检查对称操作或导出 P1。');
      }
    }
    if (ops.length > 1) warnings.push('已按 ' + ops.length + ' 条对称操作将 ' + rows.length + ' 个位点展开为 ' + atoms.length + ' 个原子。');
    return { atoms, cell, format:'CIF' };
  }

  const fields = line => line.trim().split(/\s+/);
  function bool(word) {
    if (/^(?:\.?t(?:rue)?\.?|1|yes|on)$/i.test(word)) return true;
    check(/^(?:\.?f(?:alse)?\.?|0|no|off)$/i.test(word), '无法识别逻辑值「' + word + '」。');
    return false;
  }
  function parseXYZ(text, warnings) {
    // Identify the last complete frame before decoding any coordinates.
    const lines = text.trim().split('\n');
    let i = 0, frame, frames = 0;
    while (i < lines.length) {
      if (!lines[i].trim()) { i++; continue; }
      check(/^\d+$/.test(lines[i].trim()), 'XYZ 第 ' + (i+1) + ' 行应为原子数。');
      const n = count(Number(lines[i]));
      if (i + n + 2 > lines.length || (frame && fields(lines[i+n+1]).length < 4 && i+n+2 === lines.length)) {
        check(frame, 'XYZ 不完整，请检查原子数、注释行和坐标。');
        warnings.push('XYZ 末帧不完整，已跳过。');
        break;
      }
      frame = { n, comment:lines[i+1], start:i+2 };
      i += n + 2;
      frames++;
    }
    check(frame, '没有完整的 XYZ 帧。');
    if (frames > 1) warnings.push('已读取最后一个完整帧（第 ' + frames + ' 帧）。');
    const {comment, start, n} = frame;
    const options = new Map();
    for (const m of comment.matchAll(/(?:^|\s)(Lattice|Properties|pbc)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|(\S+))/gi)) {
      options.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? m[5]);
    }
    let cell = null, periodic, species = 0, position = 1, byNumber = false;
    if (options.has('lattice')) {
      const v = fields(options.get('lattice')).map(x => num(x, 'XYZ 晶格向量'));
      check(v.length === 9, 'extXYZ 的 Lattice 需包含 9 个数。');
      cell = validCell([v.slice(0,3),v.slice(3,6),v.slice(6,9)]);
    }
    if (options.has('pbc')) {
      const pbc = fields(options.get('pbc')).map(bool);
      check(pbc.length === 3 || pbc.length === 1, 'extXYZ 的 pbc 格式有误。');
      periodic = [...'XYZ'].filter((_,k) => pbc[k] ?? pbc[0]).join('') || 'NONE';
      check(cell || periodic === 'NONE', 'extXYZ 声明了周期边界，但缺少 Lattice 晶胞。');
    }
    if (!cell) warnings.push('XYZ 不含晶胞，坐标按 Å 读取。若原始模型为周期结构，请补充晶胞和边界条件。');
    if (options.has('properties')) {
      const spec = options.get('properties').split(':');
      let offset = 0;
      species = position = -1;
      for (let j = 0; j < spec.length; j += 3) {
        const size = Number(spec[j+2]), key = spec[j].toLowerCase();
        check(Number.isSafeInteger(size) && size > 0, 'extXYZ 的 Properties 列定义不完整。');
        if (['species','symbol','element'].includes(key) && size === 1) { species = offset; byNumber = false; }
        if (['z','numbers'].includes(key) && size === 1 && species < 0) { species = offset; byNumber = true; }
        if (['pos','positions'].includes(key) && size === 3) position = offset;
        if (key === 'move_mask') warnings.push('未导入 extXYZ 的 move_mask 约束，请重新设置固定原子。');
        offset += size;
      }
      check(species >= 0 && position >= 0, 'extXYZ 需要 species 或 Z 元素列和 pos 三维坐标列。');
    }
    const atoms = [];
    for (let j = 0; j < n; j++) {
      const cols = fields(lines[start+j]), value = cols[species];
      const el = byNumber || /^\d+$/.test(value) ? element(elements[Number(value)-1]) : element(value);
      atoms.push(atom(el, triple(cols.slice(position, position+3), 'XYZ 第 ' + (start+j+1) + ' 行坐标')));
    }
    return { atoms, cell, periodic, format:options.size ? 'extXYZ' : 'XYZ' };
  }

  function parsePOSCAR(text, warnings) {
    const rows = text.split('\n').slice(1).map(line => line.split(/[!#]/)[0].trim()).filter(Boolean);
    check(rows.length >= 8, 'POSCAR 不完整，请检查晶格向量、元素列表和原子数。');
    const scale = fields(rows[0]).map(v => num(v,'POSCAR 缩放系数'));
    const raw = validCell(rows.slice(1,4).map(line => triple(fields(line),'晶格向量')));
    if (scale.length === 1) {
      const s = scale[0] < 0 ? Math.cbrt(-scale[0] / Math.abs(det(raw))) : scale[0];
      scale.splice(0,1,s,s,s);
    }
    check(scale.length === 3 && scale.every(s => s > 0), 'POSCAR 需要一个非零缩放系数或三个正数。');
    const rescale = p => p.map((v,k) => v*scale[k]);
    const cell = validCell(raw.map(rescale));
    check(!/^\d/.test(rows[4]), 'POSCAR 缺少元素行，请改用带元素列表的 VASP 5 或更新格式。');
    const species = fields(rows[4]).map(v => element(v.split('_')[0]));
    const sizes = fields(rows[5]).map(Number);
    check(species.length === sizes.length && sizes.every(n => Number.isSafeInteger(n) && n >= 0),
      'POSCAR 元素行与数量行不匹配。');
    const n = count(sizes.reduce((a,b) => a+b, 0));
    const selective = /^s/i.test(rows[6]);
    let i = selective ? 7 : 6;
    const direct = /^d/i.test(rows[i]);
    check(direct || /^[ck]/i.test(rows[i]), 'POSCAR 需要 Direct 或 Cartesian 坐标类型。');
    check(rows.length - ++i >= n, 'POSCAR 坐标行数少于声明的原子数。');
    const atoms = [], fixed = [];
    let partial = 0;
    for (const [k,el] of species.entries()) {
      for (let j = 0; j < sizes[k]; j++) {
        const data = fields(rows[i++]), p = triple(data);
        atoms.push(atom(el, direct ? cart(p,cell) : rescale(p)));
        if (selective) {
          check(data.length >= 6, 'POSCAR 缺少 Selective dynamics 的 T/F 标志。');
          const movable = data.slice(3,6).map(bool);
          if (movable.every(v => !v)) fixed.push(atoms.length);
          else if (movable.some(v => !v)) partial++;
        }
      }
    }
    if (partial) warnings.push('有 ' + partial + ' 个原子仅部分方向固定，已忽略这些方向约束，请在导出后补充。');
    if (i < rows.length) warnings.push('仅导入 POSCAR 结构和全固定原子，已忽略后续速度等信息。');
    return { atoms, cell, fixed, format:'POSCAR' };
  }

  // BIOSYM CAR stores Cartesian coordinates, including in periodic files.
  function parseCAR(text,warnings) {
    const lines=text.trim().split('\n');
    check(/^!BIOSYM\s+archive\s+\d+/i.test(lines[0]),'CAR 缺少 BIOSYM 文件头。');
    const pbc=/^PBC\s*=\s*(ON|OFF)\s*$/i.exec(lines[1]?.trim());
    check(pbc,'仅支持 PBC=ON 或 PBC=OFF 的单帧 CAR 文件。');
    check(/^!\s*DATE/i.test(lines[3]?.trim()),'CAR 文件缺少标题行或 !DATE。');
    const periodic=pbc[1].toUpperCase()==='ON'?'XYZ':'NONE';
    let cell=null,i=4;
    if(periodic==='XYZ') {
      const p=fields(lines[i++]||'');
      check(/^PBC$/i.test(p[0])&&p.length>=7,'CAR 缺少完整的三维晶胞。');
      check(!p[7]||/^\(?P1\)?$/i.test(p.slice(7).join('')),'CAR 请先展开为 P1 晶胞。');
      cell=abc(triple(p.slice(1),'晶胞长度'),triple(p.slice(4),'晶胞角度'));
    }
    let ends=0,partials=false;
    const atoms=[];
    for(;i<lines.length;i++) {
      const line=lines[i].trim();if(!line)continue;
      check(ends<2,'CAR 包含多帧，请导出单个结构。');
      if(/^end$/i.test(line)){ends++;continue;}
      ends=0;
      const p=fields(line);
      check(p.length===9,'CAR 第 '+(i+1)+' 行需要标准的 9 列原子记录。');
      count(atoms.length+1);
      atoms.push(atom(element(p[7]),triple(p.slice(1))));
      if(num(p[8],'CAR 电荷')!==0)partials=true;
    }
    check(ends===2,'CAR 结束标记不完整，请检查末尾的两行 end。');
    if(partials)warnings.push('CAR 中的原子部分电荷未用于设置体系总电荷，请确认总电荷和多重度。');
    return {atoms,cell,periodic,format:'CAR'};
  }

  // Limit XSD to explicit identity mappings or a single molecular model.
  function parseXSD(text,warnings) {
    check(typeof DOMParser!=='undefined','请在 CP2K Studio 界面中打开 XSD。');
    check(!/<!DOCTYPE|<!ENTITY/i.test(text),'不支持含 DTD 或实体定义的 XSD。');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    const root=doc.documentElement;
    check(root?.localName==='XSD'&&!doc.querySelector('parsererror'),'XSD XML 无法解析。请使用 Materials Studio 的结构文件。');
    const groups=root.querySelectorAll('AtomisticTreeRoot > SymmetrySystem, AtomisticTreeRoot > Molecule');
    check(groups.length===1,'XSD 请保留单一三维周期结构或单分子模型。');
    const crystal=groups[0].localName==='SymmetrySystem';
    const mappings=groups[0].querySelectorAll('MappingSet > MappingFamily > IdentityMapping');
    const container=crystal?mappings[0]:groups[0];
    const vector=(node,key)=>{
      const v=(node.getAttribute(key)||'').split(',');
      check(v.length===3,'XSD 缺少完整的 '+key+' 坐标。');
      return triple(v,key);
    };
    let cell=null;
    if(crystal) {
      check(mappings.length===1&&!groups[0].querySelector('ImageMapping'),'XSD 存在额外映射，请先展开为 P1 或导出 CIF。');
      const sg=container.querySelectorAll('SpaceGroup');
      check(sg.length===1,'XSD 缺少唯一的 SpaceGroup。');
      const group=(sg[0].getAttribute('GroupName')||'').replace(/\s+/g,'');
      const op=(sg[0].getAttribute('Operators')||'').trim().replace(/;$/,'');
      const identity=[1,0,0,0,0,1,0,0,0,0,1,0];
      const pieces=op.split(',');
      const isIdentity=pieces.length===12&&pieces.every((v,i)=>v.trim()!==''&&Number(v)===identity[i]);
      check((/^P1$/i.test(group)||((!group||group==='GroupName')&&isIdentity))&&(!op||isIdentity),
        'XSD 仅支持明确的 P1 晶胞，请先展开对称性或导出带对称操作的 CIF。');
      cell=validCell(['AVector','BVector','CVector'].map(key=>vector(sg[0],key)));
    }
    const nodes=Array.from(container.children).filter(node=>node.localName==='Atom3d');
    check(nodes.length===root.querySelectorAll('Atom3d').length,'XSD 包含多个原子层级，请导出普通 P1 结构。');
    count(nodes.length);
    const atoms=nodes.map(node=>{
      for(const key of ['Occupancy','FractionalOccupancy'])if(node.hasAttribute(key))
        check(num(node.getAttribute(key),key)===1,'XSD 含部分占位，请先有序化。');
      const el=element(node.getAttribute('Components'));
      const p=vector(node,'XYZ');
      return atom(el,crystal?cart(p,cell):p);
    });
    warnings.push('XSD 仅导入结构，约束和计算参数请重新设置。');
    return {atoms,cell,periodic:crystal?'XYZ':'NONE',format:'XSD'};
  }

  function factor(value, angle = false) {
    const key = value.replace(/^\[|\]$/g,'').toLowerCase();
    const f = angle ? {deg:1, rad:180/Math.PI}[key] :
      {angstrom:1, ang:1, bohr:0.529177210903, 'a.u.':0.529177210903, nm:10, pm:0.01}[key];
    check(Number.isFinite(f), '暂不支持 CP2K 单位「' + value + '」。');
    return f;
  }
  // A plain LIST of fully fixed atoms can safely round-trip through the UI.
  // Leave partial directions, named molecules, restraints, etc. to the user.
  function fixedAtoms(sections, n, warnings) {
    const fixed = new Set();
    let omitted = false;
    for (const section of sections) {
      if (section.unsupported || !section.ids?.length) {
        omitted = true;
        continue;
      }
      for (const id of section.ids) {
        const m = id.match(/^(\d+)(?:\.\.(\d+))?$/);
        const start = Number(m?.[1]), end = Number(m?.[2] ?? m?.[1]);
        check(start >= 1 && start <= end && end <= n, 'CP2K 固定原子编号无效或超出原子范围。');
        for (let i = start; i <= end; i++) fixed.add(i);
      }
    }
    if (omitted) warnings.push('存在未导入的约束。仅保留 FIXED_ATOMS 中按编号全固定的原子。');
    return [...fixed].sort((a,b) => a-b);
  }
  function parseCP2K(text, warnings) {
    const stack = [], kinds = new Map(), cellData = new Map(), coords = [], constraints = [];
    let nCoord = 0, nCell = 0, nSubsystem = 0, scaled = false, unit = 1, periodic;
    for (const raw of text.split('\n')) {
      const line = raw.replace(/[!#].*$/, '').trim();
      if (!line) continue;
      const parts = fields(line.replace(/["']/g,''));
      const key = parts[0].toUpperCase(), args = parts.slice(1);
      if (key === '&END') {
        const prev = stack.pop();
        check(prev && (!args.length || prev.name === args[0].toUpperCase()), 'CP2K 的 &END 与起始段落不匹配。');
        continue;
      }
      if (key.startsWith('&')) {
        const name = key.slice(1);
        if (name === 'SUBSYS') check(++nSubsystem === 1, '请每次仅导入一个 CP2K 子系统。');
        const parent = stack.at(-1)?.name;
        const structural = !parent || parent === 'SUBSYS';
        if (structural && name === 'COORD') check(++nCoord === 1, '暂不支持多个 &COORD。');
        if (structural && name === 'CELL') check(++nCell === 1, '暂不支持多个 &CELL。');
        const section = { name, structural, kind:args[0]?.toLowerCase() };
        if (parent === 'CONSTRAINT') {
          if (name === 'FIXED_ATOMS') section.ids = [];
          constraints.push(section);
        }
        if (parent === 'FIXED_ATOMS') stack.at(-1).unsupported = true;
        stack.push(section);
        continue;
      }
      check(!key.startsWith('@'), '无法直接解析 @INCLUDE 等 CP2K 预处理指令，请先展开外部文件或直接导入结构文件。');
      const current = stack.at(-1);
      if (current?.ids) {
        if (key === 'LIST') current.ids.push(...args);
        else if (key !== 'COMPONENTS_TO_FIX' || args[0]?.toUpperCase() !== 'XYZ') current.unsupported = true;
      }
      if (!current?.structural) continue;
      if (current.name === 'KIND') {
        if (key === 'ELEMENT') kinds.set(current.kind, element(args[0]));
        if (key === 'GHOST') check(!bool(args[0] ?? 'T'), '含 GHOST 虚原子，不能作为普通结构导入。');
      } else if (current.name === 'COORD') {
        if (key === 'SCALED') scaled = bool(args[0] ?? 'T');
        else if (key === 'UNIT') { check(args.length, 'CP2K 的 UNIT 缺少单位。'); unit = factor(args[0]); }
        else {
          count(coords.length + 1);
          coords.push([parts[0], triple(args, 'CP2K 原子坐标')]);
        }
      } else if (current.name === 'CELL' || current.name === 'TOPOLOGY') {
        check(!['CELL_FILE_NAME','COORD_FILE_NAME','COORD_FILE'].includes(key),
          '请先把外部晶胞和坐标写入 &CELL 与 &COORD，或直接导入结构文件。');
        if (key === 'MULTIPLE_UNIT_CELL') check(triple(args).every(v => v === 1), '请先将 CP2K 的 MULTIPLE_UNIT_CELL 展开为显式超胞。');
        if (current.name !== 'CELL') continue;
        if (key === 'PERIODIC') {
          periodic = args[0]?.toUpperCase();
          check(['XYZ','XY','XZ','YZ','X','Y','Z','NONE'].includes(periodic), 'CP2K 的 PERIODIC 设置无效。');
        }
        const angle = key === 'ALPHA_BETA_GAMMA' || key === 'ANGLES';
        if (angle || ['A','B','C','ABC'].includes(key)) {
          const f = args[0]?.startsWith('[') ? factor(args.shift(),angle) : 1;
          check(args.length === 3, 'CP2K 的 ' + key + ' 需要三个数。');
          cellData.set(angle ? 'ANGLES' : key, triple(args,'CP2K 晶胞').map(v => f*v));
        }
      }
    }
    check(!stack.length, 'CP2K 输入文件的段落未闭合，请检查 &END。');
    check(coords.length, 'CP2K 输入文件中未找到内联 &COORD 原子坐标。');
    let cell = null;
    if (cellData.has('ABC')) cell = abc(cellData.get('ABC'),cellData.get('ANGLES'));
    else if (nCell) {
      const vectors = ['A','B','C'].map(s => cellData.get(s));
      check(vectors.every(Boolean), 'CP2K 晶胞缺少 ABC 或 A、B、C 三个向量。');
      cell = validCell(vectors);
    }
    check(cell || !scaled, 'CP2K 的 SCALED 分数坐标需要完整晶胞。');
    const atoms = coords.map(([kind,p]) => atom(kinds.get(kind.toLowerCase()) ?? element(kind,true),
      scaled ? cart(p,cell) : p.map(v => v*unit)));
    warnings.push('仅提取 CP2K 结构，原有计算参数和 KIND 设置未保留。');
    const fixed = fixedAtoms(constraints, atoms.length, warnings);
    return {atoms, cell, periodic, fixed, format:'CP2K'};
  }

  function parse(text, filename = '') {
    check(typeof text === 'string' && text.trim(), '结构文件为空。');
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const file = String(filename).split(/[\\/]/).pop();
    const name = file.replace(/\.(cif|xyz|extxyz|inp|restart|poscar|contcar|vasp|car|xsd)$/i, '') || 'structure';
    let reader;
    if (/\.cif$/i.test(file)) reader = parseCIF;
    else if (/\.car$/i.test(file)||/^\s*!BIOSYM\s+archive/i.test(text)) reader=parseCAR;
    else if (/\.xsd$/i.test(file)) reader=parseXSD;
    else if (/\.(?:xyz|extxyz)$/i.test(file)) reader = parseXYZ;
    else if (/\.(?:inp|restart)$/i.test(file)) reader = parseCP2K;
    else if (/^(?:poscar|contcar)(?:$|[._-])|\.(?:vasp|poscar|contcar)$/i.test(file)) reader = parsePOSCAR;
    else if (/^\s*(?:data_|_atom_site[_.])/im.test(text)) reader = parseCIF;
    else if (/^\s*&(GLOBAL|FORCE_EVAL|SUBSYS|COORD|CELL)\b/im.test(text)) reader = parseCP2K;
    else if (/^\s*\d+[ \t]*\n/.test(text)) reader = parseXYZ;
    else if (/^\s*(?:Direct|Cartesian|Selective dynamics|[dck])\s*$/im.test(text)) reader = parsePOSCAR;
    else throw new Error('未识别结构格式，请导入 CIF、CAR、XSD、XYZ、POSCAR 或 CP2K 输入。');
    const warnings = [];
    const model = reader(text,warnings);
    count(model.atoms.length);
    check(model.atoms.every(({x,y,z}) => [x,y,z].every(Number.isFinite)), '原子坐标数值溢出，请检查单位。');
    if (model.cell && det(model.cell) < 0) warnings.push('晶胞为左手系，请确认晶格向量顺序。');
    if (model.periodic && !['XYZ','NONE'].includes(model.periodic))
      warnings.push('原文件为 ' + model.periodic + ' 周期，请确认导出文件中的边界条件。');
    return { name, warnings, fixed:[], ...model };
  }
  globalThis.Structures = Object.freeze({parse});
})();
