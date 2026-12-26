// Temporary QA lab: print the pictures of a folder as contact sheets into the log (the only way out of a runner for this session). Fake data only, never merged.
//   node shotlog.mjs <folder> · LAB_COLS pictures in a row · LAB_CELL width of one · LAB_PER pictures in a sheet
import fs from 'node:fs'; import path from 'node:path'; import { closeAll, sheet } from './kit.mjs';
const dir = process.argv[2]; const files = fs.readdirSync(dir).filter((f) => /\.(jpe?g|png)$/.test(f)).sort(); const per = Number(process.env.LAB_PER || 12);
const wide = files.length && fs.readFileSync(path.join(dir, files[0])).length > 0 && /pc-|land|atab/.test(files[0]); const cols = Number(process.env.LAB_COLS || (wide ? 3 : 6)), cell = Number(process.env.LAB_CELL || (wide ? 620 : 330));
for (let i = 0; i < files.length; i += per) { const part = files.slice(i, i + per); await sheet('sheet-' + String(i / per).padStart(2, '0') + '-' + part[0].replace(/\.\w+$/, ''), part.map((f) => [f.replace(/\.\w+$/, ''), fs.readFileSync(path.join(dir, f))]), cols, cell); }
console.log(files.length + ' pictures'); await closeAll(); process.exit(0);
