const outputBox = document.getElementById("outputBox");
const outputLabel = document.getElementById("outputLabel");
const settingsPanel = document.getElementById("settingsPanel");
const apiKeyInput = document.getElementById("apiKeyInput");
const profileInput = document.getElementById("profileInput");
const settingsStatus = document.getElementById("settingsStatus");

// Load saved Gemini API key & student profile on open
chrome.storage.local.get(["geminiApiKey", "studentProfile"], (data) => {
  if (data.geminiApiKey) apiKeyInput.value = data.geminiApiKey;
  if (data.studentProfile) profileInput.value = data.studentProfile;
});

// Toggle settings panel
document.getElementById("toggleSettingsBtn").addEventListener("click", () => {
  settingsPanel.classList.toggle("hidden");
});

// Save settings and auto-close drawer
document.getElementById("saveSettingsBtn").addEventListener("click", () => {
  chrome.storage.local.set(
    {
      geminiApiKey: apiKeyInput.value.replace(/\s+/g, ""),
      studentProfile: profileInput.value.trim(),
    },
    () => {
      settingsStatus.textContent = "Saved!";
      setTimeout(() => {
        settingsStatus.textContent = "";
        settingsPanel.classList.add("hidden");
      }, 450);
    }
  );
});

// Tab switching
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

// Copy all visible text
document.getElementById("copyOutputBtn").addEventListener("click", () => {
  navigator.clipboard.writeText(outputBox.innerText);
  document.getElementById("copyOutputBtn").textContent = "Copied!";
  setTimeout(() => (document.getElementById("copyOutputBtn").textContent = "Copy"), 1500);
});

// Safe HTML escaper
function esc(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Helper 1: Extract visible page text & form labels from the active tab
async function extractPageContext() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const selected = window.getSelection().toString().trim();
      const labels = Array.from(document.querySelectorAll("label, [role='heading'], h1, h2, h3"))
        .map((el) => el.innerText.trim())
        .filter(Boolean)
        .slice(0, 25)
        .join("\n");
      const bodyText = document.body.innerText.trim().slice(0, 18000);
      return {
        url: window.location.href,
        title: document.title,
        selected,
        labels,
        bodyText,
      };
    },
  });
  return result;
}
// Discover enabled Gemini models once per session
let discoveredModels = null;

