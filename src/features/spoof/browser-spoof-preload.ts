import { webFrame } from 'electron'

const chromeFullVersion =
  typeof process !== 'undefined' && process.versions && process.versions.chrome ? process.versions.chrome : ''

webFrame.executeJavaScript(`
(function() {
  // Twitch/Kasada (protected_login 5025) — Kasada detects fake globals as bot. Clean up like Min (no spoof).
  // Delete our Electron globals so Kasada's fingerprint doesn't see __mediaAPI etc.
  try {
    var h2 = location.hostname || '';
    if (/(^|\\.)twitch.tv$|ttvnw.net|twitchcdn.net|passport.twitch.tv|kasada|kpsdk|amazon-adsystem|k.twitch|s.amazon/i.test(h2)) {
      try { delete window.__mediaAPI; } catch(_) {}
      try { delete window.__notificationAPI; } catch(_) {}
      try { delete window.__userscript_bridge__; } catch(_) {}
      try { delete window.__vaultAPI; } catch(_) {}
      try { delete window.__adblockAPI; } catch(_) {}
      return;
    }
  } catch(_) {}
  // Skip all spoofing on Twitch/Kasada domains — let Kasada see clean Electron+UA (like Min does no spoof)
  // Kasada's kpsdk detects fake window.chrome / fake plugins / altered webdriver as bot
  try {
    var h = location.hostname || '';
    if (/(^|\\.)twitch.tv$|ttvnw.net|twitchcdn.net|passport.twitch.tv|kasada|kpsdk|amazon-adsystem|k\\.twitch|s\\.amazon|amazon-adsystem/i.test(h)) return;
  } catch(_) {}

  // Use false (real Chrome) not undefined — Kasada/Cloudflare check webdriver === false
  try {
    delete Navigator.prototype.webdriver;
    Object.defineProperty(Navigator.prototype, 'webdriver', {
      get: function() { return false; },
      configurable: true,
      enumerable: true,
    });
  } catch(_) {}

  var defineNavGetter = function(prop, getter) {
    try {
      var desc = Object.getOwnPropertyDescriptor(Navigator.prototype, prop);
      if (desc && desc.get) {
        Object.defineProperty(Navigator.prototype, prop, {
          get: getter,
          configurable: true,
          enumerable: desc.enumerable
        });
      } else {
        Object.defineProperty(navigator, prop, { get: getter, configurable: true });
      }
    } catch(_) {
      try { Object.defineProperty(navigator, prop, { get: getter, configurable: true }); } catch(_) {}
    }
  };

  // Spoof Client Hints: Twitch/Cloudflare read navigator.userAgentData.brands.
  // Electron's brands include "Electron" which triggers bot/unsupported browser checks.
  // Return a stock Google Chrome brand set consistent with the UA + request headers.
  try {
    var getMajor = function() {
      try {
        var m = navigator.userAgent.match(/Chrome[/]([0-9]+)/);
        return m ? parseInt(m[1], 10) : 150;
      } catch(_) { return 150; }
    };
    var CHROME_FULL_VERSION = ${JSON.stringify(chromeFullVersion)};
    var getFullVersion = function() {
      if (CHROME_FULL_VERSION) return CHROME_FULL_VERSION;
      try {
        var m = navigator.userAgent.match(/Chrome[/]([0-9.]+)/);
        if (m && m[1]) return m[1];
      } catch(_) {}
      return String(getMajor()) + '.0.0.0';
    };
    var cachedBrands = null;
    var getBrands = function() {
      if (!cachedBrands) {
        var major = String(getMajor());
        cachedBrands = [
          { brand: 'Chromium', version: major },
          { brand: 'Google Chrome', version: major },
          { brand: 'Not_A Brand', version: '24' }
        ];
      }
      return cachedBrands;
    };
    var makeFullVersionList = function() {
      var full = getFullVersion();
      return [
        { brand: 'Chromium', version: full },
        { brand: 'Google Chrome', version: full },
        { brand: 'Not_A Brand', version: '24.0.0.0' }
      ];
    };
    var patchHighEntropy = function(origGet, origPlatform) {
      return function(hints) {
        var wanted = Array.isArray(hints) ? hints : [];
        if (!origGet) {
          return Promise.resolve({
            brands: getBrands(),
            fullVersionList: makeFullVersionList(),
            mobile: false,
            platform: origPlatform,
            uaFullVersion: getFullVersion()
          });
        }
        return origGet(wanted).then(function(data) {
          data = data || {};
          data.brands = getBrands();
          if (wanted.indexOf('fullVersionList') !== -1 || data.fullVersionList) {
            data.fullVersionList = makeFullVersionList();
          }
          if (wanted.indexOf('uaFullVersion') !== -1 || Object.prototype.hasOwnProperty.call(data, 'uaFullVersion')) {
            data.uaFullVersion = getFullVersion();
          }
          if (wanted.indexOf('mobile') !== -1 || Object.prototype.hasOwnProperty.call(data, 'mobile')) {
            data.mobile = false;
          }
          if ((wanted.indexOf('platform') !== -1 || Object.prototype.hasOwnProperty.call(data, 'platform')) && !data.platform) {
            data.platform = origPlatform;
          }
          return data;
        });
      };
    };
    var origUAD = (typeof navigator !== 'undefined' && navigator.userAgentData) ? navigator.userAgentData : null;
    if (origUAD) {
      var origProto = Object.getPrototypeOf(origUAD);
      var origGetHighEntropyValues = origUAD.getHighEntropyValues ? origUAD.getHighEntropyValues.bind(origUAD) : null;
      var origPlatform = origUAD.platform || '';
      var origMobile = origUAD.mobile;
      var patchedProto = false;
      try {
        if (origProto) {
          Object.defineProperty(origProto, 'brands', {
            get: function() { return getBrands(); },
            configurable: true,
            enumerable: true
          });
          Object.defineProperty(origProto, 'mobile', {
            get: function() { return typeof origMobile === 'boolean' ? origMobile : false; },
            configurable: true,
            enumerable: true
          });
          Object.defineProperty(origProto, 'platform', {
            get: function() { return origPlatform; },
            configurable: true,
            enumerable: true
          });
          Object.defineProperty(origProto, 'getHighEntropyValues', {
            value: patchHighEntropy(origGetHighEntropyValues, origPlatform),
            configurable: true,
            writable: true
          });
          Object.defineProperty(origProto, 'toJSON', {
            value: function() {
              return { brands: getBrands(), mobile: false, platform: origPlatform };
            },
            configurable: true,
            writable: true
          });
          patchedProto = true;
        }
      } catch(_) {}
      if (!patchedProto) {
        var spoofedUAD = Object.create(origProto || Object.prototype);
        Object.defineProperty(spoofedUAD, 'brands', {
          get: function() { return getBrands(); },
          configurable: true
        });
        Object.defineProperty(spoofedUAD, 'mobile', {
          get: function() { return typeof origMobile === 'boolean' ? origMobile : false; },
          configurable: true
        });
        Object.defineProperty(spoofedUAD, 'platform', {
          get: function() { return origPlatform; },
          configurable: true
        });
        Object.defineProperty(spoofedUAD, 'getHighEntropyValues', {
          value: patchHighEntropy(origGetHighEntropyValues, origPlatform),
          configurable: true,
          writable: true
        });
        Object.defineProperty(spoofedUAD, 'toJSON', {
          value: function() {
            return { brands: getBrands(), mobile: false, platform: origPlatform };
          },
          configurable: true,
          writable: true
        });
        defineNavGetter('userAgentData', function() { return spoofedUAD; });
      }
    }
  } catch(_) {}

  // Only fake plugins/mimeTypes if truly empty and not on Twitch (Kasada validates these)
  try {
    if (navigator.plugins && navigator.plugins.length === 0) {
      var pluginNames = ['PDF Viewer', 'Chrome PDF Viewer', 'Chromium PDF Viewer', 'Microsoft Edge PDF Viewer', 'WebKit built-in PDF'];
      var plugins = typeof PluginArray !== 'undefined' ? Object.create(PluginArray.prototype) : [];
      for (var pi = 0; pi < pluginNames.length; pi++) {
        var pluginObj = {
          name: pluginNames[pi],
          filename: 'internal-pdf-viewer',
          description: 'Portable Document Format',
          length: 1
        };
        pluginObj[0] = {
          type: 'application/pdf',
          suffixes: 'pdf',
          description: 'Portable Document Format',
          enabledPlugin: pluginObj
        };
        try { Object.defineProperty(plugins, pi, { value: pluginObj, enumerable: true, configurable: true }); } catch(_) {}
      }
      try { Object.defineProperty(plugins, 'length', { value: pluginNames.length, configurable: true }); } catch(_) {}
      plugins.item = function(i) { return this[i] || null; };
      plugins.namedItem = function(n) {
        for (var i = 0; i < this.length; i++) {
          if (this[i] && this[i].name === n) return this[i];
        }
        return null;
      };
      plugins.refresh = function() {};
      defineNavGetter('plugins', function() { return plugins; });
    }
  } catch(_) {}
  try {
    if (navigator.mimeTypes && navigator.mimeTypes.length === 0) {
      var mimeTypes = typeof MimeTypeArray !== 'undefined' ? Object.create(MimeTypeArray.prototype) : [];
      try { Object.defineProperty(mimeTypes, 0, { value: { type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, enumerable: true, configurable: true }); } catch(_) {}
      try { Object.defineProperty(mimeTypes, 1, { value: { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, enumerable: true, configurable: true }); } catch(_) {}
      try { Object.defineProperty(mimeTypes, 'length', { value: 2, configurable: true }); } catch(_) {}
      mimeTypes.item = function(i) { return this[i] || null; };
      mimeTypes.namedItem = function(n) {
        for (var i = 0; i < this.length; i++) {
          if (this[i] && this[i].type === n) return this[i];
        }
        return null;
      };
      defineNavGetter('mimeTypes', function() { return mimeTypes; });
    }
  } catch(_) {}
  try {
    if (!navigator.languages || navigator.languages.length === 0) {
      defineNavGetter('languages', function() { return ['en-US', 'en']; });
    }
  } catch(_) {}

  // window.chrome shim — needed by Twitch/Cloudflare checks (already skipped on Kasada)
  var makeEvent = function() {
    var obj = { addListener: function() {}, removeListener: function() {}, hasListener: function() {} };
    return obj;
  };
  var makePort = function() {
    return {
      name: '',
      disconnect: function() {},
      postMessage: function() {},
      onMessage: { addListener: function() {}, removeListener: function() {}, hasListener: function() {} },
      onDisconnect: { addListener: function() {}, removeListener: function() {}, hasListener: function() {} },
    };
  };
  try {
    var chromeObj = window.chrome || {};
    var perf = (typeof performance !== 'undefined') ? performance : null;
    var timeOriginSec = (perf && perf.timeOrigin) ? (perf.timeOrigin / 1000) : (Date.now() / 1000);
    var nowMs = (perf && perf.now) ? perf.now() : 0;
    var chromeShim = {
      runtime: {
        id: undefined,
        connect: function() { return makePort(); },
        sendMessage: function() {},
        getManifest: function() { return { name: '', version: '', manifest_version: 2 }; },
        getURL: function(p) { return p; },
        reload: function() {},
        restart: function() {},
        onConnect: makeEvent(),
        onMessage: makeEvent(),
        onInstalled: makeEvent(),
        onStartup: makeEvent(),
        onSuspend: makeEvent(),
        onSuspendCanceled: makeEvent(),
        onUpdateAvailable: makeEvent(),
        onBrowserUpdateAvailable: makeEvent(),
      },
      app: {
        isInstalled: false,
        InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
        RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
        getDetails: function() { return null; },
        getIsInstalled: function() {},
        installState: function(cb) { if (cb) cb('not_installed'); },
        runningState: function(cb) { if (cb) cb('cannot_run'); },
      },
      csi: function() {
        return {
          onloadT: nowMs,
          pageT: nowMs,
          startE: timeOriginSec,
          tran: 15,
        };
      },
      loadTimes: function() {
        var t = timeOriginSec;
        return {
          requestTime: t,
          startLoadTime: t + 0.001,
          commitLoadTime: t + 0.01,
          finishDocumentLoadTime: t + 0.04,
          finishLoadTime: t + 0.05,
          firstPaintTime: t + 0.03,
          firstPaintAfterLoadTime: 0,
          navigationType: 'Other',
          wasFetchedViaSpdy: true,
          wasNpnNegotiated: true,
          npnNegotiatedProtocol: 'h2',
          wasAlternateProtocolAvailable: false,
          connectionInfo: 'h2',
        };
      },
      webstore: {
        onInstallStageChanged: makeEvent(),
        onDownloadProgress: makeEvent(),
      },
    };
    if (!chromeObj.runtime) chromeObj.runtime = chromeShim.runtime;
    if (!chromeObj.app) chromeObj.app = chromeShim.app;
    if (!chromeObj.csi) chromeObj.csi = chromeShim.csi;
    if (!chromeObj.loadTimes) chromeObj.loadTimes = chromeShim.loadTimes;
    if (!chromeObj.webstore) chromeObj.webstore = chromeShim.webstore;
    window.chrome = chromeObj;
    try {
      Object.defineProperty(window, 'chrome', {
        value: chromeObj,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    } catch(_) {}
  } catch(_) {}
})();
`)
