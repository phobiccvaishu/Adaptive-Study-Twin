import { GoogleGenerativeAI } from "@google/generative-ai";
import GeneratedImage from '../models/GeneratedImage.js';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: "imagen-3.0-generate-001" });

export const generateImage = async (user, sessionId, rawPrompt) => {
  try {
    const cached = await GeneratedImage.findOne({ prompt: rawPrompt });
    if (cached) return cached.imageUrl;

    console.log(`[Visual Service] 🎨 Generating Image via Gemini: "${rawPrompt}"`);
    const enhancedPrompt = `Educational diagram or illustration of: ${rawPrompt}. Clear, academic, professional style.`;
    const result = await model.generateContent(enhancedPrompt);
    const response = await result.response;
    const imageUrl = response.text(); 

    await GeneratedImage.create({
      user: user._id,
      sessionId,
      prompt: rawPrompt,
      imageUrl
    });

    return imageUrl;
  } catch (err) {
    console.error(`[Visual Service] ❌ Error: ${err.message}`);
    return null;
  }
};