async function getAvailableGeminiModels(host, cleanKey) {
  if (discoveredModels && discoveredModels.length) return discoveredModels;
  try {
    const modelsUrl = "https://" + host + "/v1beta/models?key=" + encodeURIComponent(cleanKey);
    const res = await fetch(modelsUrl);
    const data = await res.json();
    if (res.ok && Array.isArray(data.models)) {
      discoveredModels = data.models
        .filter((m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes("generateContent") &&
          m.name.includes("gemini") &&
          !m.name.includes("image") &&
          !m.name.includes("tts") &&
          !m.name.includes("robotics")
        )
        .map((m) => m.name.replace("models/", ""))
        .sort((a, b) => {
          const score = (n) => (n.includes("lite") ? 1 : n.includes("flash") ? 2 : 3);
          return score(a) - score(b);
        });
    }
  } catch (_) {}

  if (!discoveredModels || !discoveredModels.length) {
    discoveredModels = ["gemini-3.8-flash", "gemini-4-hydrogen"];
  }
  return discoveredModels;
}

// Helper 2: Call Google Gemini API returning clean JSON
async function callGeminiJSON(prompt) {
  const { geminiApiKey } = await chrome.storage.local.get(["geminiApiKey"]);
  const cleanKey = (geminiApiKey || "").replace(/\s+/g, "");
  if (!cleanKey) {
    settingsPanel.classList.remove("hidden");
    throw new Error("Please paste your Google Gemini API Key in Settings (⚙️) first.");
  }

  const host = ["generativelanguage", "googleapis", "com"].join(".");
  const models = await getAvailableGeminiModels(host, cleanKey);
  let lastError = "All Gemini models are currently busy.";

  for (const modelName of models.slice(0, 5)) {
    outputLabel.textContent = `Querying ${modelName}...`;
    const path = ["v1beta", "models", `${modelName}:generateContent`].join("/");
    const endpoint = "https://" + host + "/" + path + "?key=" + encodeURIComponent(cleanKey);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.25,
            responseMimeType: "application/json",
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        lastError = data.error?.message || `HTTP ${res.status}`;
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }

      const candidate = Array.isArray(data.candidates) ? data.candidates.at(0) : null;
      const part = candidate && Array.isArray(candidate.content?.parts) ? candidate.content.parts.at(0) : null;
      if (part?.text) {
        const cleaned = part.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        return JSON.parse(cleaned);
      }
    } catch (err) {
      lastError = err.name === "AbortError" ? `${modelName} timed out` : err.message;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(lastError);
}

// Unified runner with custom UI renderer
async function runFeature(label, buildPromptFn, renderFn) {
  const copyBtn = document.getElementById("copyOutputBtn");
  copyBtn?.classList.add("hidden");
  outputLabel.textContent = `Running: ${label}...`;
  outputBox.innerHTML = `<div class="card-body">Reading active tab &amp; building structured response...</div>`;
  try {
    const page = await extractPageContext();
    const prompt = await buildPromptFn(page);
    const json = await callGeminiJSON(prompt);
    outputLabel.textContent = label;
    renderFn(json);
    if (label === "Anti-Spoiler Hints") {
      copyBtn?.classList.remove("hidden");
    }
  } catch (err) {
    outputLabel.textContent = "Error";
    outputBox.innerHTML = `<div class="card"><div class="card-body" style="color:#fca5a5;">${esc(err.message)}</div></div>`;
  }
}
// FEATURE 1: Anti-Spoiler Coding Hint Coach
document.getElementById("runHintsBtn").addEventListener("click", () => {
  runFeature(
    "Anti-Spoiler Hints",
    async (page) => {
      const source = page.selected || page.bodyText;
      return `You are an anti-spoiler computer science tutor. NEVER output full solution code.
NEVER use Markdown symbols (** or #) or LaTeX dollar signs ($). Use clean plain Unicode math symbols (≤, ≥, ≠, O(n²)).
Analyze this coding problem from ${page.title}:

${source}

Return valid JSON matching this exact schema:
{
  "pattern": "2-4 word algorithmic tag, e.g. Nested Loops & Bitwise Ops",
  "hint1": "1 crisp sentence nudging the data structure or loop pattern",
  "hint2": "1 crisp sentence explaining the core comparison logic",
  "hint3": "1 crisp sentence warning about time complexity or edge-case initialization",
  "edgeCases": [
    { "input": "exact raw stdin input e.g. 2 2", "reason": "1 short sentence explaining why naive code fails" },
    { "input": "exact raw stdin input", "reason": "1 short sentence" },
    { "input": "exact raw stdin input", "reason": "1 short sentence" }
  ]
}`;
    },
    (data) => {
      const edgesHtml = (data.edgeCases || [])
        .map(
          (e) => `
          <div class="edge-row">
            <div>
              <span class="code-pill">${esc(e.input)}</span>
              <div class="card-body" style="margin-top:4px;">${esc(e.reason)}</div>
            </div>
            <button class="small-btn copy-edge-btn" data-val="${esc(e.input)}">Copy</button>
          </div>`
        )
        .join("");

      outputBox.innerHTML = `
        <div class="card">
          <div class="card-header"><span>Hint 1 • Pattern</span><span>${esc(data.pattern)}</span></div>
          <div class="card-body">${esc(data.hint1)}</div>
        </div>

        <button class="reveal-btn" data-target="hint2Card">🔒 Click to reveal Hint 2 (Core Logic)</button>
        <div id="hint2Card" class="card hidden">
          <div class="card-header"><span>Hint 2 • Core Logic</span></div>
          <div class="card-body">${esc(data.hint2)}</div>
        </div>

        <button class="reveal-btn" data-target="hint3Card">🔒 Click to reveal Hint 3 (Complexity &amp; Pitfall)</button>
        <div id="hint3Card" class="card hidden">
          <div class="card-header"><span>Hint 3 • Complexity &amp; Pitfall</span></div>
          <div class="card-body">${esc(data.hint3)}</div>
        </div>

        <div class="output-header" style="margin-top: 12px;">
          <span>Tricky Edge Cases</span>
        </div>

        <div class="card" style="margin-top: 0;">
          ${edgesHtml}
        </div>
      `;

      outputBox.querySelectorAll(".reveal-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.getElementById(btn.dataset.target).classList.remove("hidden");
          btn.remove();
        });
      });

      outputBox.querySelectorAll(".copy-edge-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          navigator.clipboard.writeText(btn.dataset.val);
          btn.textContent = "Copied!";
          setTimeout(() => (btn.textContent = "Copy"), 1200);
        });
      });
    }
  );
});

