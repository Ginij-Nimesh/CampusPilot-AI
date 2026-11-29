# CampusPilot AI — 4-in-1 Student Workflow Copilot for Chrome

**CampusPilot AI** is a context-aware Chrome Side Panel extension powered by **Google Gemini** that eliminates repetitive browser friction across four core student and developer workflows—without leaving the active tab.

---

## Core Features

1. **Anti-Spoiler Coding Hint Coach (`Hints`)**
   - Reads active problem statements on platforms like LeetCode, HackerRank, and GeeksforGeeks.
   - Generates **progressive click-to-reveal hints** (Pattern → Core Logic → Complexity & Pitfalls) plus **3 copyable tricky edge cases**—strictly avoiding full solution code so students actually learn.
2. **Internship & Hackathon Form Tailor + Auto-Fill (`Forms`)**
   - Includes a one-click **`✨ Enhance My Profile`** generator in Settings that structures rough student notes into a clean, hallucination-free bio.
   - Extracts visible form questions and drafts tailored answers grounded strictly in your profile, with **1-click Auto-Fill** directly into active form inputs.
3. **GitHub Repo & README Sync Guard (`Repo Guard`)**
   - Inspects GitHub repositories and Pull Requests to flag mismatches between code/config changes and your `README.md`, complete with severity badges and copy-pasteable doc fixes.
4. **Universal Page & Docs Simplifier (`TL;DR`)**
   - Leverages Gemini's large context window with **Short**, **Medium**, and **Detailed** depth modes to break down long Wikipedia articles, research papers, or highlighted text into core takeaways and key concepts.
5. **Smart Context Detection & Late-Night Dark Mode**
   - Automatically selects the right tool tab when opened based on the active URL, and includes a live **Smart / Invert / Off** dark mode overlay for bright PDFs and reading pages.

---

## Tech Stack & Gemini Integration

- **Manifest V3 Chrome Extension** (`sidePanel`, `activeTab`, `scripting`, `storage`)
- **Google Gemini API (`generateContent`)** with dynamic model discovery, automatic fallback rotation, and strict **`responseMimeType: "application/json"`** structured outputs.
- **Zero-Backend Privacy:** Your Gemini API key and student profile stay 100% local inside `chrome.storage.local`.

---

## Quick Setup (Load Unpacked)

1. Clone or download this repository.
2. Open `chrome://extensions` in Google Chrome and enable **Developer mode** (top-right).
3. Click **Load unpacked** and select the project folder.
4. Click the **CampusPilot AI** icon to open the Side Panel, click **⚙️**, paste your [Google Gemini API Key](https://aistudio.google.com/api-keys), add your student notes (or click **✨ Enhance My Profile**), and hit **Save Settings**.
