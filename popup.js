document.addEventListener('DOMContentLoaded', () => {
  const apiKeyInput = document.getElementById('api-key');
  const modelNameInput = document.getElementById('model-name');
  const analyzeBtn = document.getElementById('analyze-btn');
  const resetBtn = document.getElementById('reset-btn');
  const initialView = document.getElementById('initial-view');
  const loadingView = document.getElementById('loading-view');
  const resultView = document.getElementById('result-view');
  const scoreCard = document.getElementById('score-card');
  const scoreValue = document.getElementById('score-value');
  const scoreBar = document.getElementById('score-bar');
  const scoreReason = document.getElementById('score-reason');
  const counterText = document.getElementById('counter-text');
  const contextText = document.getElementById('context-text');
  const statusDiv = document.getElementById('status');
  const errorMsg = document.getElementById('error-msg');

  // 1. 加载保存的 API Key 和 Model Name
  chrome.storage.local.get(['geminiApiKey', 'modelName'], function(result) {
    if (result.geminiApiKey) apiKeyInput.value = result.geminiApiKey;
    if (result.modelName) modelNameInput.value = result.modelName;
  });

  // 2. 尝试连接 Content Script
  chrome.tabs.query({active: true, currentWindow: true}, function(tabs) {
    if (!tabs || !tabs[0]) {
      statusDiv.textContent = "无法获取当前标签页";
      analyzeBtn.disabled = true;
      return;
    }
    
    // 给 content.js 发送消息
    chrome.tabs.sendMessage(tabs[0].id, {action: "getPageContent"}, function(response) {
      if (chrome.runtime.lastError || !response) {
        statusDiv.textContent = "无法读取页面，请刷新网页重试";
        tryFallbackInjection(tabs[0].id);
        return;
      }
      
      const pageData = response;
      statusDiv.textContent = `已准备就绪: "${pageData.title.substring(0, 15)}..."`;
      analyzeBtn.dataset.pageData = JSON.stringify(pageData);
      analyzeBtn.disabled = false;
    });
  });

  function tryFallbackInjection(tabId) {
    chrome.scripting.executeScript({
      target: {tabId: tabId},
      files: ['content.js']
    }, () => {
      if (chrome.runtime.lastError) {
        statusDiv.textContent = "无法在此页面运行 (如 chrome:// 设置页)";
        analyzeBtn.disabled = true;
        return;
      }
      setTimeout(() => {
        chrome.tabs.sendMessage(tabId, {action: "getPageContent"}, function(response) {
          if (response) {
            statusDiv.textContent = `已准备就绪: "${response.title.substring(0, 15)}..."`;
            analyzeBtn.dataset.pageData = JSON.stringify(response);
            analyzeBtn.disabled = false;
          }
        });
      }, 100);
    });
  }

  // 3. 点击分析按钮
  analyzeBtn.addEventListener('click', async () => {
    const apiKey = apiKeyInput.value.trim();
    if (!apiKey) {
      showError("请输入您的 Gemini API Key！");
      return;
    }

    const modelName = modelNameInput.value.trim() || 'gemini-2.5-flash';
    chrome.storage.local.set({geminiApiKey: apiKey, modelName: modelName});

    let pageData = {};
    try {
      pageData = JSON.parse(analyzeBtn.dataset.pageData || '{}');
    } catch (e) {
      showError("页面数据解析错误，请刷新重试");
      return;
    }

    if (!pageData.text) {
      showError("页面内容为空，无法分析");
      return;
    }

    // 切换界面状态
    initialView.style.display = 'none';
    loadingView.style.display = 'block';
    errorMsg.style.display = 'none';
    errorMsg.textContent = "";

    try {
      console.log(`Calling Gemini API with model: ${modelName}`);
      const analysis = await callGeminiAPI(apiKey, modelName, pageData);
      console.log("Gemini Response:", analysis);
      
      // 5. 显示结果
      loadingView.style.display = 'none';
      resultView.style.display = 'block';
      
      // 解析结果：Score | Reason | Counter | Context
      const parts = analysis.split('===');
      
      let score = "??";
      let reason = "无法解析评分";
      let counter = "无法解析观点";
      let context = "无法解析背景";

      if (parts.length >= 4) {
        score = parts[0].trim();
        reason = parts[1].trim();
        counter = parts[2].trim();
        context = parts[3].trim();
      } else {
        // Fallback simple parsing
        counter = analysis;
      }

      // 更新评分卡片
      updateScoreCard(score, reason);
      
      counterText.textContent = counter;
      contextText.textContent = context;

    } catch (err) {
      console.error("Analysis Error:", err);
      loadingView.style.display = 'none';
      initialView.style.display = 'block';
      showError("API 调用失败: " + err.message);
    }
  });

  function updateScoreCard(scoreStr, reason) {
    const score = parseInt(scoreStr, 10);
    if (isNaN(score)) {
        scoreValue.textContent = "--";
        scoreBar.style.width = "0%";
        scoreReason.textContent = reason || "无法评分";
        return;
    }

    scoreValue.textContent = score;
    scoreBar.style.width = score + "%";
    scoreReason.textContent = reason;

    // 动态颜色
    let color = "#ef4444"; // Red (<60)
    if (score >= 80) color = "#10b981"; // Green
    else if (score >= 60) color = "#f59e0b"; // Yellow
    
    scoreValue.style.color = color;
    scoreBar.style.backgroundColor = color;
    scoreCard.style.borderLeftColor = color;
  }

  resetBtn.addEventListener('click', () => {
    resultView.style.display = 'none';
    initialView.style.display = 'block';
    statusDiv.textContent = "准备就绪";
  });

  function showError(msg) {
    errorMsg.textContent = msg;
    errorMsg.style.display = 'block';
  }
});

// 调用 Gemini API 的核心逻辑
async function callGeminiAPI(apiKey, modelName, pageData) {
  const prompt = `
你是一个批判性思维助手。请分析以下网页内容，帮助用户打破信息茧房。
请用中文回答。

网页标题: ${pageData.title}
网页内容摘要: ${pageData.text}

请严格按照以下格式输出四部分内容，每部分之间用 "===" 分隔，不要输出多余的引导词：

第一部分：信源可信度评分 (0-100的整数)
第二部分：评分理由 (一句话概括扣分点，如：标题党严重、缺乏数据支持、单一信源)
第三部分：【反面观点】针对核心论点，提供有理有据的反驳或质疑。
第四部分：【缺失背景】补充文章可能没有提到的客观事实或背景信息。

输出示例：
75
===
文章引用了部分数据，但忽略了反面案例，且作者有明显立场。
===
虽然文章强调了...但这种观点忽略了...
===
此外，该事件的背景是...

开始分析：
`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
  
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [{
          parts: [{ text: prompt }]
        }]
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error?.message || `HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    if (!data.candidates || !data.candidates[0] || !data.candidates[0].content) {
      throw new Error("API 返回结构异常，请检查 Key 或网络");
    }
    const text = data.candidates[0].content.parts[0].text;
    return text;
  } catch (error) {
    throw error;
  }
}