// FEATURE 2: Internship & Hackathon Form Tailor
document.getElementById("runFormsBtn").addEventListener("click", () => {
  runFeature(
    "Tailored Form Drafts",
    async (page) => {
      const { studentProfile } = await chrome.storage.local.get(["studentProfile"]);
      if (!studentProfile || !studentProfile.trim()) {
        settingsPanel.classList.remove("hidden");
        throw new Error("Please add your skills, projects, or background in Settings (⚙️) first so answers are tailored to you.");
      }
      return `You help applicants fill out internship, job, and hackathon application forms accurately using ONLY their real background—never fabricate experience.
NEVER use Markdown symbols (** or #).
Applicant Profile:
${studentProfile}

Form Page (${page.title}):
Labels: ${page.labels}
Text: ${page.bodyText}

Return valid JSON matching this exact schema:
{
  "fields": [
    { "question": "Question or field label", "answer": "Crisp, authentic tailored answer ready to paste" }
  ]
}`;
    },
    (data) => {
      const fields = data.fields || [];
      const cardsHtml = fields
        .map(
          (f, i) => `
          <div class="card">
            <div class="card-header">
              <span>Q${i + 1}: ${esc(f.question)}</span>
              <button class="small-btn copy-field-btn" data-val="${esc(f.answer)}">Copy</button>
            </div>
            <div class="card-body">${esc(f.answer)}</div>
          </div>`
        )
        .join("");

      outputBox.innerHTML = `
        <button id="autoFillPageBtn" class="autofill-btn">⚡ Auto-Fill Answers Into Active Form</button>
        ${cardsHtml || '<div class="card"><div class="card-body">No open-ended form questions detected on this tab.</div></div>'}
      `;

      outputBox.querySelectorAll(".copy-field-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          navigator.clipboard.writeText(btn.dataset.val);
          btn.textContent = "Copied!";
          setTimeout(() => (btn.textContent = "Copy"), 1200);
        });
      });

      document.getElementById("autoFillPageBtn")?.addEventListener("click", async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [fields.map((f) => f.answer)],
          func: (answers) => {
            const inputs = Array.from(document.querySelectorAll("textarea, input[type='text']"))
              .filter((el) => el.offsetParent !== null && !el.disabled && !el.readOnly);
            inputs.slice(0, answers.length).forEach((el, idx) => {
              el.focus();
              el.value = answers[idx];
              el.dispatchEvent(new Event("input", { bubbles: true }));
              el.dispatchEvent(new Event("change", { bubbles: true }));
            });
          },
        });
        document.getElementById("autoFillPageBtn").textContent = "✅ Filled Into Page!";
      });
    }
  );
});

