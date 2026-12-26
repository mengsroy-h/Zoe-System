(function () {
    var BASE = 'https://www.gstatic.com/firebasejs/13.5.1/';
    var started = false;
    function loadFirebaseSDK() {
        if (started || window.firebaseSDK) return;
        started = true;
        Promise.all([
            import(BASE + 'firebase-app.js'),
            import(BASE + 'firebase-auth.js'),
            import(BASE + 'firebase-database.js')
        ]).then(function (mods) {
            var appMod = mods[0];
            var authMod = mods[1];
            var dbMod = mods[2];
            if (typeof dbMod.forceWebSockets === 'function') dbMod.forceWebSockets();

            window.firebaseSDK = {
                initializeApp: appMod.initializeApp,
                getApps: appMod.getApps,
                deleteApp: appMod.deleteApp,

                getAuth: authMod.getAuth,
                onAuthStateChanged: authMod.onAuthStateChanged,
                beforeAuthStateChanged: authMod.beforeAuthStateChanged,
                signInWithEmailAndPassword: authMod.signInWithEmailAndPassword,
                signOut: authMod.signOut,
                setPersistence: authMod.setPersistence,
                browserLocalPersistence: authMod.browserLocalPersistence,
                browserSessionPersistence: authMod.browserSessionPersistence,
                indexedDBLocalPersistence: authMod.indexedDBLocalPersistence,
                getIdTokenResult: authMod.getIdTokenResult,

                getDatabase: dbMod.getDatabase,
                ref: dbMod.ref,
                onValue: dbMod.onValue,
                off: dbMod.off,
                query: dbMod.query,
                orderByKey: dbMod.orderByKey,
                startAt: dbMod.startAt,
                endBefore: dbMod.endBefore,
                get: dbMod.get,
                set: dbMod.set,
                update: dbMod.update,
                goOnline: dbMod.goOnline,
                goOffline: dbMod.goOffline,
                runTransaction: dbMod.runTransaction,
                increment: dbMod.increment
            };
            window.dispatchEvent(new Event('firebasesdkready'));
        }).catch(function () {
            window.firebaseSDKFailed = true;
            window.dispatchEvent(new Event('firebasesdkfailed'));
        });
    }
    function configUsesSupabase() {
        try {
            var cfg = JSON.parse(window.localStorage.getItem('zoew_firebase_config') || 'null');
            return !!cfg && typeof cfg === 'object' && typeof cfg.supabaseUrl === 'string' && cfg.supabaseUrl.length > 0;
        } catch (e) {
            return false;
        }
    }
    window.loadFirebaseSDK = loadFirebaseSDK;
    if (!configUsesSupabase()) loadFirebaseSDK();
})();
