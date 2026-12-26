import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import ts from 'typescript';

// Each runtime can depend on itself and common. Include type-only imports and
// lazy entry points: neither shows up reliably in the bundled JavaScript.
for (const owner of ['bearing', 'roadmap', 'server', 'common']) {
  for (const entry of readdirSync(owner, { recursive: true })) {
    if (!/\.(?:ts|css)$/.test(entry)) continue;
    const file = join(owner, entry);
    const source = readFileSync(file, 'utf8');
    const imports = entry.endsWith('.ts')
      ? ts.preProcessFile(source, true, true).importedFiles.map(item => item.fileName)
      : [...source.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map(match => match[1]);
    for (const specifier of imports) {
      if (!specifier.startsWith('.')) continue;
      const [target] = join(dirname(file), specifier).split(sep);
      if (target !== owner && target !== 'common') {
        console.error(`${file}: cannot import ${specifier}; shared dependencies belong in common/`);
        process.exitCode = 1;
      }
    }
  }
}
