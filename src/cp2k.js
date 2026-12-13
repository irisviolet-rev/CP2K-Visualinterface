/* Pure input builder for the CP2K 2023.2 Quickstep/GPW subset.
 * Atoms and lattice vectors are Cartesian angstroms. Array positions are
 * zero-based in JS, but fixed atom IDs are one-based throughout this API.
 * https://manual.cp2k.org/cp2k-2023_2-branch/CP2K_INPUT.html
 */
(() => {
  'use strict';

  const defaults = {
    project: 'quartz', run: 'GEO_OPT', periodic: 'XYZ',
    charge: 0, multiplicity: 1, uks: false, d3: false,
    cutoff: 600, relCutoff: 60, eps: 1e-6, maxScf: 80, scf: 'OT',
    kmesh: [1, 1, 1], smear: false, optimizer: 'BFGS', maxIter: 200, pressure: 0,
    ensemble: 'NVT', temperature: 300, steps: 1000, timestep: 0.5,
    dataDir: '', fixed: [], kinds: {}
  };

  const integer = n => Number.isInteger(n) && Math.abs(n) <= 2147483647;
  const positiveInt = n => integer(n) && n > 0;
  const positive = n => Number.isFinite(n) && n > 0;
  const number = x => typeof x === 'number' ? x :
    typeof x === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(x.trim()) ? Number(x) : NaN;
  const triple = (a, test) => Array.isArray(a) && a.length === 3 && test(a[0]) && test(a[1]) && test(a[2]);
  const dot = (v, w) => v[0]*w[0] + v[1]*w[1] + v[2]*w[2];
  const cross = ([x, y, z], [a, b, c]) => [y*c-z*b, z*a-x*c, x*b-y*a];
  const opt = run => run === 'GEO_OPT' || run === 'CELL_OPT';
  const cartesian = a => [a.x, a.y, a.z];

  function checkGeometry({atoms, cell}, isolated, errors, warnings) {
    if (!triple(cell, row => triple(row, Number.isFinite))) {
      errors.push('请提供以 Å 为单位的三个完整晶格矢量。');
      return;
    }
    const [a, b, c] = cell;
    const reciprocal = [cross(b, c), cross(c, a), cross(a, b)];
    const volume = dot(a, reciprocal[0]);
    if (!Number.isFinite(volume) || volume <= 1e-9) {
      errors.push('晶胞体积须为正，请检查晶格矢量的长度、夹角和右手顺序。');
      return;
    }
    if (isolated && cell.some((v, i) => v[i] <= 0 || v.some((x, j) => j !== i && Math.abs(x) > 1e-9))) {
      errors.push('孤立体系请使用沿坐标轴放置的正交计算盒。');
      return;
    }
    let margin = Infinity;
    const seen = new Map();
    for (const [i, atom] of atoms.entries()) {
      const xyz = cartesian(atom);
      if (!xyz.every(Number.isFinite)) {
        errors.push(`第 ${i+1} 个原子的坐标无效，请检查 x、y、z。`);
        return;
      }
      // Identify coincident sites, including translations across periodic faces.
      let key;
      if (isolated) {
        for (let d = 0; d < 3; d++) margin = Math.min(margin, xyz[d], cell[d][d] - xyz[d]);
        key = xyz.map(x => Math.round(x*1e7)).join(',');
      } else {
        key = reciprocal.map(v => {
          const f = dot(xyz, v) / volume;
          return Math.round((f - Math.floor(f))*1e8) % 1e8;
        }).join(',');
      }
      if (seen.has(key)) {
        errors.push(`第 ${seen.get(key)} 和 ${i+1} 个原子的位置重合，请检查坐标和周期边界。`);
        return;
      }
      seen.set(key, i+1);
    }
    if (margin <= 0) errors.push('存在位于计算盒边界或盒外的原子，请增大盒子并居中分子。');
    else if (margin < 5) warnings.push('原子离盒面不足 5 Å，请检查真空层是否足以使边界电子密度趋近于零。');
  }

  function resolveKinds(atoms, s, errors) {
    const counts = new Map();
    for (const {el} of atoms) counts.set(el, (counts.get(el) || 0) + 1);
    const kinds = new Map();
    let electrons = -s.charge;
    for (const [el, n] of counts) {
      const choices = globalThis.CPData?.elements?.[el];
      if (!Array.isArray(choices) || !choices.length) {
        errors.push(`暂无 ${el} 的配套基组和 GTH-PBE 赝势，无法自动生成该元素的 KIND。`);
        continue;
      }
      const selected = s.kinds?.[el] ?? choices[0];
      // Copy values only from the bundled catalogue, never from arbitrary project text.
      const kind = choices.find(k => k.basis === selected.basis &&
        k.potential === selected.potential && k.file === selected.file);
      const q = /^GTH-PBE-q(\d+)$/.exec(kind?.potential);
      if (!kind || !q) {
        errors.push(`请重新选择 ${el} 的基组和配套赝势。`);
        continue;
      }
      electrons += Number(q[1]) * n;
      kinds.set(el, kind);
    }
    if (kinds.size === counts.size && integer(s.charge) && positiveInt(s.multiplicity)) {
      if (electrons < 1) errors.push('扣除总电荷后没有可用的价电子，请检查电荷。');
      else if (s.multiplicity > electrons + 1) errors.push(`体系有 ${electrons} 个价电子，自旋多重度不能超过 ${electrons + 1}。`);
      else if ((electrons - s.multiplicity + 1) % 2 !== 0) {
        errors.push(`体系有 ${electrons} 个价电子，请核对总电荷或选用${electrons % 2 ? '偶' : '奇'}数多重度。`);
      }
    }
    return kinds;
  }

  function generate(model, settings) {
    const errors = [], warnings = [];
    const result = {text: '', errors, warnings, files: []};
    const s = {...defaults, ...settings};
    const atoms = model?.atoms;
    if (!Array.isArray(atoms) || !atoms.length) {
      errors.push('请先导入至少含一个原子的结构。');
      return result;
    }
    if (Array.from(atoms).some(a => typeof a?.el !== 'string' || !/^[A-Z][a-z]?$/.test(a.el))) {
      errors.push('存在无效元素符号，请检查结构中的原子标签。');
      return result;
    }

    const isolated = s.periodic === 'NONE';
    const optimization = opt(s.run);
    const motion = optimization || s.run === 'MD';
    const numeric = (k, test, msg) => {
      s[k] = number(s[k]);
      if (!test(s[k])) errors.push(msg);
    };
    if (typeof s.project !== 'string' || !/^[a-zA-Z0-9_][a-zA-Z0-9_.+-]{0,119}$/.test(s.project)) {
      errors.push('项目名须以英文字母、数字或下划线开头，可含 . + -，最长 120 个字符。');
    }
    if (typeof s.dataDir !== 'string' || !/^(?:[A-Za-z]:\/)?[A-Za-z0-9_+.\/-]*$/.test(s.dataDir)) {
      errors.push('数据目录请用英文路径和正斜杠 /，避免空格、变量或特殊字符。');
    }
    if (!['XYZ','NONE'].includes(s.periodic)) errors.push('周期边界请选择 XYZ 或 NONE。');
    if (!motion && !['ENERGY','ENERGY_FORCE'].includes(s.run)) errors.push('请选择支持的计算任务。');
    if (!['OT','DIAGONALIZATION'].includes(s.scf)) errors.push('SCF 算法请选择 OT 或对角化。');
    if (['smear','d3','uks'].some(k => typeof s[k] !== 'boolean')) errors.push('请检查电子展宽、色散校正和自旋极化的开关。');
    if (s.smear && s.scf === 'OT') errors.push('开启电子展宽时请切换到对角化算法。');
    if (isolated && s.run === 'CELL_OPT') errors.push('晶胞优化需要 XYZ 周期边界。孤立分子请使用几何优化。');
    numeric('charge', integer, '总电荷必须是整数。');
    numeric('multiplicity', positiveInt, '自旋多重度必须是正整数。');
    numeric('cutoff', positive, 'CUTOFF 必须大于零。');
    numeric('relCutoff', positive, 'REL_CUTOFF 必须大于零。');
    numeric('eps', n => positive(n) && n < 1, 'EPS_SCF 必须大于 0 且小于 1。');
    numeric('maxScf', positiveInt, 'SCF 最大迭代次数必须是正整数。');
    if (s.relCutoff > s.cutoff) warnings.push('REL_CUTOFF 大于 CUTOFF，请核对两者的值。');
    if (s.charge && !isolated) warnings.push('周期体系带电，请评估周期镜像及电荷补偿对结果的影响。');
    if (s.smear) warnings.push('展宽采用 300 K 电子温度和全部可用轨道，大体系请留意内存占用。');

    if (Array.isArray(s.kmesh)) s.kmesh = s.kmesh.map(number);
    if (!triple(s.kmesh, positiveInt) || !positiveInt(s.kmesh[0]*s.kmesh[1]*s.kmesh[2])) {
      errors.push('k 点网格需填写三个正整数，网格总数不得超出整数范围。');
    } else if (s.kmesh.some(n => n > 1)) {
      if (isolated) errors.push('孤立体系请使用 Γ 点，即 1 × 1 × 1 网格。');
      else if (s.scf === 'OT') errors.push('此版本的 OT 模板仅用于 Γ 点，多 k 点请切换到对角化算法。');
    }
    if (optimization) {
      if (!['BFGS','LBFGS','CG'].includes(s.optimizer)) errors.push('请选择 BFGS、LBFGS 或 CG 优化器。');
      numeric('maxIter', positiveInt, '最大优化步数必须是正整数。');
      if (s.run === 'CELL_OPT') numeric('pressure', Number.isFinite, '外压必须是有限数值，单位为 bar。');
    }
    if (s.run === 'MD') {
      if (!['NVE','NVT'].includes(s.ensemble)) errors.push('分子动力学系综请选择 NVE 或 NVT。');
      numeric('temperature', positive, '温度须大于 0 K。');
      numeric('steps', positiveInt, '分子动力学步数必须是正整数。');
      numeric('timestep', positive, '分子动力学时间步长须大于零。');
    }
    if (!Array.isArray(s.fixed) || Array.from(s.fixed).some(i => !positiveInt(i) || i > atoms.length)) {
      errors.push(`固定原子编号须为 1 至 ${atoms.length} 的整数。`);
    } else {
      s.fixed = [...new Set(s.fixed)].sort((a,b) => a-b);
      if (s.fixed.length) {
        if (!motion) warnings.push('单点计算不进行结构更新，已略过固定原子约束。');
        else if (s.run === 'CELL_OPT') warnings.push('晶胞优化固定的是分数坐标，原子会随晶格形变移动。');
        else if (s.fixed.length === atoms.length) errors.push('全部原子都已固定，请至少释放一个原子。');
      }
    }
    checkGeometry(model, isolated, errors, warnings);
    const kinds = resolveKinds(atoms, s, errors);
    if (errors.length) return result;

    const basisFiles = [...new Set([...kinds.values()].map(k => k.file))].sort();
    result.files = [...basisFiles, 'GTH_POTENTIALS'];
    if (s.d3) result.files.push('dftd3.dat');
    result.text = render(model, s, kinds, basisFiles);
    return result;
  }

  function render(model, s, kinds, basisFiles) {
    const lines = [];
    let depth = 0;
    const write = line => lines.push('  '.repeat(depth) + line);
    const section = (name, content) => {
      write('&' + name);
      depth++;
      content?.();
      depth--;
      write('&END ' + name.split(' ')[0]);
    };
    const prefix = s.dataDir ? s.dataDir.replace(/\/+$/, '') + '/' : '';
    const coords = v => v.map(n => (Math.abs(n) < 5e-11 ? 0 : n).toFixed(10)).join('  ');
    const isolated = s.periodic === 'NONE';
    const mesh = s.kmesh.some(x => x !== 1);
    const spin = s.uks || s.multiplicity > 1;

    section('GLOBAL', () => {
      write('PROJECT ' + s.project);
      write('RUN_TYPE ' + s.run);
      write('PRINT_LEVEL MEDIUM');
      if (isolated) write('PREFERRED_FFT_LIBRARY FFTSG');
    });
    lines.push('');
    section('FORCE_EVAL', () => {
      write('METHOD QUICKSTEP');
      if (s.run === 'CELL_OPT') write('STRESS_TENSOR ANALYTICAL');
      section('DFT', () => {
        for (const file of basisFiles) write('BASIS_SET_FILE_NAME ' + prefix + file);
        write('POTENTIAL_FILE_NAME ' + prefix + 'GTH_POTENTIALS');
        write('CHARGE ' + s.charge);
        write('MULTIPLICITY ' + s.multiplicity);
        write('UKS ' + (spin ? 'TRUE' : 'FALSE'));
        section('QS', () => {
          write('METHOD GPW');
          if (mesh) write('EXTRAPOLATION USE_PREV_P');
        });
        section('MGRID', () => {
          write('CUTOFF ' + s.cutoff);
          write('REL_CUTOFF ' + s.relCutoff);
        });
        section('POISSON', () => {
          write('PERIODIC ' + s.periodic);
          write('POISSON_SOLVER ' + (isolated ? 'WAVELET' : 'PERIODIC'));
        });
        if (mesh) section('KPOINTS', () => write('SCHEME MONKHORST-PACK ' + s.kmesh.join(' ')));
        section('SCF', () => {
          write('SCF_GUESS ATOMIC');
          write('EPS_SCF ' + s.eps.toExponential().toUpperCase());
          write('MAX_SCF ' + s.maxScf);
          if (s.scf === 'OT') {
            section('OT', () => {
              write('MINIMIZER CG');
              write('PRECONDITIONER FULL_ALL');
              write('ENERGY_GAP 0.001');
            });
          } else {
            section('DIAGONALIZATION ON', () => write('ALGORITHM STANDARD'));
            section('MIXING', () => {
              write('METHOD BROYDEN_MIXING');
              write('ALPHA 0.2');
            });
            if (s.smear) {
              write('ADDED_MOS -1');
              section('SMEAR ON', () => {
                write('METHOD FERMI_DIRAC');
                write('ELECTRONIC_TEMPERATURE 300');
                if (spin) write('FIXED_MAGNETIC_MOMENT ' + (s.multiplicity-1));
              });
            }
          }
        });
        section('XC', () => {
          section('XC_FUNCTIONAL PBE');
          if (s.d3) section('VDW_POTENTIAL', () => {
            write('POTENTIAL_TYPE PAIR_POTENTIAL');
            section('PAIR_POTENTIAL', () => {
              write('TYPE DFTD3(BJ)');
              write('PARAMETER_FILE_NAME ' + prefix + 'dftd3.dat');
              write('REFERENCE_FUNCTIONAL PBE');
            });
          });
        });
      });
      section('SUBSYS', () => {
        section('CELL', () => {
          model.cell.forEach((v, i) => write('ABC'[i] + '  ' + coords(v)));
          write('PERIODIC ' + s.periodic);
        });
        section('COORD', () => {
          write('UNIT ANGSTROM');
          for (const a of model.atoms) write(a.el.padEnd(2) + '  ' + coords(cartesian(a)));
        });
        for (const [el, k] of kinds) section('KIND ' + el, () => {
          write('ELEMENT ' + el);
          write('BASIS_SET ' + k.basis);
          write('POTENTIAL ' + k.potential);
        });
      });
      if (s.run === 'ENERGY_FORCE') section('PRINT', () => section('FORCES ON'));
    });

    if (opt(s.run) || s.run === 'MD') {
      lines.push('');
      section('MOTION', () => {
        if (opt(s.run)) section(s.run, () => {
          write('OPTIMIZER ' + s.optimizer);
          write('MAX_ITER ' + s.maxIter);
          if (s.run === 'CELL_OPT') write('EXTERNAL_PRESSURE ' + s.pressure);
        });
        if (s.run === 'MD') section('MD', () => {
          write('ENSEMBLE ' + s.ensemble);
          write('STEPS ' + s.steps);
          write('TIMESTEP ' + s.timestep);
          write('TEMPERATURE ' + s.temperature);
          if (s.ensemble === 'NVT') section('THERMOSTAT', () => {
            write('TYPE CSVR');
            section('CSVR', () => write('TIMECON 100'));
          });
        });
        if (s.fixed.length) section('CONSTRAINT', () => section('FIXED_ATOMS', () => {
          write('COMPONENTS_TO_FIX XYZ');
          for (let i = 0; i < s.fixed.length; i += 12) write('LIST ' + s.fixed.slice(i, i+12).join(' '));
        }));
      });
    }
    return lines.join('\n') + '\n';
  }

  globalThis.CPInput = {defaults, generate};
})();
