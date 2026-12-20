if ('serviceWorker' in navigator && window.isSecureContext && !window.PakerAndroid && !window.paker) navigator.serviceWorker.register('sw.js').catch(() => {});
