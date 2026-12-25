// prints the effective time limit of every slow test (used by limits.sh)
export default class { onTestCaseResult(t) { const d = t.diagnostic()?.duration ?? 0; const task = t.task || {}; console.log('LIMIT\t' + Math.round(d) + '\t' + (task.timeout ?? '?') + '\t' + t.module.moduleId.split('/tests/').pop() + '\t' + t.result().state + '\t' + t.name.slice(0, 80)); } }
