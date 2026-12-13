"""Validate generated examples against a local CP2K input reference.

Get https://manual.cp2k.org/cp2k-2023_2-branch/cp2k_input.xml and run
python tests/verify-xml.py /path/to/cp2k_input.xml
Needs Python 3.9+ and Node. No network calls. This is a check of the
generator's syntax subset, not a replacement for a CP2K calculation.
"""
import argparse
import json
import math
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree as ET


EXAMPLES = """
require('./src/basis.js');
require('./src/cp2k.js');
const cases = [];
const model = {
  atoms: ['Zr','Al','Al','O','O','O','O','O','O','O'].map((el,i) =>
    ({el,x:8 + (i%3)*2, y:8 + Math.floor(i/3)*2,z:10})),
  cell: [[24,0,0],[0,24,0],[0,0,24]]
};
for (const run of ['ENERGY','ENERGY_FORCE','CELL_OPT','GEO_OPT','MD']) {
  for (const periodic of ['XYZ','NONE']) {
    if (run === 'CELL_OPT' && periodic === 'NONE') continue;
    for (const scf of ['OT','DIAGONALIZATION']) {
      for (const extra of [false,true]) {
        const {text, errors} = CPInput.generate(model, {
          run, periodic, scf, project:'check_1', dataDir:extra ? '/usr/share/cp2k/' : '',
          kmesh:scf==='DIAGONALIZATION' && periodic==='XYZ' ? [2,2,2] : [1,1,1],
          optimizer:extra ? 'CG' : (periodic === 'NONE' ? 'LBFGS' : 'BFGS'),
          d3:extra, fixed:extra ? [1,2] : [], ensemble:extra ? 'NVT' : 'NVE',
          smear:extra && scf==='DIAGONALIZATION', multiplicity:extra ? 3 : 1,
          kinds:extra ? {Zr:CPData.elements.Zr[1], Al:CPData.elements.Al[1]} : {}
        });
        if (errors.length || !text) throw new Error(errors.join(' '));
        cases.push(text);
      }
    }
  }
}
process.stdout.write(JSON.stringify(cases));
"""


def check(condition, message):
    if not condition:
        raise ValueError(message)


def values(node, args):
    check(node is not None, 'Unexpected section parameters')
    data = node.find('DATA_TYPE')
    count = int(data.findtext('N_VAR'))
    check(count < 0 or count == len(args), f'Expected {count} arguments')
    choices = {item.text.upper() for item in data.findall('ENUMERATION/ITEM/NAME')}
    for arg in args:
        kind = data.get('kind')
        if kind == 'real':
            check(math.isfinite(float(arg)), 'Expected a finite real')
        elif kind == 'integer':
            int(arg)
        elif kind == 'logical':
            check(arg in ('T','F','TRUE','FALSE','ON','OFF'), 'Expected a logical')
        elif kind == 'keyword':
            check(arg.upper() in choices, f'{arg} outside enum {choices}')
        else:
            check(kind in ('word', 'string'), f'Unexpected type {kind}')


def validate(root, text):
    stack = [(root, set())]
    for number, line in enumerate(text.splitlines(), 1):
        if not line.strip():
            continue
        command, *args = line.split()
        scope, seen = stack[-1]
        try:
            if command == '&END':
                check(args == [scope.findtext('NAME')], 'Mismatched closing section')
                stack.pop()
                continue
            section = command.startswith('&')
            tag = 'SECTION' if section else 'KEYWORD'
            node = scope.find(f"{tag}[NAME='{command.lstrip('&')}']")
            if node is None and scope.findtext('NAME') == 'COORD':
                check(scope.find('DEFAULT_KEYWORD') is not None, 'No coordinate keyword')
                check(re.fullmatch('[A-Z][a-z]?', command) and len(args) == 3 and
                      all(math.isfinite(float(a)) for a in args), 'Invalid coordinates')
                continue
            check(node is not None and node.get('removed') != 'yes', f'Unknown {command}')
            check(node not in seen or node.get('repeats') == 'yes', 'Unexpected repetition')
            seen.add(node)
            if section:
                if args:
                    values(node.find('SECTION_PARAMETERS'), args)
                stack.append((node, set()))
            else:
                values(node, args)
        except ValueError as e:
            raise ValueError(f'Line {number} {line.strip()!r} -> {e}') from e
    check(len(stack) == 1, 'Missing closing section')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('xml', type=Path)
    args = parser.parse_args()
    root = ET.parse(args.xml).getroot()
    examples = json.loads(subprocess.check_output(
        ['node', '-e', EXAMPLES], cwd=Path(__file__).resolve().parents[1]))
    for text in examples:
        validate(root, text)
    print(f"{root.findtext('CP2K_VERSION')} XML syntax checks passed for {len(examples)} examples.")


if __name__ == '__main__':
    main()
