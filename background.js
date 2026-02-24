// background.js - 监听插件安装事件
chrome.runtime.onInstalled.addListener(() => {
  console.log("OpenLens installed.");
});