// FEATURE 3: GitHub Repo & README Guard
document.getElementById("runDriftBtn").addEventListener("click", () => {
  runFeature(
    "Repo & README Guard",
    async (page) => {
      return `You are a hackathon submission & documentation auditor inspecting a GitHub page (${page.url}). NEVER use Markdown symbols (** or #).
Check whether the visible README.md, project description, setup instructions, environment variables, or CLI commands match the visible code changes, commits, or repository files below.
If everything visible looks consistent or there is not enough diff/file context yet, return an empty issues array [] (mark real discrepancies HIGH, MEDIUM, or LOW):

Page Title: ${page.title}
Visible Repo / PR Content:
${page.bodyText}

Return valid JSON matching this exact schema:
{
  "issues": [
    {
      "severity": "MEDIUM",
      "whatChanged": "1 short sentence describing the code, config, or feature mismatch detected",
      "docFix": "1 short sentence giving the exact README.md line or section update to fix it"
    }
  ]
}`;
    },
    (data) => {
      const issues = data.issues || [];
      outputBox.innerHTML = issues.length
        ? issues
            .map((iss) => {
              const sev = (iss.severity || "LOW").toUpperCase();
              const cls = sev === "HIGH" ? "badge-high" : sev === "MEDIUM" ? "badge-medium" : "badge-low";
              return `
                <div class="card">
                  <div class="card-header">
                    <span>README Sync Alert</span>
                    <div style="display:flex; align-items:center; gap:8px;">
                      <span class="badge ${cls}">${esc(sev)}</span>
                      <button class="small-btn copy-drift-btn" data-val="${esc(iss.docFix)}">Copy</button>
                    </div>
                  </div>
                  <div class="card-body"><strong>Mismatch:</strong> ${esc(iss.whatChanged)}</div>
                  <div class="card-body" style="margin-top:6px; color:#d6c299;"><strong>README Fix:</strong> ${esc(iss.docFix)}</div>
                </div>`;
            })
            .join("")
        : `<div class="card"><div class="card-body">✅ README looks aligned with the visible repo/PR! Open a PR's "Files changed" tab or repo root for a deeper diff check.</div></div>`;

      outputBox.querySelectorAll(".copy-drift-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          navigator.clipboard.writeText(btn.dataset.val);
          btn.textContent = "Copied!";
          setTimeout(() => (btn.textContent = "Copy"), 1200);
        });
      });
    }
  );
});


// FEATURE 4: Universal Page & Docs TL;DR
document.getElementById("runTldrBtn")?.addEventListener("click", () => {
  runFeature(
    "Page TL;DR",
    async (page) => {
      const source = page.selected || page.bodyText;
      if (!source || source.length < 40) {
        throw new Error("Not enough readable text found on this tab. Highlight some text or open an article/doc page.");
      }

      const depth = document.getElementById("tldrLengthSelect")?.value || "medium";
      const depthRules = {
        short: "Keep it ultra-concise: a 1-sentence TL;DR, exactly 3 short bullet takeaways, and 2-3 key concepts.",
        medium: "Provide a balanced summary: a 2-sentence TL;DR, 5 informative bullet takeaways covering main sections, and 4-5 key concepts.",
        detailed: "Provide a comprehensive deep-dive summary for a long article: a 3-4 sentence executive overview, 8-10 thorough bullet takeaways covering plot/history/sections/impact, and 6-8 key concepts with rich explanations."
      };

      return `You are a concise study and technical documentation assistant. NEVER use Markdown symbols (** or #).
Summarize the following content from "${page.title}" (${page.url}) for a student or developer.
Depth Instruction: ${depthRules[depth]}

Content:
${source}

Return valid JSON matching this exact schema:
{
  "tldr": "Overview matching the requested depth",
  "takeaways": [
    "Takeaway point 1",
    "Takeaway point 2"
  ],
  "keyTerms": [
    { "term": "Important concept, character, or term", "meaning": "Clear plain-English explanation" }
  ]
}`;
    },
    (data) => {
      const takeawaysHtml = (data.takeaways || [])
        .map((pt, idx) => `<div class="card-body" style="margin-bottom:6px;">${idx + 1}. ${esc(pt)}</div>`)
        .join("");

      const termsHtml = (data.keyTerms || [])
        .map(
          (t) => `
          <div class="edge-row">
            <div>
              <span class="code-pill">${esc(t.term)}</span>
              <div class="card-body" style="margin-top:4px;">${esc(t.meaning)}</div>
            </div>
          </div>`
        )
        .join("");

      outputBox.innerHTML = `
        <div class="card">
          <div class="card-header">
            <span>Core TL;DR</span>
            <button id="copyTldrBtn" class="small-btn">Copy</button>
          </div>
          <div class="card-body">${esc(data.tldr)}</div>
        </div>

        <div class="card">
          <div class="card-header"><span>Key Takeaways</span></div>
          ${takeawaysHtml}
        </div>

        ${termsHtml ? `<div class="card"><div class="card-header"><span>Key Concepts</span></div>${termsHtml}</div>` : ""}
      `;

      document.getElementById("copyTldrBtn")?.addEventListener("click", () => {
        navigator.clipboard.writeText(outputBox.innerText);
        document.getElementById("copyTldrBtn").textContent = "Copied!";
        setTimeout(() => (document.getElementById("copyTldrBtn").textContent = "Copy"), 1200);
      });
    }
  );
});



