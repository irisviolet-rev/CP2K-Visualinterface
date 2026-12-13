// Bundle the application into one file that works via file:// with no server.
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname,'src',f), 'utf8');
const files = ['icons','basis','structures','cp2k','geometry','io','viewer','app'];
const js = files.map(f => read(f + '.js')).join('\n;\n');
if (/<\/script/i.test(js)) throw new Error('Unsafe inline closing tag');
const html = read('index.html').replace('/* STYLE */', () => read('style.css')).replace('/* APP */', () => js);
fs.writeFileSync(path.join(__dirname,'CP2K Studio.html'), html, 'utf8');
console.log('CP2K Studio.html', Buffer.byteLength(html), 'bytes');
