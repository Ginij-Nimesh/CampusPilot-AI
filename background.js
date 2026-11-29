chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error(error));

// --- Auto PDF Dark Mode (ON by default) ---
function applyPdfDarkStyle(mode, forceCheckEmbed = false) {
  const isPdfDom =
    document.contentType === 'application/pdf' ||
    Boolean(document.querySelector('embed[type="application/pdf"]'));

  if (forceCheckEmbed && !isPdfDom) return;

  const styleId = 'campuspilot-dark-pdf';
  const overlayId = 'campuspilot-pdf-overlay';
  const toolbarFixId = 'campuspilot-pdf-toolbar-fix';

  document.getElementById(styleId)?.remove();
  document.getElementById(overlayId)?.remove();
  document.getElementById(toolbarFixId)?.remove();

  if (mode === 'off') return;

  const isPdf =
    document.contentType === 'application/pdf' ||
    Boolean(document.querySelector('embed[type="application/pdf"]'));
  const topOffset = isPdf ? '56px' : '0px';
  const heightCalc = isPdf ? 'calc(100% - 56px)' : '100%';
  const bgColor = mode === 'invert' ? '#ffffff' : '#e4dfd5';

  const overlay = document.createElement('div');
  overlay.id = overlayId;
  overlay.style.cssText = `position:fixed;top:${topOffset};left:0;width:100%;height:${heightCalc};pointer-events:none;z-index:2147483647;background:${bgColor};mix-blend-mode:difference;`;
  document.body.appendChild(overlay);

}

function isPdfUrl(url = '') {
  const cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();
  return cleanUrl.endsWith('.pdf') || cleanUrl.includes('/pdf/');
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  if (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) return;

  const { pdfDarkMode = 'smart' } = await chrome.storage.local.get('pdfDarkMode');
  if (pdfDarkMode === 'off') return;

  const urlLooksLikePdf = isPdfUrl(tab.url);

  chrome.scripting.executeScript({
    target: { tabId },
    func: applyPdfDarkStyle,
    args: [pdfDarkMode, !urlLooksLikePdf]
  }).catch(() => {});
});
