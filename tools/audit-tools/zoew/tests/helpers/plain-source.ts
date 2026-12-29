/**
 * អត្ថបទកូដក្រោយលុប type ៖ `(firebaseState.fb as BackendSdk).update(` ➜ `firebaseState.fb.update(`។
 * ⛔ អ្នកយាមដែលស្វែងរកការហៅតាមអក្សរ ត្រូវអានតាមនេះ បើមិនដូច្នោះ `as` ដែលប្តូរតែ type លាក់ការសរសេរទិន្នន័យពីវា។
 */
import ts from 'typescript';

export function plainSource(text: string, fileName: string) {
    return ts.transpileModule(text, { fileName, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, verbatimModuleSyntax: true } }).outputText;
}
