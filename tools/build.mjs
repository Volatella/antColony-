// Bundles the ES modules + CSS into one self-contained HTML file (dist/bulwark.html)
// that runs by double-clicking - no server needed. Usage: node tools/build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Concatenate an entry module and everything it imports, in dependency order, each wrapped
// in a function that returns its exports.
function bundle(entry) {
  const order = [], seen = new Set();
  const visit = file => {
    if (seen.has(file)) return; seen.add(file);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/^import\s+\{[^}]*\}\s+from\s+'([^']+)';/gm)) visit(resolve(dirname(file), m[1]));
    order.push(file);
  };
  visit(join(root, entry));
  let js = 'const __mods = {};\n';
  const done = new Set(); // Phase 135: modules already emitted, to catch an import cycle before it ships
  for (const file of order) {
    let src = readFileSync(file, 'utf8');
    const id = relative(root, file);
    const header = [];
    src = src.replace(/^import\s+\{([^}]*)\}\s+from\s+'([^']+)';\s*$/gm, (_, names, from) => {
      const dep = relative(root, resolve(dirname(file), from));
      // Phase 135: each module is run in bundle order, so an import of a module not yet run (an import cycle) would
      // throw at page load ("Cannot destructure property ... of __mods[...]") although node, which resolves cycles
      // lazily, runs fine. Fail the build instead of shipping a game that will not start.
      if (!done.has(dep)) throw new Error(`Import cycle: ${id} imports ${dep}, which is not loaded yet in the bundle (it imports ${id}, directly or through other modules). Break the cycle, e.g. by inlining what is needed.`);
      const parts = names.split(',').map(s => s.trim()).filter(Boolean).map(s => s.replace(/\s+as\s+/, ': '));
      header.push(`const { ${parts.join(', ')} } = __mods[${JSON.stringify(dep)}];`);
      return '';
    });
    const exports = [];
    src = src.replace(/^export\s+(async\s+function|function|class|const|let)\s+([A-Za-z_$][\w$]*)/gm, (_, kw, name) => { exports.push(name); return `${kw} ${name}`; });
    src = src.replace(/^export\s+\{([^}]*)\};?\s*$/gm, (_, names) => { exports.push(...names.split(',').map(s => s.trim()).filter(Boolean)); return ''; });
    if (/^\s*(import|export)\s/m.test(src)) throw new Error(`Unsupported import/export form in ${id}`);
    done.add(id);
    js += `\n// ---- ${id} ----\n__mods[${JSON.stringify(id)}] = (() => {\n${header.join('\n')}\n${src}\nreturn { ${exports.join(', ')} };\n})();\n`;
  }
  return { js, count: order.length };
}
const main = bundle('src/main.js');
// The fast-forward worker gets its own bundle, embedded as a string and started from a Blob
// URL, because a page opened from file:// may not load worker scripts from disk.
const worker = bundle('src/sim/worker.js');
const js = `window.__WORKER_SRC = ${JSON.stringify(worker.js)};\n` + main.js;

const css = readFileSync(join(root, 'style.css'), 'utf8');
let html = readFileSync(join(root, 'index.html'), 'utf8');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${css}</style>`);
html = html.replace('<script type="module" src="src/main.js"></script>', () => `<script>\n${js.replace(/<\/script>/g, '<\\/script>')}</script>`);
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/bulwark.html'), html);
console.log(`dist/bulwark.html written (${(html.length / 1024).toFixed(0)} KB, ${main.count} modules + ${worker.count}-module worker)`);