// --- PDF Dark Mode Live Toggle ---
const pdfModeBtn = document.getElementById('pdfModeBtn');
if (pdfModeBtn) {
  const modes = ['smart', 'invert', 'off'];
  const labels = {
    smart: '🌙 PDF Dark: Smart',
    invert: '🌑 PDF Dark: Invert',
    off: '☀️ PDF Dark: Off'
  };

  chrome.storage.local.get({ pdfDarkMode: 'smart' }, ({ pdfDarkMode }) => {
    pdfModeBtn.textContent = labels[pdfDarkMode] || labels.smart;
  });

  pdfModeBtn.addEventListener('click', async () => {
    const { pdfDarkMode = 'smart' } = await chrome.storage.local.get('pdfDarkMode');
    const nextMode = modes[(modes.indexOf(pdfDarkMode) + 1) % modes.length];
    await chrome.storage.local.set({ pdfDarkMode: nextMode });
    pdfModeBtn.textContent = labels[nextMode];

    // Live-apply to the active tab immediately
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: (mode) => {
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

        },
        args: [nextMode]
      }).catch(() => {});
    }
  });
}

// --- ✨ Enhance My Profile Button ---
const enhanceProfileBtn = document.getElementById('enhanceProfileBtn');
if (enhanceProfileBtn) {
  enhanceProfileBtn.addEventListener('click', async () => {
    const cleanKey = apiKeyInput.value.replace(/\s+/g, '');
    const rawProfile = profileInput.value.trim();

    if (!cleanKey) {
      settingsStatus.textContent = '⚠️ Paste your Gemini API key first.';
      return;
    }
    if (!rawProfile) {
      settingsStatus.textContent = '⚠️ Type some rough notes in your profile box first.';
      return;
    }

    const originalLabel = enhanceProfileBtn.textContent;
    enhanceProfileBtn.disabled = true;
    enhanceProfileBtn.textContent = '⏳ Polishing profile with Gemini...';
    settingsStatus.textContent = '';

    try {
      await chrome.storage.local.set({ geminiApiKey: cleanKey });

      const prompt = `Rewrite and organize the following rough student notes into a clean, well-structured, factual student profile for internship and hackathon application forms. Keep every fact strictly grounded in the input (do not invent fake awards, companies, or metrics), and format it with clear sections (Education, Skills, Projects/Experience, Achievements & Goals).
NEVER use Markdown symbols (** or #).

Rough Student Notes:
${rawProfile}

Return valid JSON matching this exact schema:
{
  "enhancedProfile": "Clean formatted plain-text student profile"
}`;

      const parsed = await callGeminiJSON(prompt);

      if (parsed.enhancedProfile) {
        profileInput.value = parsed.enhancedProfile.trim();
        await chrome.storage.local.set({ studentProfile: profileInput.value });
        settingsStatus.textContent = '✅ Profile enhanced & saved!';
      }
    } catch (err) {
      settingsStatus.textContent = '❌ ' + err.message;
    } finally {
      enhanceProfileBtn.disabled = false;
      enhanceProfileBtn.textContent = originalLabel;
    }
  });
}

// --- Smart Auto-Tab Detection on Open ---
chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  const url = (tab?.url || "").toLowerCase();
  let targetTab = "tldr";
  if (url.includes("leetcode.com") || url.includes("hackerrank.com") || url.includes("geeksforgeeks.org")) {
    targetTab = "hints";
  } else if (url.includes("://google.com") || url.includes("devfolio.co") || url.includes("unstop.com") || url.includes("typeform.com")) {
    targetTab = "forms";
  } else if (url.includes("github.com")) {
    targetTab = "drift";
  }
  document.querySelector(`.tab-btn[data-tab="${targetTab}"]`)?.click();
});
