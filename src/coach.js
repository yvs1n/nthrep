// src/coach.js
import { GoogleGenerativeAI } from "@google/generative-ai";

// PASTE YOUR GEMINI API KEY HERE
const API_KEY = "YOUR_GEMINI_API_KEY";

export async function getCoachAdvice(recentWorkouts) {
  if (!API_KEY || API_KEY === "YOUR_GEMINI_API_KEY") {
    return "AI Core Offline: API Key not detected.";
  }

  try {
    const genAI = new GoogleGenerativeAI(API_KEY);
    const model = genAI.getGenerativeModel({ model: "gemini-pro" });

    const prompt = `
      You are a lead fitness coach. Analyze these last sessions:
      ${JSON.stringify(recentWorkouts, null, 2)}
      
      Tell the user if their intensity is dropping or if they are ready to move up. 
      Keep it punchy, technical, and limited to 3 sentences.
    `;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    return response.text();
  } catch (e) {
    console.error("AI Analysis failed:", e);
    return "System Error: Unable to reach AI Core.";
  }
}
