// content.js - 网页加载完成后自动运行
console.log("OpenLens: Content script loaded.");

// 监听来自 popup 的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getPageContent") {
    const pageData = extractContent();
    sendResponse(pageData);
  }
});

function extractContent() {
  // 获取主要文本，简单过滤掉脚本和样式
  const clone = document.body.cloneNode(true);
  const scripts = clone.querySelectorAll('script, style, noscript, iframe, nav, footer, header');
  scripts.forEach(s => s.remove());
  
  let text = clone.innerText || "";
  // 去除多余空白
  text = text.replace(/\s+/g, ' ').trim();
  
  return {
    title: document.title,
    url: window.location.href,
    text: text.substring(0, 1500) // 取前 1500 字符
  };
}