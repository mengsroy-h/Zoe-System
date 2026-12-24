import re
p='../tools/audit-tools/zoew/tests/bell-over-window.test.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("""        scan(CODE);
        expect(h.signed).toEqual([]);""","""        scan(CODE);
        console.log('DBG', JSON.stringify([h.toasts, h.signed, open(), uiState.currentAppPage, document.activeElement?.id || document.activeElement?.tagName, document.querySelector('.toast-container')?.textContent]));
        expect(h.signed).toEqual([]);""",1)
open('../tools/audit-tools/zoew/tests/zz-dbg.test.tsx','w',encoding='utf-8').write(s)
