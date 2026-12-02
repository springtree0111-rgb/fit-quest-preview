import { readFile } from 'node:fs/promises';
import { emptyLibrary, parsePackage, planImport } from '../js/content-schema.mjs';
import { validateAuthorPackage } from '../js/author-validation.mjs';

const [candidate, ...dependencies] = process.argv.slice(2);
if (!candidate) {
  console.error('使用方法: node scripts/validate-package.mjs <パッケージ.json> [依存パッケージ.json ...]');
  process.exitCode = 2;
} else {
  try {
    let library = emptyLibrary();
    for (const file of dependencies) library = planImport(library, parsePackage(await readFile(file, 'utf8'))).next;
    const { errors, warnings, information } = validateAuthorPackage(await readFile(candidate, 'utf8'), library);
    for (const [severity, messages] of [['エラー', errors], ['警告', warnings], ['情報', information]]) {
      for (const message of messages) console.log(severity + ' ' + message);
    }
    if (errors.length) process.exitCode = 1;
  } catch {
    console.error('エラー ファイルまたは依存パッケージを読み込めません。');
    process.exitCode = 1;
  }
}
