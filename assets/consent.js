/* Visit counting with Google Analytics 4 under Google consent mode v2, and Google's own cookie consent message.
   Visitors in the EEA, the UK and Switzerland start with analytics and ad storage denied. Google's consent message
   (set up in AdSense > Privacy & messaging) asks them once and remembers the answer, which updates these defaults.
   Elsewhere counting starts right away. Loaded in <head>, before any other Google tag.
   GA_ID is the site's GA4 measurement ID ("G-" and ten characters). While it is empty, Analytics is not loaded. */
(function () {
  var GA_ID = 'G-8F9F0L67HN';
  var PUB_ID = 'pub-6268520629380408'; // the AdSense publisher ID in ads.txt
  var CONSENT_REGIONS = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV',
    'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH'];

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    analytics_storage: 'denied', region: CONSENT_REGIONS, wait_for_update: 500 });
  gtag('consent', 'default', { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted',
    analytics_storage: 'granted' });
  gtag('set', 'ads_data_redaction', true);

  function load(src) {
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  }

  /* Google's consent message, on every page, also those without ads. It shows only where the law asks for it. */
  load('https://fundingchoicesmessages.google.com/i/' + PUB_ID + '?ers=1');
  (function signalGooglefcPresent() {
    if (window.frames.googlefcPresent) return;
    if (!document.body) { setTimeout(signalGooglefcPresent, 0); return; }
    var f = document.createElement('iframe');
    f.style.cssText = 'width:0;height:0;border:none;z-index:-1000;left:-1000px;top:-1000px;display:none';
    f.name = 'googlefcPresent';
    document.body.appendChild(f);
  })();

  /* A link with data-cookie-settings reopens the consent message, so a visitor can change their answer. */
  window.googlefc = window.googlefc || {};
  window.googlefc.callbackQueue = window.googlefc.callbackQueue || [];
  function showSettingsLinks() {
    var links = document.querySelectorAll('[data-cookie-settings]');
    for (var i = 0; i < links.length; i++) {
      links[i].hidden = false;
      links[i].addEventListener('click', function (e) { e.preventDefault(); window.googlefc.showRevocationMessage(); });
    }
  }
  window.googlefc.callbackQueue.push({ CONSENT_API_READY: function () {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showSettingsLinks);
    else showSettingsLinks();
  } });

  if (!/^G-[A-Z0-9]{6,}$/.test(GA_ID)) return;
  gtag('js', new Date());
  gtag('config', GA_ID);
  load('https://www.googletagmanager.com/gtag/js?id=' + GA_ID);
})();
