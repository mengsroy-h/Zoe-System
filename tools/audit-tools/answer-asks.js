/**
 * ផ្ទាំងសួររបស់ App (`askModal` ៖ A814) ជំនួស `confirm()` របស់ browser សម្រាប់ បិទ · លុប · បោះបង់កញ្ចប់ ➜ `page.on('dialog')` លែងឃើញវា។
 * `acceptAsks(page)` ចុចប៊ូតុងធ្វើពិត (`#askYesBtn`) ដូចមនុស្ស រាល់ពេលផ្ទាំងបើក (ហៅមុន `page.goto()` · ទទួល page ឬ context)។
 * ⛔ សម្រាប់តែ checker ដែលវាស់លំហូរក្រោយការបញ្ជាក់ ៖ ការវាស់ផ្ទាំងសួរខ្លួនឯងនៅ `zoew/tests/ask-dialog-scanner.test.tsx`។
 */
function acceptAsks(page) {
    return page.addInitScript(() => {
        new MutationObserver((changes) => {
            for (const change of changes) {
                const modal = change.target;
                if (modal.id !== 'askModal' || modal.style.display !== 'flex') continue;
                window.__asksAccepted = (window.__asksAccepted || 0) + 1;
                document.getElementById('askYesBtn').click();
                return;
            }
        }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
    });
}
module.exports = { acceptAsks };
